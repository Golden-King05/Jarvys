// The signed-in user's own family tree. It holds personal details about real
// people, so it lives only in the database, scoped to the account.
import { Router } from "express";
import { z } from "zod";
import { deleteFamilyTree, getFamilyTreeJson, saveFamilyTreeJson } from "../db.js";
import { GedcomError, parseGedcomFile } from "../gedcom.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

export const genealogyRouter = Router();
genealogyRouter.use(requireAuth);

genealogyRouter.get(
  "/",
  asyncHandler(async (req: AuthedRequest, res) => {
    const json = await getFamilyTreeJson(req.userId!);
    res.json({ tree: json ? JSON.parse(json) : null });
  })
);

const importSchema = z.object({ fileBase64: z.string().min(1).max(14_000_000) });

genealogyRouter.put(
  "/",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "That file is empty or too large." });
    }
    let tree;
    try {
      tree = parseGedcomFile(Buffer.from(parsed.data.fileBase64, "base64"));
    } catch (e) {
      return res.status(400).json({ error: e instanceof GedcomError ? e.message : "Couldn't read that file." });
    }
    await saveFamilyTreeJson(req.userId!, JSON.stringify(tree));
    res.json({ tree });
  })
);

genealogyRouter.delete(
  "/",
  asyncHandler(async (req: AuthedRequest, res) => {
    await deleteFamilyTree(req.userId!);
    res.json({ ok: true });
  })
);
