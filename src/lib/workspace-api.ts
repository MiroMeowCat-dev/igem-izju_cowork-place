import { NextRequest, NextResponse } from "next/server";
import { identityFromRequest } from "./identity";
import { getState } from "./store";
import type { GroupId, User } from "./types";

export class ApiError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function actorFromRequest(request: NextRequest): Promise<User> {
  const actorId = await identityFromRequest(request);
  const actor = (await getState()).users.find((user) => user.id === actorId);
  if (!actor || actor.active === false) throw new ApiError("请先登录", 401);
  return actor;
}

export function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new ApiError(`${field} 不能为空`);
  return value.trim();
}

export function groupId(value: unknown): GroupId {
  if (value !== "wetlab" && value !== "modeling" && value !== "hardware" && value !== "software" && value !== "media" && value !== "business") throw new ApiError("无效分组");
  return value;
}

export function isDivisionId(value: unknown): value is "wet" | "dry" | "hp" {
  return value === "wet" || value === "dry" || value === "hp";
}

export function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) throw new ApiError(`${field} 必须是字符串数组`);
  return value;
}

export function apiFailure(error: unknown) {
  return NextResponse.json({ error: error instanceof Error ? error.message : "请求失败" }, { status: error instanceof ApiError ? error.status : 500 });
}
