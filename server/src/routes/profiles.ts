// Routes for ancestors' profiles, events, and files. Mounted inside the
// genealogy router, so every request here is already signed in.
import { Router, type Response } from "express";
import { z } from "zod";
import { db, getSharedTreeOwners } from "../db.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import type { AuthedRequest } from "../middleware/auth.js";
import { addLifeEvent, findPerson, getProfile, MARKS, restoreProfileText, saveProfileText, setConfidence, setMark } from "../profileStore.js";

export const profilesRouter = Router();

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_PAGES = 50;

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

const markSchema = z.object({ mark: z.enum(MARKS), on: z.boolean() });

profilesRouter.put(
  "/people/:personId/marks",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = markSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const found = await personOr404(who.ownerId, req.params.personId, res);
    if (!found) return;
    await setMark(who.ownerId, found.person.id, parsed.data.mark, parsed.data.on);
    res.json(await getProfile(who.ownerId, found.tree, found.person));
  })
);

const confidenceSchema = z.object({
  percent: z.number().int().min(0).max(100).nullable(),
  reason: z.string().max(1000).default(""),
});

profilesRouter.put(
  "/people/:personId/confidence",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = confidenceSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const found = await personOr404(who.ownerId, req.params.personId, res);
    if (!found) return;
    const { percent, reason } = parsed.data;
    await setConfidence(who.ownerId, found.person.id, percent, reason, who.helper ? "Claude" : "You");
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
const pageSchema = z.object({
  fileBase64: z.string().min(1).max(12_000_000),
  thumb: z
    .string()
    .max(100_000)
    .regex(/^(data:image\/jpeg;base64,[A-Za-z0-9+/=]*)?$/)
    .default(""),
});
const uploadSchema = pageSchema.extend({ ...details, personId: z.string().max(200) });

// The bytes to store, or null after saying why not.
function readPage(fileBase64: string, res: Response): { data: Buffer; mime: string } | null {
  const data = Buffer.from(fileBase64, "base64");
  const mime = sniff(data);
  if (!mime) res.status(400).json({ error: "Only pictures and PDF files can be added." });
  else if (data.length > MAX_FILE_BYTES) res.status(400).json({ error: "That file is over 8 MB." });
  else return { data, mime };
  return null;
}

profilesRouter.post(
  "/files",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = uploadSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const found = await personOr404(who.ownerId, parsed.data.personId, res);
    if (!found) return;
    const page = readPage(parsed.data.fileBase64, res);
    if (!page) return;
    const { kind, title, date, description, thumb } = parsed.data;
    const added = await db.execute({
      sql: "INSERT INTO family_files (owner_id, kind, title, date, description, mime, thumb, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      args: [who.ownerId, kind, title, date, description, page.mime, thumb, page.data],
    });
    const fileId = Number(added.lastInsertRowid);
    await db.execute({
      sql: "INSERT INTO family_file_people (file_id, person_id) VALUES (?, ?)",
      args: [fileId, found.person.id],
    });
    // The id lets further pages be sent one at a time.
    res.json({ ...(await getProfile(who.ownerId, found.tree, found.person)), addedFileId: fileId });
  })
);

async function pageCount(ownerId: string, fileId: number): Promise<number> {
  const found = await db.execute({
    sql: `SELECT count(p.page) + 1 AS pages FROM family_files f LEFT JOIN family_file_pages p ON p.file_id = f.id
          WHERE f.id = ? AND f.owner_id = ? GROUP BY f.id`,
    args: [fileId, ownerId],
  });
  return found.rows[0] ? Number(found.rows[0].pages) : 0;
}

async function fileView(ownerId: string, fileId: number, asked = 1) {
  const pages = await pageCount(ownerId, fileId);
  if (!pages) return null;
  const page = Math.min(pages, Math.max(1, Math.trunc(asked) || 1));
  const [file, content, highlights] = await Promise.all([
    db.execute({ sql: "SELECT id, kind, title, date, description FROM family_files WHERE id = ?", args: [fileId] }),
    db.execute(
      page === 1
        ? { sql: "SELECT mime, data FROM family_files WHERE id = ?", args: [fileId] }
        : { sql: "SELECT mime, data FROM family_file_pages WHERE file_id = ? AND page = ?", args: [fileId, page] }
    ),
    db.execute({
      sql: "SELECT id, person_id, page, x, y, w, h, note, author FROM family_highlights WHERE file_id = ? ORDER BY page, y, x",
      args: [fileId],
    }),
  ]);
  const row = file.rows[0];
  const { mime, data } = content.rows[0];
  return {
    id: Number(row.id),
    kind: String(row.kind),
    title: String(row.title),
    date: String(row.date),
    description: String(row.description),
    mime: String(mime),
    page,
    pages,
    dataUri: `data:${mime};base64,${Buffer.from(data as ArrayBuffer).toString("base64")}`,
    highlights: highlights.rows.map((h) => ({
      id: Number(h.id),
      personId: String(h.person_id),
      page: Number(h.page),
      x: Number(h.x),
      y: Number(h.y),
      w: Number(h.w),
      h: Number(h.h),
      note: String(h.note),
      author: String(h.author),
    })),
  };
}

async function sendFile(res: Response, ownerId: string, fileId: number, page?: number) {
  const view = await fileView(ownerId, fileId, page);
  if (view) res.json(view);
  else res.status(404).json({ error: "That file isn't there." });
}

profilesRouter.get(
  "/files/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    if (who) await sendFile(res, who.ownerId, Number(req.params.id), Number(req.query.page));
  })
);

profilesRouter.post(
  "/files/:id/pages",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = pageSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const fileId = Number(req.params.id);
    const pages = await pageCount(who.ownerId, fileId);
    if (!pages) return res.status(404).json({ error: "That file isn't there." });
    if (pages >= MAX_PAGES) return res.status(400).json({ error: `A document can have up to ${MAX_PAGES} pages.` });
    const page = readPage(parsed.data.fileBase64, res);
    if (!page) return;
    await db.execute({
      sql: "INSERT INTO family_file_pages (file_id, page, mime, thumb, data) VALUES (?, ?, ?, ?, ?)",
      args: [fileId, pages + 1, page.mime, parsed.data.thumb, page.data],
    });
    res.json({ pages: pages + 1 });
  })
);

profilesRouter.delete(
  "/files/:id/pages/:page",
  asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const page = Number(req.params.page);
    const pages = await pageCount(req.userId!, id);
    if (pages < 2 || !Number.isInteger(page) || page < 1 || page > pages) {
      return res.status(400).json({ error: "That page can't be removed." });
    }
    await db.batch(
      [
        { sql: "DELETE FROM family_highlights WHERE file_id = ? AND page = ?", args: [id, page] },
        // Removing the first page moves the second into its place.
        ...(page === 1
          ? [
              {
                sql: `UPDATE family_files SET (mime, thumb, data) =
                        (SELECT mime, thumb, data FROM family_file_pages WHERE file_id = ?1 AND page = 2) WHERE id = ?1`,
                args: [id],
              },
            ]
          : []),
        { sql: "DELETE FROM family_file_pages WHERE file_id = ? AND page = ?", args: [id, Math.max(page, 2)] },
        // Renumbered by way of negatives so no two pages ever share a number.
        { sql: "UPDATE family_file_pages SET page = 1 - page WHERE file_id = ? AND page > ?", args: [id, Math.max(page, 2)] },
        { sql: "UPDATE family_file_pages SET page = -page WHERE file_id = ? AND page < 0", args: [id] },
        { sql: "UPDATE family_highlights SET page = page - 1 WHERE file_id = ? AND page > ?", args: [id, page] },
      ],
      "write"
    );
    await sendFile(res, req.userId!, id, Math.min(page, pages - 1));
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
        { sql: `DELETE FROM family_file_pages WHERE ${owned}`, args: [id, req.userId!] },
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
  page: z.number().int().min(1).default(1),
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
    const pages = await pageCount(who.ownerId, fileId);
    if (!pages) return res.status(404).json({ error: "That file isn't there." });
    if (parsed.data.page > pages) return invalid(res);
    if (!(await personOr404(who.ownerId, parsed.data.personId, res))) return;
    const { personId, page, x, y, w, h, note } = parsed.data;
    await db.batch(
      [
        {
          sql: "INSERT INTO family_highlights (file_id, person_id, page, x, y, w, h, note, author) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          args: [fileId, personId, page, x, y, w, h, note, who.helper ? "Claude" : "You"],
        },
        // Being named on a document puts it on that person's profile.
        { sql: "INSERT OR IGNORE INTO family_file_people (file_id, person_id) VALUES (?, ?)", args: [fileId, personId] },
      ],
      "write"
    );
    await sendFile(res, who.ownerId, fileId, page);
  })
);

const boxSchema = z.object({ x: part, y: part, w: part, h: part });

// Straightens a box that missed its line. A helper may move only its own.
profilesRouter.put(
  "/highlights/:id",
  asyncHandler(async (req: AuthedRequest, res) => {
    const who = await ownerFor(req, res);
    const parsed = boxSchema.safeParse(req.body);
    if (!who) return;
    if (!parsed.success) return invalid(res);
    const { x, y, w, h } = parsed.data;
    const moved = await db.execute({
      sql: `UPDATE family_highlights SET x = ?, y = ?, w = ?, h = ?
            WHERE id = ? AND file_id IN (SELECT id FROM family_files WHERE owner_id = ?)
            ${who.helper ? "AND author = 'Claude'" : ""}`,
      args: [x, y, w, h, Number(req.params.id), who.ownerId],
    });
    if (!moved.rowsAffected) return res.status(404).json({ error: "That highlight can't be moved." });
    res.json({ ok: true });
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
