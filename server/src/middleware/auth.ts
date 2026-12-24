import type { Request } from "express";
import { verifyToken } from "../auth.js";
import { db } from "../db.js";
import { asyncHandler } from "./asyncHandler.js";

export interface AuthedRequest extends Request {
  userId?: string;
}

// The client signs itself out when it sees this code.
const SESSION_ENDED = { error: "Your session ended. Please sign in again.", code: "session_expired" };

export const requireAuth = asyncHandler(async (req: AuthedRequest, res, next) => {
  const header = req.header("authorization") ?? "";
  const [scheme, token] = header.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Missing or invalid Authorization header" });
  }

  const payload = verifyToken(token);
  if (!payload) return res.status(401).json(SESSION_ENDED);

  const result = await db.execute({ sql: "SELECT token_version FROM users WHERE id = ?", args: [payload.userId] });
  const user = result.rows[0];
  if (!user || Number(user.token_version) !== (payload.version ?? 0)) {
    return res.status(401).json(SESSION_ENDED);
  }

  req.userId = payload.userId;
  next();
});
