import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { State, User, UserApiToken } from "./types";

export const SESSION_COOKIE = "igem_session";
export const SESSION_MAX_AGE = 14 * 86400;
export const sessionCookieOptions = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: SESSION_MAX_AGE, secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE === "true" };

export function hashPassword(plain: string): string {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${scryptSync(plain, salt, 64).toString("hex")}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const [algorithm, salt, digest] = stored.split(":");
  if (algorithm !== "scrypt" || !/^[a-f0-9]{32}$/.test(salt ?? "") || !/^[a-f0-9]{128}$/.test(digest ?? "")) return false;
  const expected = Buffer.from(digest, "hex");
  return timingSafeEqual(scryptSync(plain, salt, expected.length), expected);
}

function sign(payload: string): string {
  return createHmac("sha256", process.env.SESSION_SECRET ?? "igem-izju-dev-secret-change-me").update(payload).digest("base64url");
}

export function createSessionToken(userId: string): string {
  const payload = Buffer.from(JSON.stringify({ userId, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = Buffer.from(sign(parts[0]));
  const received = Buffer.from(parts[1]);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { userId?: unknown; exp?: unknown };
    return typeof payload.userId === "string" && typeof payload.exp === "number" && payload.exp > Date.now() / 1000 ? payload.userId : null;
  } catch { return null; }
}

export function sanitizeUser(user: User): Omit<User, "passwordHash"> {
  const { passwordHash: _passwordHash, ...safe } = user;
  return safe;
}

export function sanitizeToken(token: UserApiToken): Omit<UserApiToken, "hash"> {
  const { hash: _hash, ...safe } = token;
  return safe;
}

export function sanitizeState(state: State) {
  const { apiTokens: _apiTokens, aiConfig: _aiConfig, ...safe } = state;
  return { ...safe, users: state.users.map(sanitizeUser) };
}
