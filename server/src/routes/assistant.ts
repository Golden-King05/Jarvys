import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { plainConversion } from "../fileChat.js";
import { localNow } from "../life/dates.js";
import { aboutUser, plainCommand } from "../life/chat.js";
import { romanoCommand } from "../romano/features.js";
import { permissions } from "../romano/link.js";
import { instantAnswer } from "../instant.js";
import { getFile, type FileMeta, type StoredFile } from "../fileStore.js";
import { db, saveMapPointsFromSearch, type AssistantSettingsRow, type ChatMessageRow } from "../db.js";
import { getAssistantReply, transcribeAudio, type MapData, type Provider } from "../llm.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

// How much of the account's stored chat log to load per request. This bounds
// both what we send to getAssistantReply (which trims further based on
// estimated tokens) and what a client sees when it asks for history.
const MAX_HISTORY_MESSAGES = 200;

export const assistantRouter = Router();
assistantRouter.use(requireAuth);

function toApiSettings(row: AssistantSettingsRow) {
  return {
    assistantName: row.assistant_name,
    instructions: row.instructions,
    preferences: JSON.parse(row.preferences_json),
    preferredProvider: row.preferred_provider as Provider,
    updatedAt: row.updated_at,
  };
}

async function getSettingsRow(userId: string) {
  // An account added straight to the database has no settings yet.
  await db.execute({ sql: "INSERT OR IGNORE INTO assistant_settings (user_id) VALUES (?)", args: [userId] });
  const result = await db.execute({
    sql: "SELECT * FROM assistant_settings WHERE user_id = ?",
    args: [userId],
  });
  return result.rows[0] as unknown as AssistantSettingsRow | undefined;
}

// Most recent MAX_HISTORY_MESSAGES rows, returned oldest-first.
async function getChatHistory(userId: string): Promise<ChatMessageRow[]> {
  const result = await db.execute({
    sql: `SELECT * FROM (
            SELECT rowid, * FROM chat_messages WHERE user_id = ?
            ORDER BY created_at DESC, rowid DESC LIMIT ?
          ) ORDER BY created_at ASC, rowid ASC`,
    args: [userId, MAX_HISTORY_MESSAGES],
  });
  return result.rows as unknown as ChatMessageRow[];
}

async function saveChatMessage(
  userId: string,
  role: "user" | "assistant",
  content: string,
  mapData?: MapData | null,
  toolsUsed?: string[],
  toolsFailed?: string[],
  attachments?: FileMeta[]
) {
  await db.execute({
    sql: "INSERT INTO chat_messages (id, user_id, role, content, map_data_json, tools_used_json, tools_failed_json, attachments_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    args: [
      randomUUID(),
      userId,
      role,
      content,
      mapData ? JSON.stringify(mapData) : null,
      toolsUsed && toolsUsed.length > 0 ? JSON.stringify(toolsUsed) : null,
      toolsFailed && toolsFailed.length > 0 ? JSON.stringify(toolsFailed) : null,
      attachments?.length ? JSON.stringify(attachments.map(({ id, name, mime, size }) => ({ id, name, mime, size }))) : null,
    ],
  });
}

const attachmentsOf = (row: ChatMessageRow): FileMeta[] => (row.attachments_json ? JSON.parse(row.attachments_json) : []);

// Loads the named files, skipping any that are no longer saved.
async function loadFiles(userId: string, ids: string[]): Promise<StoredFile[]> {
  const files: StoredFile[] = [];
  for (const id of ids) {
    const file = await getFile(userId, id);
    if (file) files.push(file);
  }
  return files;
}

// The assistant's own place/landmark searches double as a growing personal
// map — every result gets backed up as a point instead of vanishing once
// the chat scrolls past it. Distance/region lookups aren't real POIs, so
// those are left out.
async function backupMapData(userId: string, mapData: MapData | null) {
  if (!mapData || (mapData.kind !== "places" && mapData.kind !== "landmark")) return;
  await saveMapPointsFromSearch(
    userId,
    mapData.points.map((p) => ({
      name: p.label,
      category: p.category ?? "",
      subcategory: p.subcategory ?? "",
      icon: p.icon ?? "📍",
      lat: p.lat,
      lon: p.lon,
      urls: p.urls,
      blurb: p.blurb ?? p.address ?? "",
      source: mapData.kind === "landmark" ? "wikipedia" : "search",
    }))
  );
}

// GET the signed-in account's assistant settings. Any device that logs into
// the same account reads the same row here, which is what keeps
// personalization in sync across iOS and PC.
assistantRouter.get(
  "/settings",
  asyncHandler(async (req: AuthedRequest, res) => {
    const row = await getSettingsRow(req.userId!);
    if (!row) {
      return res.status(404).json({ error: "Settings not found" });
    }
    res.json(toApiSettings(row));
  })
);

const settingsSchema = z.object({
  assistantName: z.string().min(1).max(80).optional(),
  instructions: z.string().max(4000).optional(),
  preferences: z.record(z.unknown()).optional(),
  preferredProvider: z.enum(["groq", "gemini", "local"]).optional(),
});

assistantRouter.put(
  "/settings",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    }

    const current = await getSettingsRow(req.userId!);
    if (!current) {
      return res.status(404).json({ error: "Settings not found" });
    }

    const next = {
      assistant_name: parsed.data.assistantName ?? current.assistant_name,
      instructions: parsed.data.instructions ?? current.instructions,
      preferences_json: parsed.data.preferences
        ? JSON.stringify(parsed.data.preferences)
        : current.preferences_json,
      preferred_provider: parsed.data.preferredProvider ?? current.preferred_provider,
    };

    await db.execute({
      sql: `UPDATE assistant_settings
          SET assistant_name = ?, instructions = ?, preferences_json = ?, preferred_provider = ?, updated_at = datetime('now')
          WHERE user_id = ?`,
      args: [next.assistant_name, next.instructions, next.preferences_json, next.preferred_provider, req.userId!],
    });

    const updated = await getSettingsRow(req.userId!);
    res.json(toApiSettings(updated!));
  })
);

// Starts the conversation over, including the files attached to it.
assistantRouter.delete(
  "/messages",
  asyncHandler(async (req: AuthedRequest, res) => {
    await db.batch(
      [
        { sql: "DELETE FROM chat_messages WHERE user_id = ?", args: [req.userId!] },
        { sql: "DELETE FROM chat_files WHERE user_id = ?", args: [req.userId!] },
      ],
      "write"
    );
    res.status(204).end();
  })
);

// The account's saved conversation, oldest first — loaded on app open so a
// refresh or a different device picks up where the last one left off.
assistantRouter.get(
  "/messages",
  asyncHandler(async (req: AuthedRequest, res) => {
    const rows = await getChatHistory(req.userId!);
    res.json({
      messages: rows.map((r) => ({
        role: r.role,
        content: r.content,
        createdAt: r.created_at,
        mapData: r.map_data_json ? JSON.parse(r.map_data_json) : null,
        toolsUsed: r.tools_used_json ? JSON.parse(r.tools_used_json) : [],
        toolsFailed: r.tools_failed_json ? JSON.parse(r.tools_failed_json) : [],
        attachments: attachmentsOf(r),
      })),
    });
  })
);

const chatSchema = z.object({
  message: z.string().max(4000),
  forceReasoningEffort: z.enum(["default", "none"]).optional(),
  // Files sent with this message.
  fileIds: z.array(z.string().max(64)).max(5).optional(),
  // Earlier files the app shows as still being talked about. Nothing is read
  // unless the app names it here, so the user can see and close it.
  contextFileIds: z.array(z.string().max(64)).max(5).optional(),
  // The time where the user is, "YYYY-MM-DDTHH:MM".
  now: z.string().max(20).optional(),
});

assistantRouter.post("/chat", async (req: AuthedRequest, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success || (!parsed.data.message.trim() && !parsed.data.fileIds?.length)) {
    return res.status(400).json({ error: "message is required" });
  }

  const row = await getSettingsRow(req.userId!);
  const historyRows = await getChatHistory(req.userId!);

  try {
    const ids = parsed.data.fileIds ?? [];
    const message = parsed.data.message.trim() || "Take a look at this and tell me what it is.";
    const files = await loadFiles(req.userId!, ids.length ? ids : (parsed.data.contextFileIds ?? []));
    if (ids.length && files.length < ids.length) {
      return res.status(400).json({ error: "That file is no longer saved. Attach it again." });
    }
    const uploaded = ids.length ? files.map(({ id, name, mime, size }) => ({ id, name, mime, size })) : [];
    const save = async (reply: string, result?: Awaited<ReturnType<typeof getAssistantReply>>, made?: FileMeta[]) => {
      await saveChatMessage(req.userId!, "user", parsed.data.message.trim(), null, undefined, undefined, uploaded);
      await saveChatMessage(req.userId!, "assistant", reply, result?.mapData, result?.toolsUsed, result?.toolsFailed, made);
    };

    const preferences = JSON.parse(row!.preferences_json) as { city?: unknown; jw?: unknown };
    const city = String(preferences.city ?? "").slice(0, 100);
    // Unless they've said either way, connecting Index Romano says it.
    const witness = typeof preferences.jw === "boolean" ? preferences.jw : !!(await permissions(req.userId!));
    const life = { userId: req.userId!, now: localNow(parsed.data.now), city, witness };

    // Simple requests ("remind me to…", "make this a PDF") are done directly,
    // without using any AI allowance.
    let command = ids.length ? null : ((await plainCommand(life, message)) ?? (await romanoCommand(req.userId!, life.now.slice(0, 10), message)));
    const instant = ids.length || command ? null : await instantAnswer(req.userId!, message, life.now);
    command ??= instant?.reply ?? null;
    const plain = command ? { reply: command, outputs: [] } : await plainConversion(req.userId!, message, files);
    if (plain) {
      await save(plain.reply, undefined, plain.outputs);
      return res.json({
        reply: plain.reply,
        attachments: plain.outputs,
        usage: null,
        compressed: false,
        droppedMessages: 0,
        rateLimit: null,
        thinkingRequest: null,
        provider: null,
        providerNote: null,
        mapData: null,
        layerCommand: null,
        // A timer to start or a screen to open.
        appCommand: instant?.app ?? null,
        toolsUsed: [],
        toolsFailed: [],
      });
    }

    const result = await getAssistantReply(
      {
        userId: req.userId!,
        assistantName: row!.assistant_name,
        instructions: row!.instructions,
        message,
        // Earlier messages say which files came with them.
        history: historyRows.map((r) => {
          const names = attachmentsOf(r).map((a) => a.name);
          return { role: r.role, content: names.length ? `${r.content}\n[Files: ${names.join(", ")}]`.trim() : r.content };
        }),
        forceReasoningEffort: parsed.data.forceReasoningEffort,
        preferredProvider: row!.preferred_provider as Provider,
        context: await aboutUser(life),
      },
      files,
      life
    );

    // A thinkingRequest means the model wants to ask before it answers —
    // nothing to save yet, since there's no real answer. The client
    // re-sends this same message with forceReasoningEffort once the user
    // picks yes/no, and that follow-up call is what actually gets saved.
    if (!result.thinkingRequest) {
      await save(result.reply!, result, result.attachments);
      await backupMapData(req.userId!, result.mapData);
    }

    res.json(result);
  } catch (err) {
    console.error("Assistant chat request failed:", err);
    res.status(502).json({ error: err instanceof Error ? err.message : "Assistant request failed" });
  }
});

const transcribeSchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().min(1),
});

assistantRouter.post("/transcribe", async (req: AuthedRequest, res) => {
  const parsed = transcribeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "audioBase64 and mimeType are required" });
  }

  try {
    const text = await transcribeAudio(parsed.data.audioBase64, parsed.data.mimeType);
    res.json({ text });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Transcription failed" });
  }
});
