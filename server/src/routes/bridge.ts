// Two doors: one for the program on the user's computer (it signs in with its
// connection code), one for the app.
import { Router, type Request } from "express";
import { z } from "zod";
import { askHome, checkedIn, finishJob, getBridge, HomeAiError, isOnline, newCode, nextJob, removeBridge, saveChoices, userForCode } from "../home/bridge.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

export const bridgeRouter = Router();

const whose = (req: Request) => userForCode((req.header("authorization") ?? "").replace(/^Bearer\s+/i, ""));
const BAD_CODE = { error: "That connection code no longer works. Make a new one in Jarvys under Settings." };

const pollSchema = z.object({ models: z.array(z.string().max(300)).max(200).optional() });

bridgeRouter.post(
  "/poll",
  asyncHandler(async (req, res) => {
    const userId = await whose(req);
    if (!userId) return res.status(401).json(BAD_CODE);
    const parsed = pollSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
    await checkedIn(userId, parsed.data.models);
    // Answered at once after saying which models there are; otherwise held.
    const job = await nextJob(userId, parsed.data.models ? 0 : 25_000, (cancel) => res.on("close", () => res.writableFinished || cancel()));
    await checkedIn(userId);
    const bridge = await getBridge(userId);
    res.json({ job, model: bridge?.model ?? "" });
  })
);

const resultSchema = z.object({ id: z.string().max(64), data: z.unknown().optional(), error: z.string().max(2000).optional() });

bridgeRouter.post(
  "/result",
  asyncHandler(async (req, res) => {
    const userId = await whose(req);
    if (!userId) return res.status(401).json(BAD_CODE);
    const parsed = resultSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
    await checkedIn(userId);
    finishJob(userId, parsed.data.id, parsed.data.data, parsed.data.error);
    res.status(204).end();
  })
);

const status = async (userId: string) => {
  const bridge = await getBridge(userId);
  return { paired: !!bridge, online: !!bridge && isOnline(userId), lastSeen: bridge?.lastSeen ?? null, models: bridge?.models ?? [], model: bridge?.model ?? "", cloudFallback: bridge?.cloudFallback ?? false };
};

bridgeRouter.get("/status", requireAuth, asyncHandler(async (req: AuthedRequest, res) => res.json(await status(req.userId!))));

bridgeRouter.post("/code", requireAuth, asyncHandler(async (req: AuthedRequest, res) => res.json({ code: await newCode(req.userId!) })));

const choicesSchema = z.object({ model: z.string().max(300).optional(), cloudFallback: z.boolean().optional() });

bridgeRouter.put(
  "/settings",
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = choicesSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
    await saveChoices(req.userId!, parsed.data);
    res.json(await status(req.userId!));
  })
);

bridgeRouter.delete(
  "/",
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    await removeBridge(req.userId!);
    res.status(204).end();
  })
);

// "Try it": a tiny question, to check the whole path works.
bridgeRouter.post(
  "/test",
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const started = Date.now();
    try {
      const data = (await askHome(req.userId!, { messages: [{ role: "user", content: "Say hello in five words or fewer." }], max_tokens: 500 })) as {
        choices?: { message?: { content?: string } }[];
      };
      const reply = (data.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      res.json({ reply: reply.slice(0, 300) || "(an empty answer)", seconds: Math.round((Date.now() - started) / 100) / 10 });
    } catch (err) {
      if (!(err instanceof HomeAiError)) throw err;
      res.status(502).json({ error: err.message });
    }
  })
);
