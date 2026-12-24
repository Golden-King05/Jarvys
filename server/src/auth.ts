import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

// Both are readable in this public repo, so a server signing with either
// would accept tokens anyone made up.
const PUBLIC_SECRETS = new Set(["dev-secret-change-me", "change-this-to-a-long-random-string"]);

function loadSecret(): string {
  const configured = process.env.JWT_SECRET;
  if (configured && !PUBLIC_SECRETS.has(configured)) return configured;
  console.warn("JWT_SECRET is not set: using a random one, so every restart signs everyone out.");
  return randomBytes(32).toString("hex");
}

const JWT_SECRET = loadSecret();
const TOKEN_TTL = "30d";

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export interface TokenPayload {
  userId: string;
  // users.token_version at signing time; absent on tokens issued before it existed.
  version?: number;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}
