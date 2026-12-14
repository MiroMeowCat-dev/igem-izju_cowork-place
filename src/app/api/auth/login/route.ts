import { NextRequest, NextResponse } from "next/server";
import { createSessionToken, sanitizeUser, SESSION_COOKIE, sessionCookieOptions, verifyPassword } from "@/lib/auth";
import { getState, mutateState } from "@/lib/store";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { account?: unknown; password?: unknown };
    const state = await getState();
    const passwordRequired = state.authConfig?.passwordRequired === true;
    if (typeof body.account !== "string" || (passwordRequired && typeof body.password !== "string")) return NextResponse.json({ error: passwordRequired ? "请输入账号和密码" : "请输入姓名或账号" }, { status: 400 });
    const account = body.account.trim().toLowerCase();
    const candidates = state.users.filter((item) => item.active !== false && (item.username.toLowerCase() === account || item.name.toLowerCase() === account));
    const user = candidates.find((item) => item.username.toLowerCase() === account) ?? (candidates.length === 1 ? candidates[0] : undefined);
    if (!user || (passwordRequired && (!user.passwordHash || !verifyPassword(body.password as string, user.passwordHash)))) return NextResponse.json({ error: passwordRequired ? "账号或密码错误" : "找不到唯一的在用成员，请改用账号登录" }, { status: 401 });
    await mutateState((state) => { const found = state.users.find((item) => item.id === user.id); if (found) found.lastLoginAt = new Date().toISOString(); });
    const response = NextResponse.json({ user: sanitizeUser(user) });
    response.cookies.set(SESSION_COOKIE, createSessionToken(user.id), sessionCookieOptions);
    return response;
  } catch { return NextResponse.json({ error: "登录失败" }, { status: 400 }); }
}
