// Signing in to Index Romano and talking to it. Index Romano speaks MCP over
// HTTP with OAuth sign-in: the user allows Jarvys on Index Romano's own page,
// and Jarvys keeps the resulting tokens, encrypted.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db } from "../db.js";

const BASE = (process.env.ROMANO_URL ?? "https://prayer-crons.vercel.app").replace(/\/+$/, "");
const MCP_URL = `${BASE}/mcp`;
const SCOPE = "index-romano";
const PROTOCOL = "2025-06-18";

export const APP_URL = process.env.APP_URL ?? "https://golden-king05.github.io/Jarvys/";

export class RomanoError extends Error {}

// The address Index Romano sends the browser back to.
const redirectUri = () =>
  `${(process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${process.env.PORT ?? 4000}`).replace(/\/+$/, "")}/romano/callback`;

export interface Permissions {
  bible: boolean;
  study: boolean;
  congregation: boolean;
}

interface Tokens {
  access: string;
  refresh: string;
  expires: number;
}

// ---- storage ----------------------------------------------------------------

const key = () => createHash("sha256").update(`romano-tokens:${process.env.JWT_SECRET ?? ""}`).digest();

function seal(tokens: Tokens): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

function unseal(secret: string): Tokens {
  const [iv, tag, data] = secret.split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")) as Tokens;
}

async function row(userId: string) {
  const { rows } = await db.execute({ sql: "SELECT * FROM romano_links WHERE user_id = ?", args: [userId] });
  return rows[0];
}

export async function permissions(userId: string): Promise<Permissions | null> {
  const r = await row(userId);
  if (!r) return null;
  return { bible: !!Number(r.ai_bible), study: !!Number(r.ai_study), congregation: !!Number(r.ai_congregation) };
}

export async function setPermissions(userId: string, changes: Partial<Permissions>) {
  for (const [name, column] of [
    ["bible", "ai_bible"],
    ["study", "ai_study"],
    ["congregation", "ai_congregation"],
  ] as const) {
    if (changes[name] !== undefined) await db.execute({ sql: `UPDATE romano_links SET ${column} = ? WHERE user_id = ?`, args: [changes[name] ? 1 : 0, userId] });
  }
}

// ---- signing in -------------------------------------------------------------

// Sign-ins in progress. Both kinds expire after ten minutes.
const TEN_MINUTES = 10 * 60_000;
const starting = new Map<string, { userId: string; verifier: string; at: number }>();
const finishing = new Map<string, { userId: string; tokens: Tokens; at: number }>();

function prune() {
  const old = Date.now() - TEN_MINUTES;
  for (const map of [starting, finishing]) for (const [k, v] of map) if (v.at < old) map.delete(k);
}

async function clientId(redirectUri: string, forget = false): Promise<string> {
  if (forget) await db.execute({ sql: "DELETE FROM romano_client WHERE redirect_uri = ?", args: [redirectUri] });
  const { rows } = await db.execute({ sql: "SELECT client_id FROM romano_client WHERE redirect_uri = ?", args: [redirectUri] });
  if (rows[0]) return String(rows[0].client_id);
  const res = await fetch(`${BASE}/oauth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Jarvys",
      client_uri: APP_URL,
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: SCOPE,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as { client_id?: string; error_description?: string; error?: string };
  if (!res.ok || !data.client_id) throw new RomanoError(`Index Romano didn’t accept Jarvys: ${data.error_description ?? data.error ?? res.status}`);
  await db.execute({ sql: "INSERT OR REPLACE INTO romano_client (redirect_uri, client_id) VALUES (?, ?)", args: [redirectUri, data.client_id] });
  return data.client_id;
}

// The address of Index Romano's "allow Jarvys?" page.
export async function startSignIn(userId: string): Promise<string> {
  prune();
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const back = redirectUri();
  const id = await clientId(back);
  starting.set(state, { userId, verifier, at: Date.now() });
  const params = new URLSearchParams({
    response_type: "code",
    client_id: id,
    redirect_uri: back,
    scope: SCOPE,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: MCP_URL,
  });
  return `${BASE}/oauth/authorize?${params}`;
}

async function tokenRequest(body: Record<string, string>): Promise<Tokens | null> {
  const res = await fetch(`${BASE}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) {
    if (res.status >= 500) throw new RomanoError("Index Romano isn’t answering right now. Try again shortly.");
    return null;
  }
  return { access: data.access_token, refresh: data.refresh_token ?? body.refresh_token ?? "", expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
}

// Index Romano sent the browser back. The tokens wait under a one-time ticket
// until the signed-in app claims them, so nobody can attach their Index Romano
// to someone else's Jarvys, or the other way round.
export async function returned(state: string, code: string): Promise<string> {
  prune();
  const started = starting.get(state);
  if (!started) throw new RomanoError("That sign-in took too long. Try again from Settings.");
  starting.delete(state);
  const tokens = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(),
    client_id: await clientId(redirectUri()),
    code_verifier: started.verifier,
    resource: MCP_URL,
  });
  if (!tokens) throw new RomanoError("Index Romano didn’t complete the sign-in. Try again.");
  const ticket = randomBytes(24).toString("base64url");
  finishing.set(ticket, { userId: started.userId, tokens, at: Date.now() });
  return ticket;
}

export async function finishSignIn(userId: string, ticket: string) {
  prune();
  const waiting = finishing.get(ticket);
  if (!waiting || waiting.userId !== userId) throw new RomanoError("That sign-in wasn’t started from this account. Try again from Settings.");
  finishing.delete(ticket);
  await db.execute({
    sql: `INSERT INTO romano_links (user_id, secret) VALUES (?, ?)
          ON CONFLICT(user_id) DO UPDATE SET secret = excluded.secret, connected_at = datetime('now')`,
    args: [userId, seal(waiting.tokens)],
  });
  sessions.delete(userId);
}

export async function disconnect(userId: string) {
  const r = await row(userId);
  if (r) {
    try {
      const tokens = unseal(String(r.secret));
      await fetch(`${BASE}/oauth/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: tokens.refresh || tokens.access, client_id: await clientId(redirectUri()) }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      console.error("Couldn't revoke the Index Romano sign-in:", err);
    }
  }
  await db.execute({ sql: "DELETE FROM romano_links WHERE user_id = ?", args: [userId] });
  sessions.delete(userId);
}

// ---- access tokens ----------------------------------------------------------

const renewing = new Map<string, Promise<string>>();
const SIGN_IN_AGAIN = "Index Romano signed Jarvys out. Connect it again in Settings.";

async function renew(userId: string): Promise<string> {
  // One renewal at a time: Index Romano may hand out a new refresh token each time.
  let running = renewing.get(userId);
  if (!running) {
    running = (async () => {
      const r = await row(userId);
      if (!r) throw new RomanoError(SIGN_IN_AGAIN);
      const old = unseal(String(r.secret));
      const tokens = old.refresh
        ? await tokenRequest({ grant_type: "refresh_token", refresh_token: old.refresh, client_id: await clientId(redirectUri()), resource: MCP_URL })
        : null;
      if (!tokens) {
        await db.execute({ sql: "DELETE FROM romano_links WHERE user_id = ?", args: [userId] });
        throw new RomanoError(SIGN_IN_AGAIN);
      }
      await db.execute({ sql: "UPDATE romano_links SET secret = ? WHERE user_id = ?", args: [seal(tokens), userId] });
      return tokens.access;
    })().finally(() => renewing.delete(userId));
    renewing.set(userId, running);
  }
  return running;
}

async function accessToken(userId: string): Promise<string> {
  const r = await row(userId);
  if (!r) throw new RomanoError("Index Romano isn’t connected. Connect it in Settings.");
  const tokens = unseal(String(r.secret));
  return tokens.expires - Date.now() > 60_000 ? tokens.access : renew(userId);
}

// ---- talking to it ----------------------------------------------------------

const sessions = new Map<string, { id: string; at: number }>();
let nextId = 1;

class Unauthorized extends Error {}
class NoSession extends Error {}

async function post(token: string, session: string, body: Record<string, unknown>): Promise<{ result?: unknown; session: string }> {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
      "MCP-Protocol-Version": PROTOCOL,
      ...(session ? { "Mcp-Session-Id": session } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  if (res.status === 401) throw new Unauthorized();
  if (res.status === 404 && session) throw new NoSession();
  if (!res.ok) throw new RomanoError(`Index Romano had a problem (${res.status}). Try again shortly.`);
  const given = res.headers.get("mcp-session-id") ?? session;
  if (!("id" in body)) return { session: given };
  const text = await res.text();
  // The answer comes as plain JSON, or as a stream of events.
  const messages = (res.headers.get("content-type") ?? "").includes("text/event-stream")
    ? text
        .split(/\r?\n\r?\n/)
        .map((event) => event.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n"))
        .filter(Boolean)
    : [text];
  for (const message of messages) {
    const data = JSON.parse(message) as { id?: unknown; result?: unknown; error?: { message?: string } };
    if (data.id !== body.id) continue;
    if (data.error) throw new RomanoError(`Index Romano: ${data.error.message ?? "something went wrong"}`);
    return { result: data.result, session: given };
  }
  throw new RomanoError("Index Romano sent back nothing Jarvys could read.");
}

async function open(userId: string, token: string): Promise<string> {
  const known = sessions.get(userId);
  if (known && Date.now() - known.at < 5 * 60_000) return known.id;
  const started = await post(token, "", {
    jsonrpc: "2.0",
    id: nextId++,
    method: "initialize",
    params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "Jarvys", version: "1.0" } },
  });
  await post(token, started.session, { jsonrpc: "2.0", method: "notifications/initialized" });
  sessions.set(userId, { id: started.session, at: Date.now() });
  return started.session;
}

// Runs one of Index Romano's tools and returns what it sent back.
export async function romano(userId: string, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  let token = await accessToken(userId);
  for (let attempt = 0; ; attempt++) {
    try {
      const session = await open(userId, token);
      const { result } = await post(token, session, { jsonrpc: "2.0", id: nextId++, method: "tools/call", params: { name, arguments: args } });
      const answer = result as { content?: { type: string; text?: string }[]; structuredContent?: unknown; isError?: boolean };
      const text = (answer.content ?? []).map((c) => c.text ?? "").join("\n");
      if (answer.isError) throw new RomanoError(`Index Romano: ${text.slice(0, 300) || "that didn’t work"}`);
      if (answer.structuredContent) return answer.structuredContent;
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    } catch (err) {
      if (attempt === 0 && err instanceof Unauthorized) {
        sessions.delete(userId);
        token = await renew(userId);
      } else if (attempt === 0 && err instanceof NoSession) {
        sessions.delete(userId);
      } else if (err instanceof Unauthorized) {
        throw new RomanoError(SIGN_IN_AGAIN);
      } else if (err instanceof RomanoError) {
        throw err;
      } else {
        console.error("Index Romano call failed:", err);
        throw new RomanoError("Couldn’t reach Index Romano. Try again shortly.");
      }
    }
  }
}

