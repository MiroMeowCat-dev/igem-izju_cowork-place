import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { hashPassword, sanitizeToken, sanitizeUser, verifyPassword } from "@/lib/auth";
import { actorFromRequest, ApiError, apiFailure, requiredString } from "@/lib/workspace-api";
import { mutateState } from "@/lib/store";
import type { User } from "@/lib/types";

function initials(name: string) { return name.trim().slice(0, 2).toUpperCase(); }

export async function PATCH(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as Record<string, unknown>;
    const result = await mutateState((state) => {
      const user = state.users.find((item) => item.id === actor.id)!;
      if ("currentPassword" in body || "newPassword" in body) {
        if (typeof body.currentPassword !== "string" || !user.passwordHash || !verifyPassword(body.currentPassword, user.passwordHash)) throw new ApiError("当前密码错误", 403);
        if (typeof body.newPassword !== "string" || body.newPassword.length < 6) throw new ApiError("新密码至少 6 位");
        user.passwordHash = hashPassword(body.newPassword);
      } else if ("createTokenLabel" in body) {
        const label = requiredString(body.createTokenLabel, "令牌名称").slice(0, 80);
        const plainToken = `igem_pat_${randomBytes(32).toString("base64url")}`;
        const token = { id: randomUUID(), userId: user.id, label, hash: createHash("sha256").update(plainToken).digest("hex"), preview: `${plainToken.slice(0, 18)}…`, createdAt: new Date().toISOString() };
        state.apiTokens ??= [];
        state.apiTokens.push(token);
        return { user: sanitizeUser(user), token: plainToken, myTokens: state.apiTokens.filter((item) => item.userId === user.id).map(sanitizeToken) };
      } else if ("revokeTokenId" in body) {
        const id = requiredString(body.revokeTokenId, "令牌 ID");
        if (!state.apiTokens?.some((item) => item.id === id && item.userId === user.id)) throw new ApiError("未找到令牌", 404);
        state.apiTokens = state.apiTokens.filter((item) => !(item.id === id && item.userId === user.id));
      } else {
        const fields: (keyof Pick<User, "name" | "studentId" | "contact" | "bio" | "color">)[] = ["name", "studentId", "contact", "bio", "color"];
        for (const field of fields) if (field in body) {
          if (typeof body[field] !== "string") throw new ApiError(`${field} 格式错误`);
          const value = body[field].trim();
          if (field === "name" && !value) throw new ApiError("姓名不能为空");
          if (field === "color" && !/^#[0-9a-fA-F]{6}$/.test(value)) throw new ApiError("颜色格式错误");
          user[field] = value.slice(0, field === "bio" ? 1000 : 120);
        }
        if ("skills" in body) {
          if (!Array.isArray(body.skills) || body.skills.some((item) => typeof item !== "string")) throw new ApiError("技能格式错误");
          user.skills = body.skills.map((item: string) => item.trim()).filter(Boolean).slice(0, 20);
        }
        user.initials = initials(user.name);
      }
      return { user: sanitizeUser(user), myTokens: (state.apiTokens ?? []).filter((item) => item.userId === user.id).map(sanitizeToken) };
    });
    return NextResponse.json(result);
  } catch (error) { return apiFailure(error); }
}
