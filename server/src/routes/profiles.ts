// Routes for ancestors' profiles, events, and files. Mounted inside the
// genealogy router, so every request here is already signed in.
import { Router, type Response } from "express";
import { z } from "zod";
import { db, getSharedTreeOwners } from "../db.js";
import { geocode } from "../geo.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { AuthedRequest } from "../middleware/auth.js";
import { addLifeEvent, findPerson, getProfile, restoreProfileText, saveProfileText } from "../profileStore.js";

export const profilesRouter = Router();

const MAX_FILE_BYTES = 8 * 1024 * 1024;

// Whose records this request is about: your own, or (to read and add, not to
// delete) those of someone who has let this account help with their tree.
async function ownerFor(req: AuthedRequest, res: Response): Promise<{ ownerId: string; helper: boolean } | null> {
  const asked = typeof req.query.owner === "string" ? req.query.owner : "";
  if (!asked || asked === req.userId) return { ownerId: req.userId!, helper: false };
  if ((await getSharedTreeOwners(req.userId!)).includes(asked)) return { ownerId: asked, helper: true };
  res.status(404).json({ error: "That tree isn't shared with you." });
  return null;
}

const invalid = (res: Response) => res.status(400).json({ error: "Some of that was missing or too long." });

async function personOr404(ownerId: string, personId: string, res: Response) {
  const found = await findPerson(ownerId, personId);
  if (!found) res.status(404).json({ error: "That person isn't in the tree." });
  return found;
}

profilesRouter.get(
  "/people/:personId",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    if (!who) return;
    const found = await personOr404(who.ownerId, req.params.personId, res);
    if (found) res.json(await getProfile(who.ownerId, found.tree, found.person));
  })
);

const textSchema = z.object({ summary: z.string().max(1000).optional(), story: z.string().max(50_000).optional() });

profilesRouter.put(
  "/people/:personId",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = textSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const found = await personOr404(who.ownerId, req.params.personId, res);
    if (!found) return;
    await saveProfileText(who.ownerId, found.person.id, parsed.data, who.helper ? "Claude" : "You");
    res.json(await getProfile(who.ownerId, found.tree, found.person));
  })
);

profilesRouter.post(
  "/people/:personId/restore",
  asyncHandler(async (req: AuthedRequest, res) => {
    const found = await personOr404(req.userId!, req.params.personId, res);
    if (!found) return;
    await restoreProfileText(req.userId!, found.person.id);
    res.json(await getProfile(req.userId!, found.tree, found.person));
  })
);

const eventSchema = z.object({
  date: z.string().max(60).default(""),
  title: z.string().min(1).max(200),
  details: z.string().max(4000).default(""),
  place: z.string().max(200).default(""),
});

profilesRouter.post(
  "/people/:personId/events",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = eventSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const found = await personOr404(who.ownerId, req.params.personId, res);
    if (!found) return;
    await addLifeEvent(who.ownerId, found.person.id, parsed.data, who.helper ? "Claude" : "You");
    res.json(await getProfile(who.ownerId, found.tree, found.person));
  })
);

profilesRouter.delete(
  "/events/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    await db.execute({ sql: "DELETE FROM life_events WHERE id = ? AND owner_id = ?", args: [Number(req.params.id), req.userId!] });
    res.json({ ok: true });
  })
);

// The type comes from the bytes, never from what the uploader claims. SVG and
// HTML are deliberately absent: they could run code when opened.
function sniff(data: Buffer): string | null {
  const head = data.subarray(0, 12).toString("latin1");
  if (head.startsWith("\xFF\xD8\xFF")) return "image/jpeg";
  if (head.startsWith("\x89PNG")) return "image/png";
  if (head.startsWith("GIF8")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "image/webp";
  if (head.startsWith("%PDF-")) return "application/pdf";
  return null;
}

const details = {
  kind: z.enum(["document", "image"]),
  title: z.string().min(1).max(200),
  date: z.string().max(60).default(""),
  description: z.string().max(4000).default(""),
};
const uploadSchema = z.object({
  ...details,
  personId: z.string().max(200),
  fileBase64: z.string().min(1).max(12_000_000),
  thumb: z
    .string()
    .max(100_000)
    .regex(/^(data:image\/jpeg;base64,[A-Za-z0-9+/=]*)?$/)
    .default(""),
});

profilesRouter.post(
  "/files",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res);
    const found = await personOr404(req.userId!, parsed.data.personId, res);
    if (!found) return;
    const data = Buffer.from(parsed.data.fileBase64, "base64");
    const mime = sniff(data);
    if (!mime) return res.status(400).json({ error: "Only pictures and PDF files can be added." });
    if (data.length > MAX_FILE_BYTES) return res.status(400).json({ error: "That file is over 8 MB." });
    const { kind, title, date, description, thumb } = parsed.data;
    const added = await db.execute({
      sql: "INSERT INTO family_files (owner_id, kind, title, date, description, mime, thumb, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      args: [req.userId!, kind, title, date, description, mime, thumb, data],
    });
    await db.execute({
      sql: "INSERT INTO family_file_people (file_id, person_id) VALUES (?, ?)",
      args: [Number(added.lastInsertRowid), found.person.id],
    });
    res.json(await getProfile(req.userId!, found.tree, found.person));
  })
);

async function fileView(ownerId: string, fileId: number) {
  const found = await db.execute({
    sql: "SELECT id, kind, title, date, description, mime, data FROM family_files WHERE id = ? AND owner_id = ?",
    args: [fileId, ownerId],
  });
  const row = found.rows[0];
  if (!row) return null;
  const highlights = await db.execute({
    sql: "SELECT id, person_id, x, y, w, h, note, author FROM family_highlights WHERE file_id = ? ORDER BY y, x",
    args: [fileId],
  });
  return {
    id: Number(row.id),
    kind: String(row.kind),
    title: String(row.title),
    date: String(row.date),
    description: String(row.description),
    mime: String(row.mime),
    dataUri: `data:${row.mime};base64,${Buffer.from(row.data as ArrayBuffer).toString("base64")}`,
    highlights: highlights.rows.map((h) => ({
      id: Number(h.id),
      personId: String(h.person_id),
      x: Number(h.x),
      y: Number(h.y),
      w: Number(h.w),
      h: Number(h.h),
      note: String(h.note),
      author: String(h.author),
    })),
  };
}

async function sendFile(res: Response, ownerId: string, fileId: number) {
  const view = await fileView(ownerId, fileId);
  if (view) res.json(view);
  else res.status(404).json({ error: "That file isn't there." });
}

profilesRouter.get(
  "/files/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    if (who) await sendFile(res, who.ownerId, Number(req.params.id));
  })
);

const detailsSchema = z.object(details);

profilesRouter.put(
  "/files/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = detailsSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res);
    const { kind, title, date, description } = parsed.data;
    await db.execute({
      sql: "UPDATE family_files SET kind = ?, title = ?, date = ?, description = ? WHERE id = ? AND owner_id = ?",
      args: [kind, title, date, description, Number(req.params.id), req.userId!],
    });
    await sendFile(res, req.userId!, Number(req.params.id));
  })
);

profilesRouter.delete(
  "/files/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const owned = "file_id IN (SELECT id FROM family_files WHERE id = ? AND owner_id = ?)";
    await db.batch(
      [
        { sql: `DELETE FROM family_highlights WHERE ${owned}`, args: [id, req.userId!] },
        { sql: `DELETE FROM family_file_people WHERE ${owned}`, args: [id, req.userId!] },
        { sql: "DELETE FROM family_files WHERE id = ? AND owner_id = ?", args: [id, req.userId!] },
      ],
      "write"
    );
    res.json({ ok: true });
  })
);

const part = z.number().min(0).max(1);
const highlightSchema = z.object({
  personId: z.string().max(200),
  // Fractions of the picture, so they hold at any size.
  x: part,
  y: part,
  w: part,
  h: part,
  note: z.string().max(1000).default(""),
});

profilesRouter.post(
  "/files/:id/highlights",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = highlightSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const fileId = Number(req.params.id);
    if (!(await fileView(who.ownerId, fileId))) return res.status(404).json({ error: "That file isn't there." });
    if (!(await personOr404(who.ownerId, parsed.data.personId, res))) return;
    const { personId, x, y, w, h, note } = parsed.data;
    await db.batch(
      [
        {
          sql: "INSERT INTO family_highlights (file_id, person_id, x, y, w, h, note, author) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          args: [fileId, personId, x, y, w, h, note, who.helper ? "Claude" : "You"],
        },
        // Being named on a document puts it on that person's profile.
        { sql: "INSERT OR IGNORE INTO family_file_people (file_id, person_id) VALUES (?, ?)", args: [fileId, personId] },
      ],
      "write"
    );
    await sendFile(res, who.ownerId, fileId);
  })
);

profilesRouter.delete(
  "/highlights/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    await db.execute({
      sql: "DELETE FROM family_highlights WHERE id = ? AND file_id IN (SELECT id FROM family_files WHERE owner_id = ?)",
      args: [Number(req.params.id), req.userId!],
    });
    res.json({ ok: true });
  })
);

// Finds a place for the timeline map. Answers are remembered, and new lookups
// are spaced out as the map service requires.
let nextLookup = 0;
profilesRouter.get(
  "/place",
  asyncHandler(async (req: AuthedRequest, res) => {
    const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 200) : "";
    if (!query) return invalid(res);
    const known = await db.execute({ sql: "SELECT lat, lon FROM places WHERE query = ?", args: [query] });
    if (known.rows[0]) {
      const { lat, lon } = known.rows[0];
      return res.json({ point: lat === null ? null : { lat: Number(lat), lon: Number(lon) } });
    }
    const wait = Math.max(0, nextLookup - Date.now());
    nextLookup = Date.now() + wait + 1100;
    await new Promise((resolve) => setTimeout(resolve, wait));
    const result = await geocode(query);
    const point = "error" in result ? null : { lat: result.lat, lon: result.lon };
    // Only "no such place" is worth remembering, not an outage.
    if (point || ("error" in result && result.error.startsWith("Couldn't find"))) {
      await db.execute({
        sql: "INSERT OR REPLACE INTO places (query, lat, lon) VALUES (?, ?, ?)",
        args: [query, point?.lat ?? null, point?.lon ?? null],
      });
    }
    res.json({ point });
  })
);
