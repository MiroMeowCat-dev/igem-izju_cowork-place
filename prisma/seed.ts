import { Prisma, PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import { initialState } from "../src/lib/initial-state";

const prisma = new PrismaClient();

async function main() {
  const state = initialState();
  for (const user of state.users) await prisma.user.upsert({ where: { id: user.id }, update: user, create: user });
  for (const { id, name, enabled, color } of state.groups) await prisma.groupSetting.upsert({ where: { id }, update: { name, enabled, color }, create: { id, name, enabled, color } });
  for (const stage of state.stages) await prisma.stage.upsert({ where: { id: stage.id }, update: stage, create: stage });
  for (const task of state.tasks) {
    const { assigneeIds, ...data } = task;
    await prisma.task.upsert({ where: { id: task.id }, update: { ...data, dueDate: task.dueDate ? new Date(task.dueDate) : null }, create: { ...data, dueDate: task.dueDate ? new Date(task.dueDate) : null } });
    for (const userId of assigneeIds) await prisma.taskAssignee.upsert({ where: { taskId_userId: { taskId: task.id, userId } }, update: {}, create: { taskId: task.id, userId } });
  }
  for (const log of state.logs) {
    const logData = { ...log, content: log.content as Prisma.InputJsonValue, createdAt: new Date(log.createdAt) };
    await prisma.labLog.upsert({ where: { id: log.id }, update: logData, create: logData });
  }
  const token = process.env.ADMIN_PAT;
  if (token) await prisma.apiToken.upsert({ where: { hash: createHash("sha256").update(token).digest("hex") }, update: {}, create: { id: "admin-cli", label: "Admin CLI", hash: createHash("sha256").update(token).digest("hex"), userId: "admin" } });
}

main().finally(() => prisma.$disconnect());
