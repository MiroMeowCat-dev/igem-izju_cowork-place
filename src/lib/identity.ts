import type { NextRequest } from "next/server";
import { findPatOwner } from "./store";
import { SESSION_COOKIE, verifySessionToken } from "./auth";

export async function identityFromRequest(request: NextRequest): Promise<string | null> {
  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ")) return findPatOwner(authorization.slice(7));
  return verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
}
