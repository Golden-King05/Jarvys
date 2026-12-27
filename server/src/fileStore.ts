// Chat files, kept in the database because the server's disk doesn't last.
import { randomUUID } from "node:crypto";
import { db } from "./db.js";

// Enough to come back to recent files without the database growing forever.
const KEEP_PER_USER = 30;

export interface FileMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export interface StoredFile extends FileMeta {
  data: Buffer;
}

export const cleanName = (name: string) =>
  name
    .replace(/[\\/\x00-\x1f\x7f<>:"|?*]+/g, "-")
    .replace(/^\.+/, "")
    .slice(-120)
    .trim() || "file";

export async function saveFile(userId: string, name: string, mime: string, data: Buffer): Promise<FileMeta> {
  const meta = { id: randomUUID(), name: cleanName(name), mime, size: data.length };
  await db.batch(
    [
      { sql: "INSERT INTO chat_files (id, user_id, name, mime, size, data) VALUES (?, ?, ?, ?, ?, ?)", args: [meta.id, userId, meta.name, mime, meta.size, data] },
      {
        sql: `DELETE FROM chat_files WHERE user_id = ? AND id NOT IN
                (SELECT id FROM chat_files WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
        args: [userId, userId, KEEP_PER_USER],
      },
    ],
    "write"
  );
  return meta;
}

export async function getFile(userId: string, id: string): Promise<StoredFile | null> {
  const { rows } = await db.execute({ sql: "SELECT id, name, mime, size, data FROM chat_files WHERE id = ? AND user_id = ?", args: [id, userId] });
  const row = rows[0] as unknown as (FileMeta & { data: ArrayBuffer | Uint8Array }) | undefined;
  if (!row) return null;
  return { id: row.id, name: row.name, mime: row.mime, size: Number(row.size), data: Buffer.from(row.data as Uint8Array) };
}
