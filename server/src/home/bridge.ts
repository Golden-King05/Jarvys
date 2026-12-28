// A self-hosted AI, reached without opening anything on the user's network:
// a small program on their computer asks this server for work, runs it on
// their AI, and sends the answer back.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { db } from "../db.js";

export interface Bridge {
  model: string;
  models: string[];
  cloudFallback: boolean;
  lastSeen: string | null;
}

export class HomeAiError extends Error {}

export interface Job {
  id: string;
  request: Record<string, unknown>;
}

// Waiting on the computer is kept in memory: the server is a single process,
// and a lost question is simply asked again.
interface Pending {
  userId: string;
  taken: boolean;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}
const queues = new Map<string, Job[]>();
const waiting = new Map<string, ((job: Job | null) => void)[]>();
const pending = new Map<string, Pending>();
const seen = new Map<string, number>();

const ONLINE_FOR = 45_000;
export const isOnline = (userId: string) => Date.now() - (seen.get(userId) ?? 0) < ONLINE_FOR;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function getBridge(userId: string): Promise<Bridge | null> {
  const { rows } = await db.execute({ sql: "SELECT * FROM home_bridges WHERE user_id = ?", args: [userId] });
  const row = rows[0];
  if (!row) return null;
  return {
    model: String(row.model),
    models: JSON.parse(String(row.models_json)) as string[],
    cloudFallback: !!Number(row.cloud_fallback),
    lastSeen: row.last_seen ? `${String(row.last_seen).replace(" ", "T")}Z` : null,
  };
}

// A new code replaces the old one. Only its fingerprint is kept.
export async function newCode(userId: string): Promise<string> {
  const code = `jvb_${randomBytes(32).toString("base64url")}`;
  await db.execute({
    sql: `INSERT INTO home_bridges (user_id, token_hash) VALUES (?, ?)
          ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, last_seen = NULL`,
    args: [userId, hash(code)],
  });
  seen.delete(userId);
  return code;
}

export async function userForCode(code: string): Promise<string | null> {
  if (!code.startsWith("jvb_") || code.length > 100) return null;
  const { rows } = await db.execute({ sql: "SELECT user_id FROM home_bridges WHERE token_hash = ?", args: [hash(code)] });
  return rows[0] ? String(rows[0].user_id) : null;
}

export async function saveChoices(userId: string, changes: { model?: string; cloudFallback?: boolean }) {
  if (changes.model !== undefined) await db.execute({ sql: "UPDATE home_bridges SET model = ? WHERE user_id = ?", args: [changes.model, userId] });
  if (changes.cloudFallback !== undefined)
    await db.execute({ sql: "UPDATE home_bridges SET cloud_fallback = ? WHERE user_id = ?", args: [changes.cloudFallback ? 1 : 0, userId] });
}

export async function removeBridge(userId: string) {
  await db.execute({ sql: "DELETE FROM home_bridges WHERE user_id = ?", args: [userId] });
  await db.execute({ sql: "UPDATE assistant_settings SET preferred_provider = 'groq' WHERE user_id = ? AND preferred_provider = 'local'", args: [userId] });
  seen.delete(userId);
}

// The program checked in. Saved now and then, not on every visit.
export async function checkedIn(userId: string, models?: string[]) {
  const stale = !isOnline(userId);
  seen.set(userId, Date.now());
  if (!stale && !models) return;
  if (models) {
    await db.execute({
      sql: "UPDATE home_bridges SET models_json = ?, last_seen = datetime('now') WHERE user_id = ?",
      args: [JSON.stringify(models.slice(0, 100).map((m) => m.slice(0, 200))), userId],
    });
  } else {
    await db.execute({ sql: "UPDATE home_bridges SET last_seen = datetime('now') WHERE user_id = ?", args: [userId] });
  }
}

// Waits a while for a question to arrive. `gone` is called if the program
// hangs up, so no question is handed to a closed connection.
export function nextJob(userId: string, waitMs: number, onCancel: (cancel: () => void) => void): Promise<Job | null> {
  const queued = queues.get(userId)?.shift();
  if (queued) return Promise.resolve(take(queued));
  return new Promise((resolve) => {
    const list = waiting.get(userId) ?? [];
    waiting.set(userId, list);
    const give = (job: Job | null) => {
      clearTimeout(timer);
      const at = list.indexOf(give);
      if (at >= 0) list.splice(at, 1);
      resolve(job && take(job));
    };
    const timer = setTimeout(() => give(null), waitMs);
    list.push(give);
    onCancel(() => give(null));
  });
}

function take(job: Job): Job {
  const item = pending.get(job.id);
  if (item) item.taken = true;
  return job;
}

export function finishJob(userId: string, id: string, data: unknown, error?: string): boolean {
  const item = pending.get(id);
  if (!item || item.userId !== userId) return false;
  pending.delete(id);
  clearTimeout(item.timer);
  if (error) item.reject(new HomeAiError(`Your AI reported a problem: ${error.slice(0, 300)}`));
  else item.resolve(data);
  return true;
}

// Sends one request to the user's computer and waits for the answer.
export function askHome(userId: string, request: Record<string, unknown>, limits = { pickUp: 30_000, answer: 240_000 }): Promise<unknown> {
  if (!isOnline(userId)) return Promise.reject(new HomeAiError("Your computer isn’t connected. Start the Jarvys bridge on it and try again."));
  const job = { id: randomUUID(), request };
  return new Promise((resolve, reject) => {
    const give = (error: Error) => {
      pending.delete(job.id);
      const queue = queues.get(userId);
      if (queue) queues.set(userId, queue.filter((j) => j.id !== job.id));
      reject(error);
    };
    const item: Pending = {
      userId,
      taken: false,
      resolve,
      reject,
      timer: setTimeout(() => {
        if (!item.taken) return give(new HomeAiError("Your computer didn’t pick up the question. Check that the Jarvys bridge is still running."));
        item.timer = setTimeout(() => give(new HomeAiError("Your AI took too long to answer. A smaller model may help.")), limits.answer);
      }, limits.pickUp),
    };
    pending.set(job.id, item);
    const waiter = waiting.get(userId)?.[0];
    if (waiter) waiter(job);
    else queues.set(userId, [...(queues.get(userId) ?? []), job]);
  });
}
