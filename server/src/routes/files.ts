import express, { Router, type Response } from "express";
import { z } from "zod";
import { ConvertError, convertFile, formatOf, FORMATS, MAX_FILE_BYTES } from "../convert/index.js";
import { cleanName, getFile, saveFile } from "../fileStore.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

export const filesRouter = Router();
filesRouter.use(requireAuth);

const uploadSchema = z.object({ name: z.string().min(1).max(300), dataBase64: z.string().min(1) });

function readUpload(dataBase64: string, res: Response): Buffer | null {
  const data = Buffer.from(dataBase64, "base64");
  if (!data.length) res.status(400).json({ error: "That file is empty." });
  else if (data.length > MAX_FILE_BYTES) res.status(400).json({ error: "That file is over 10 MB, which is the most I can take." });
  else return data;
  return null;
}

filesRouter.get("/formats", (_req, res) => res.json({ formats: FORMATS }));

const header = (value: unknown) => {
  try {
    return decodeURIComponent(String(value ?? "")).slice(0, 300);
  } catch {
    return "";
  }
};

// Used by the Tools screen: converts and hands straight back. Nothing is kept.
// The file travels as plain bytes, so large ones fit; the name and target go
// in headers so file names don't end up in web addresses. (Signing in is
// checked before any of the file is read.)
filesRouter.post(
  "/convert",
  express.raw({ type: "application/octet-stream", limit: "50mb" }),
  asyncHandler(async (req: AuthedRequest, res) => {
    const name = cleanName(header(req.headers["x-file-name"]) || "file");
    const to = header(req.headers["x-convert-to"]).slice(0, 12);
    const data = req.body;
    if (!Buffer.isBuffer(data) || !data.length || !to) return res.status(400).json({ error: "A file and a target type are needed. Try refreshing the app." });
    try {
      const out = await convertFile({ name, data }, to);
      res.set({ "Content-Type": out.mime, "X-File-Name": encodeURIComponent(out.name), "Access-Control-Expose-Headers": "X-File-Name" });
      res.send(out.data);
    } catch (err) {
      if (err instanceof ConvertError) return res.status(400).json({ error: err.message });
      throw err;
    }
  })
);

// A file attached to a chat message is stored first, then named by its id.
filesRouter.post(
  "/",
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = uploadSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "No file came through." });
    const data = readUpload(parsed.data.dataBase64, res);
    if (!data) return;
    const mime = formatOf({ name: parsed.data.name, data })?.mime ?? "application/octet-stream";
    res.json(await saveFile(req.userId!, parsed.data.name, mime, data));
  })
);

filesRouter.get(
  "/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    const file = await getFile(req.userId!, req.params.id);
    if (!file) return res.status(404).json({ error: "That file is no longer saved. Only your newest 30 are kept." });
    res.json({ name: file.name, mime: file.mime, size: file.size, dataBase64: file.data.toString("base64") });
  })
);
