import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { createAttemptLimiter } from "../attemptLimiter.js";
import { db, type UserRow } from "../db.js";
import { hashPassword, signToken, verifyPassword } from "../auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";

export const authRouter = Router();

// The per-account cap is higher so that one stranger guessing can't easily
// lock the owner out, while guesses spread over many addresses still stop.
const perClient = createAttemptLimiter(10, 15 * 60 * 1000);
const perAccount = createAttemptLimiter(50, 60 * 60 * 1000);
const passwordChanges = createAttemptLimiter(10, 15 * 60 * 1000);
const TOO_MANY = { error: "Too many attempts. Please wait a while and try again." };

// Open only until the first account exists, unless ALLOW_SIGNUPS=true.
async function signupsOpen(): Promise<boolean> {
  if (process.env.ALLOW_SIGNUPS === "true") return true;
  const result = await db.execute("SELECT 1 FROM users LIMIT 1");
  return result.rows.length === 0;
}

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

authRouter.post(
  "/register",
  asyncHandler(async (req, res) => {
    if (!(await signupsOpen())) {
      return res.status(403).json({ error: "Sign-ups are closed on this server." });
    }
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    }
    const { email, password } = parsed.data;

    const existing = await db.execute({
      sql: "SELECT id FROM users WHERE email = ?",
      args: [email],
    });
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: "An account with that email already exists" });
    }

    const id = randomUUID();
    await db.execute({
      sql: "INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)",
      args: [id, email, hashPassword(password)],
    });
    await db.execute({
      sql: "INSERT INTO assistant_settings (user_id) VALUES (?)",
      args: [id],
    });

    const token = signToken({ userId: id });
    res.status(201).json({ token, user: { id, email } });
  })
);

authRouter.post(
  "/login",
  asyncHandler(async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid email or password" });
    }
    const { email, password } = parsed.data;

    const accountKey = email.toLowerCase();
    // Render is behind Cloudflare, which sets this header to the caller's address and
    // replaces anything the caller sends. req.ip there varies between the proxies in between.
    const clientKey = `${req.header("cf-connecting-ip") ?? req.ip}|${accountKey}`;
    if (!perClient.take(clientKey) || !perAccount.take(accountKey)) {
      return res.status(429).json(TOO_MANY);
    }

    const result = await db.execute({
      sql: "SELECT * FROM users WHERE email = ?",
      args: [email],
    });
    const user = result.rows[0] as unknown as UserRow | undefined;
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    perClient.clear(clientKey);
    perAccount.clear(accountKey);
    const token = signToken({ userId: user.id, version: user.token_version });
    res.json({ token, user: { id: user.id, email: user.email } });
  })
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

// Self-service change while already signed in — e.g. set a new, memorable
// password on the device you're logged into so you can use it to log into
// another device where you forgot it. There's no email/reset-link flow
// (that needs an email-sending service, not wired up yet), so this is the
// only recovery path when you're logged out everywhere.
authRouter.put(
  "/password",
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    }
    const { currentPassword, newPassword } = parsed.data;
    if (!passwordChanges.take(req.userId!)) {
      return res.status(429).json(TOO_MANY);
    }

    const result = await db.execute({
      sql: "SELECT * FROM users WHERE id = ?",
      args: [req.userId!],
    });
    const user = result.rows[0] as unknown as UserRow | undefined;
    if (!user || !verifyPassword(currentPassword, user.password_hash)) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }

    const updated = await db.execute({
      sql: "UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ? RETURNING token_version",
      args: [hashPassword(newPassword), req.userId!],
    });
    passwordChanges.clear(req.userId!);
    // Every older token is now dead, so this device needs a fresh one.
    const token = signToken({ userId: req.userId!, version: Number(updated.rows[0].token_version) });
    res.json({ ok: true, token });
  })
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res) => {
    const result = await db.execute({
      sql: "SELECT id, email, created_at FROM users WHERE id = ?",
      args: [req.userId!],
    });
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    res.json({ user });
  })
);
