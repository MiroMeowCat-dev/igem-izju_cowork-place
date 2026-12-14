import { NextRequest, NextResponse } from "next/server";
import { getState } from "@/lib/store";
import { identityFromRequest } from "@/lib/identity";
import { sanitizeState, sanitizeToken, sanitizeUser } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const state = await getState();
  const actorId = await identityFromRequest(request);
  const currentUser = state.users.find((user) => user.id === actorId);
  if (!currentUser || currentUser.active === false) {
    const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE !== "false";
    return NextResponse.json({ authenticated: false, demoMode, passwordRequired: state.authConfig?.passwordRequired === true, ...(demoMode ? { demoAccounts: state.users.filter((user) => user.active !== false).map((user) => ({ username: user.username, name: user.name, role: user.role, group: user.group })) } : {}) }, { status: 401 });
  }
  return NextResponse.json({ ...sanitizeState(state), authConfig: state.authConfig ?? { passwordRequired: false }, audits: currentUser.role === "admin" ? state.audits : [], personalPlans: (state.personalPlans ?? []).filter((item) => item.userId === actorId), currentUser: sanitizeUser(currentUser), myTokens: (state.apiTokens ?? []).filter((token) => token.userId === actorId).map(sanitizeToken) });
}
