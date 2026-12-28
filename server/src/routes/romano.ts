// Connecting Index Romano, choosing what chat may read, and the summary the
// Today page shows.
import { Router } from "express";
import { z } from "zod";
import { localNow } from "../life/dates.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { forgetSummary, summary, verseText } from "../romano/features.js";
import { APP_URL, disconnect, finishSignIn, permissions, returned, RomanoError, setPermissions, startSignIn } from "../romano/link.js";

export const romanoRouter = Router();

const back = (params: Record<string, string>) => `${APP_URL}${APP_URL.includes("?") ? "&" : "?"}${new URLSearchParams(params)}`;

// Index Romano sends the browser here; no login travels with it.
romanoRouter.get(
  "/callback",
  asyncHandler(async (req, res) => {
    const { code, state, error } = req.query;
    res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
    if (typeof code !== "string" || typeof state !== "string") {
      return res.redirect(back({ romano_error: error === "access_denied" ? "You didn’t allow it, so nothing was connected." : "The sign-in didn’t finish." }));
    }
    try {
      res.redirect(back({ romano: await returned(state, code) }));
    } catch (err) {
      console.error("Index Romano sign-in failed:", err);
      res.redirect(back({ romano_error: err instanceof RomanoError ? err.message : "The sign-in didn’t finish." }));
    }
  })
);

romanoRouter.use(requireAuth);

const status = async (userId: string) => {
  const allowed = await permissions(userId);
  return { connected: !!allowed, ...(allowed ?? { bible: true, study: false, congregation: false }) };
};

// Turns a RomanoError into an answer the app can show.
const guarded = (work: (req: AuthedRequest) => Promise<unknown>) =>
  asyncHandler(async (req: AuthedRequest, res) => {
    try {
      res.json(await work(req));
    } catch (err) {
      if (!(err instanceof RomanoError)) throw err;
      res.status(502).json({ error: err.message });
    }
  });

romanoRouter.get("/status", guarded((req) => status(req.userId!)));

romanoRouter.post("/connect", guarded(async (req) => ({ url: await startSignIn(req.userId!) })));

romanoRouter.post(
  "/finish",
  guarded(async (req) => {
    await finishSignIn(req.userId!, String(req.body?.ticket ?? ""));
    forgetSummary(req.userId!);
    return status(req.userId!);
  })
);

const permissionSchema = z.object({ bible: z.boolean().optional(), study: z.boolean().optional(), congregation: z.boolean().optional() });

romanoRouter.put(
  "/settings",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = permissionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
    await setPermissions(req.userId!, parsed.data);
    res.json(await status(req.userId!));
  })
);

romanoRouter.delete(
  "/",
  asyncHandler(async (req: AuthedRequest, res) => {
    await disconnect(req.userId!);
    forgetSummary(req.userId!);
    res.status(204).end();
  })
);

romanoRouter.get(
  "/summary",
  guarded((req) => summary(req.userId!, localNow(typeof req.query.now === "string" ? req.query.now : undefined).slice(0, 10)))
);

// The words of a verse, for the memory cards. No AI is involved.
romanoRouter.get(
  "/verse",
  guarded(async (req) => ({ text: await verseText(req.userId!, String(req.query.ref ?? "").slice(0, 60)) }))
);
