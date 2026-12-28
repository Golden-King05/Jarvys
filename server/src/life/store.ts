// Saving and loading the everyday things: reminders, notes, habits and so on.
// Every query is limited to the signed-in account.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "../db.js";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const dueSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/);

export const SCHEMAS = {
  task: z.object({
    title: z.string().trim().min(1).max(200),
    list: z.string().trim().min(1).max(40).default("To-do"),
    due: dueSchema.nullable().default(null),
    repeat: z.enum(["", "daily", "weekly", "monthly", "yearly"]).default(""),
    done: z.boolean().default(false),
    doneOn: day.nullable().default(null),
  }),
  note: z.object({
    title: z.string().max(120).default(""),
    body: z.string().max(20_000).default(""),
    pinned: z.boolean().default(false),
  }),
  memory: z.object({ text: z.string().trim().min(1).max(300) }),
  habit: z.object({ name: z.string().trim().min(1).max(60), days: z.array(day).max(4000).default([]) }),
  expense: z.object({
    amount: z.number().positive().max(10_000_000),
    category: z.string().trim().min(1).max(30).default("Other"),
    note: z.string().max(200).default(""),
    day,
  }),
  // One per account: chapters read, by Bible book number.
  reading: z.object({
    read: z.record(z.array(z.number().int().min(1).max(150))).default({}),
    // The last chapter marked, so "next" carries on from there.
    last: z.object({ book: z.number().int().min(1).max(66), chapter: z.number().int().min(1).max(150) }).nullable().default(null),
  }),
  // One per account.
  budget: z.object({ monthly: z.number().min(0).max(10_000_000) }),
  // Birthdays and other days to look forward to. Year 0000 means not known.
  date: z.object({ title: z.string().trim().min(1).max(100), day, yearly: z.boolean().default(true) }),
  // A memory verse; `step` is how far apart its reviews have grown.
  verse: z.object({
    reference: z.string().trim().min(3).max(60),
    text: z.string().max(2000).default(""),
    step: z.number().int().min(0).max(6).default(0),
    due: day.nullable().default(null),
  }),
  // The next four are the ministry record. It is never given to the AI.
  // One per month.
  ministry: z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    shared: z.boolean().default(false),
    studies: z.number().int().min(0).max(100).default(0),
    log: z.array(z.object({ day, minutes: z.number().int().min(1).max(1440) })).max(400).default([]),
  }),
  visit: z.object({
    name: z.string().trim().min(1).max(60),
    note: z.string().max(1000).default(""),
    next: day.nullable().default(null),
    study: z.boolean().default(false),
  }),
  // One per account: the monthly hours a pioneer is aiming for, or 0.
  ministryGoal: z.object({ hours: z.number().int().min(0).max(200) }),
};

export type Kind = keyof typeof SCHEMAS;
export type Data<K extends Kind> = z.infer<(typeof SCHEMAS)[K]>;
export type Item<K extends Kind> = Data<K> & { id: string; createdAt: string };

export const isKind = (k: unknown): k is Kind => typeof k === "string" && Object.prototype.hasOwnProperty.call(SCHEMAS, k);

const MAX_PER_KIND = 3000;
export class LifeError extends Error {}

interface Row {
  id: string;
  kind: string;
  data_json: string;
  created_at: string;
}

const item = <K extends Kind>(row: Row): Item<K> => ({ ...JSON.parse(row.data_json), id: row.id, createdAt: row.created_at });

export async function listItems<K extends Kind>(userId: string, kind: K): Promise<Item<K>[]> {
  const { rows } = await db.execute({
    sql: "SELECT id, kind, data_json, created_at FROM life_items WHERE user_id = ? AND kind = ? ORDER BY created_at, rowid",
    args: [userId, kind],
  });
  return (rows as unknown as Row[]).map((r) => item<K>(r));
}

export async function allItems(userId: string): Promise<{ kind: string; id: string; createdAt: string; data: unknown }[]> {
  const { rows } = await db.execute({
    sql: "SELECT id, kind, data_json, created_at FROM life_items WHERE user_id = ? ORDER BY kind, created_at, rowid",
    args: [userId],
  });
  return (rows as unknown as Row[]).map((r) => ({ kind: r.kind, id: r.id, createdAt: r.created_at, data: JSON.parse(r.data_json) }));
}

function check<K extends Kind>(kind: K, data: unknown): Data<K> {
  const parsed = SCHEMAS[kind].safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new LifeError(`${issue?.path.join(".") || "input"}: ${issue?.message ?? "invalid"}`);
  }
  return parsed.data as Data<K>;
}

export async function addItem<K extends Kind>(userId: string, kind: K, data: unknown): Promise<Item<K>> {
  const clean = check(kind, data);
  const { rows } = await db.execute({ sql: "SELECT COUNT(*) AS n FROM life_items WHERE user_id = ? AND kind = ?", args: [userId, kind] });
  if (Number(rows[0].n) >= MAX_PER_KIND) throw new LifeError("That list is full. Delete some old ones first.");
  const id = randomUUID();
  await db.execute({ sql: "INSERT INTO life_items (id, user_id, kind, data_json) VALUES (?, ?, ?, ?)", args: [id, userId, kind, JSON.stringify(clean)] });
  return { ...clean, id, createdAt: new Date().toISOString() } as Item<K>;
}

async function getRow(userId: string, id: string): Promise<Row | undefined> {
  const { rows } = await db.execute({ sql: "SELECT id, kind, data_json, created_at FROM life_items WHERE id = ? AND user_id = ?", args: [id, userId] });
  return rows[0] as unknown as Row | undefined;
}

export async function updateItem(userId: string, id: string, patch: object): Promise<Item<Kind> | null> {
  const row = await getRow(userId, id);
  if (!row || !isKind(row.kind)) return null;
  const clean = check(row.kind, { ...JSON.parse(row.data_json), ...patch });
  await db.execute({ sql: "UPDATE life_items SET data_json = ? WHERE id = ? AND user_id = ?", args: [JSON.stringify(clean), id, userId] });
  return { ...clean, id, createdAt: row.created_at } as Item<Kind>;
}

export async function removeItem(userId: string, id: string): Promise<boolean> {
  const result = await db.execute({ sql: "DELETE FROM life_items WHERE id = ? AND user_id = ?", args: [id, userId] });
  return result.rowsAffected > 0;
}

// For the kinds with one record per account.
export async function oneItem<K extends "reading" | "budget">(userId: string, kind: K): Promise<Item<K> | null> {
  return (await listItems(userId, kind))[0] ?? null;
}

export async function setOne<K extends "reading" | "budget">(userId: string, kind: K, data: Data<K>): Promise<void> {
  const current = await oneItem(userId, kind);
  if (current) await updateItem(userId, current.id, data);
  else await addItem(userId, kind, data);
}
