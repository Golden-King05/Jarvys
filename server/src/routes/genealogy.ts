// Family trees hold personal details about real people, so each lives only in
// the database. Its owner can see it, and so can one helper account if the
// owner turns that on.
import { Router } from "express";
import { z } from "zod";
import {
  deleteFamilyTree,
  getFamilyTree,
  getFamilyTreeChanges,
  getLastFamilyTreeChange,
  getSharedTreeOwners,
  importFamilyTreeJson,
  revertFamilyTreeChange,
  saveFamilyTreeChange,
  setFamilyTreeHelper,
  setJarvysTreeAccess,
} from "../db.js";
import { GedcomError, parseGedcomFile } from "../gedcom.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { applyEdits, EditError, editSchema, undoEdits } from "../treeEdit.js";
import { getConfidences, getMarks } from "../profileStore.js";
import { profilesRouter } from "./profiles.js";

export const genealogyRouter = Router();
genealogyRouter.use(requireAuth);
genealogyRouter.use(profilesRouter);

async function view(ownerId: string) {
  const stored = await getFamilyTree(ownerId);
  return {
    tree: stored ? JSON.parse(stored.json) : null,
    helperEmail: stored?.helperEmail ?? null,
    jarvysAccess: stored?.jarvysAccess ?? false,
    changes: await getFamilyTreeChanges(ownerId),
    marks: await getMarks(ownerId),
    confidence: await getConfidences(ownerId),
  };
}

genealogyRouter.get(
  "/",
  asyncHandler(async (req: AuthedRequest, res) => {
    res.json(await view(req.userId!));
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
    await importFamilyTreeJson(req.userId!, JSON.stringify(tree));
    res.json(await view(req.userId!));
  })
);

genealogyRouter.delete(
  "/",
  asyncHandler(async (req: AuthedRequest, res) => {
    await deleteFamilyTree(req.userId!);
    res.json({ ok: true });
  })
);

const helperSchema = z.object({ email: z.string().email().nullable() });

genealogyRouter.put(
  "/helper",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = helperSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid email address." });
    if (!(await setFamilyTreeHelper(req.userId!, parsed.data.email))) {
      return res.status(404).json({ error: "There's no account with that email address." });
    }
    res.json(await view(req.userId!));
  })
);

genealogyRouter.put(
  "/jarvys",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
    await setJarvysTreeAccess(req.userId!, parsed.data.enabled);
    res.json(await view(req.userId!));
  })
);

genealogyRouter.post(
  "/undo",
  asyncHandler(async (req: AuthedRequest, res) => {
    const last = await getLastFamilyTreeChange(req.userId!);
    const stored = await getFamilyTree(req.userId!);
    if (!last || !stored) return res.status(404).json({ error: "There's nothing to undo." });
    const tree = JSON.parse(stored.json);
    undoEdits(tree, JSON.parse(last.beforeJson));
    await revertFamilyTreeChange(req.userId!, last.id, JSON.stringify(tree));
    res.json(await view(req.userId!));
  })
);

// The helper's side: only trees whose owner named this account.
genealogyRouter.get(
  "/shared",
  asyncHandler(async (req: AuthedRequest, res) => {
    const owners = await getSharedTreeOwners(req.userId!);
    res.json({ trees: await Promise.all(owners.map(async (ownerId) => ({ ownerId, ...(await view(ownerId)) }))) });
  })
);

const editsSchema = z.object({ reason: z.string().min(1).max(500), edits: z.array(editSchema).min(1).max(50) });

genealogyRouter.post(
  "/shared/:ownerId/edits",
  asyncHandler(async (req: AuthedRequest, res) => {
    const ownerId = req.params.ownerId;
    // Checked on every edit, so turning access off takes effect at once.
    if (!(await getSharedTreeOwners(req.userId!)).includes(ownerId)) {
      return res.status(404).json({ error: "That tree isn't shared with you." });
    }
    const parsed = editsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    }
    const tree = JSON.parse((await getFamilyTree(ownerId))!.json);
    let result;
    try {
      result = applyEdits(tree, parsed.data.edits);
    } catch (e) {
      if (e instanceof EditError) return res.status(400).json({ error: e.message });
      throw e;
    }
    await saveFamilyTreeChange(ownerId, JSON.stringify(tree), {
      author: "Claude",
      summary: result.summary,
      reason: parsed.data.reason,
      beforeJson: JSON.stringify(result.before),
    });
    res.json({ summary: result.summary, changes: await getFamilyTreeChanges(ownerId) });
  })
);
