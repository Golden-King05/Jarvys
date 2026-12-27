import { createReadStream, createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { ConvertError, formatOf, FORMATS, MAX_FILE_BYTES } from "../convert/index.js";
import { convertOnDisk, workFolder } from "../convert/isolate.js";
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

const MAX_TOOLS_BYTES = 50 * 1024 * 1024;

// Writes the upload to disk as it arrives, so it never sits in memory.
// Returns its size; anything past the limit is read and thrown away.
async function receive(req: Request, file: string): Promise<number> {
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      done(null, size > MAX_TOOLS_BYTES ? undefined : chunk);
    },
  });
  await pipeline(req, limit, createWriteStream(file));
  return size;
}

// Used by the Tools screen: converts and hands straight back. Nothing is kept.
// The file travels as plain bytes, so large ones fit; the name and target go
// in headers so file names don't end up in web addresses. (Signing in is
// checked before any of the file is read.)
filesRouter.post(
  "/convert",
  asyncHandler(async (req: AuthedRequest, res) => {
    const name = cleanName(header(req.headers["x-file-name"]) || "file");
    const to = header(req.headers["x-convert-to"]).slice(0, 12);
    if (!req.is("application/octet-stream") || !to) return res.status(400).json({ error: "A file and a target type are needed. Try refreshing the app." });
    const folder = await workFolder();
    try {
      const input = path.join(folder, "input");
      const size = await receive(req, input);
      if (!size) return res.status(400).json({ error: "That file is empty." });
      if (size > MAX_TOOLS_BYTES) return res.status(413).json({ error: "That file is too big." });
      const out = await convertOnDisk(folder, { name, path: input }, to);
      res.set({ "Content-Type": out.mime, "X-File-Name": encodeURIComponent(out.name), "Access-Control-Expose-Headers": "X-File-Name" });
      await pipeline(createReadStream(out.path), res);
    } catch (err) {
      if (err instanceof ConvertError) return res.status(400).json({ error: err.message });
      throw err;
    } finally {
      await rm(folder, { recursive: true, force: true });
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
