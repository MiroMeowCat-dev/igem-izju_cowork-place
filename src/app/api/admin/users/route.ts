import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { hashPassword, sanitizeUser } from "@/lib/auth";
import { actorFromRequest, ApiError, apiFailure, groupId, requiredString } from "@/lib/workspace-api";
import { mutateState } from "@/lib/store";

async function requireAdmin(request: NextRequest) {
  const actor = await actorFromRequest(request);
  if (actor.role !== "admin") throw new ApiError("仅管理员可管理成员", 403);
  return actor;
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request);
    const body = await request.json() as Record<string, unknown>;
    const name = requiredString(body.name, "姓名");
    const username = requiredString(body.username, "账号").toLowerCase();
    const group = groupId(body.group);
    const password = requiredString(body.password, "密码");
    if (!/^[a-z0-9._-]{2,40}$/.test(username)) throw new ApiError("账号需为 2–40 位字母、数字、点、下划线或横线");
    if (password.length < 6) throw new ApiError("密码至少 6 位");
    if (body.studentId !== undefined && typeof body.studentId !== "string") throw new ApiError("学号格式错误");
    const user = await mutateState((state) => {
      if (state.users.some((item) => item.username.toLowerCase() === username)) throw new ApiError("账号已存在", 409);
      const created = { id: randomUUID(), username, name, initials: name.slice(0, 2).toUpperCase(), role: "member" as const, group, color: state.groups.find((item) => item.id === group)?.color ?? "#0D9488", passwordHash: hashPassword(password), studentId: typeof body.studentId === "string" ? body.studentId.trim() : undefined, active: true };
      state.users.push(created);
      return sanitizeUser(created);
    });
    return NextResponse.json({ user });
  } catch (error) { return apiFailure(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    const body = await request.json() as Record<string, unknown>;
    if ("passwordRequired" in body) {
      if (typeof body.passwordRequired !== "boolean") throw new ApiError("密码保护设置无效");
      const authConfig = await mutateState((state) => {
        state.authConfig = { passwordRequired: body.passwordRequired as boolean };
        return state.authConfig;
      });
      return NextResponse.json({ authConfig });
    }
    const id = requiredString(body.id, "成员 ID");
    const user = await mutateState((state) => {
      const target = state.users.find((item) => item.id === id);
      if (!target) throw new ApiError("成员不存在", 404);
      if ("group" in body) target.group = body.group === null ? null : groupId(body.group);
      if ("active" in body) {
        if (typeof body.active !== "boolean") throw new ApiError("状态格式错误");
        if (target.id === actor.id && !body.active) throw new ApiError("不能停用自己的账号");
        target.active = body.active;
      }
      if ("resetPassword" in body) {
        const password = requiredString(body.resetPassword, "新密码");
        if (password.length < 6) throw new ApiError("密码至少 6 位");
        target.passwordHash = hashPassword(password);
      }
      return sanitizeUser(target);
    });
    return NextResponse.json({ user });
  } catch (error) { return apiFailure(error); }
}
