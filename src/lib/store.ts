import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { initialState } from "./initial-state";
import { ensureSampleFiles } from "./sample-files";
import { hashPassword } from "./auth";
import { createHash, timingSafeEqual } from "node:crypto";
import type { State } from "./types";

function upgradeCanvasNodes(nodes: State["canvasNodes"]): State["canvasNodes"] {
  return nodes.map((node) => {
    const linkedTaskIds = Array.isArray(node.data.linkedTaskIds)
      ? node.data.linkedTaskIds
      : node.data.linkedTaskId ? [node.data.linkedTaskId] : [];
    const { linkedTaskId: _legacyTaskId, ...data } = node.data;
    return { ...node, data: { ...data, linkedTaskIds, progressLog: Array.isArray(data.progressLog) ? data.progressLog : [] } };
  });
}

const filePath = path.join(process.cwd(), "data", "workspace.json");
const prisma = process.env.DATABASE_URL ? new PrismaClient() : null;
let pending: Promise<unknown> = Promise.resolve();

async function readJson(): Promise<State> {
  try {
    const state = JSON.parse(await readFile(filePath, "utf8")) as State;
    const missingAuthConfig = !state.authConfig || typeof state.authConfig.passwordRequired !== "boolean";
    if (missingAuthConfig) state.authConfig = { passwordRequired: false };
    const needsGroupUpgrade = !Array.isArray(state.groups) || !state.groups.some((g) => g.id === "software" && "division" in g);
    if (needsGroupUpgrade) {
      const initial = initialState();
      const mapGroup = (g: string | null | undefined): State["groups"][number]["id"] =>
        g === "wiki" ? "media" : (["wetlab", "modeling", "hardware", "software", "media", "business"].includes(g ?? "") ? (g as State["groups"][number]["id"]) : "wetlab");
      state.groups = initial.groups;
      state.driveFolders = state.driveFolders ?? initial.driveFolders;
      for (const u of initial.users) {
        if (!state.users.some((existing) => existing.id === u.id)) state.users.push(u);
      }
      state.users = state.users.map((u) => ({ ...u, group: u.group ? mapGroup(u.group) : null }));
      state.tasks = (state.tasks ?? initial.tasks).map((t) => ({ ...t, group: mapGroup(t.group) }));
      state.logs = (state.logs ?? initial.logs).map((l) => ({ ...l, group: mapGroup(l.group) }));
      state.canvasNodes = (state.canvasNodes ?? initial.canvasNodes).map((n) => ({ ...n, data: { ...n.data, group: mapGroup(n.data.group) } }));
      state.docs = (state.docs ?? initial.docs).map((d) => ({ ...d, group: mapGroup(d.group) }));
      state.files = (state.files ?? initial.files).map((f) => ({ ...f, group: mapGroup(f.group) }));
      state.calendarEvents = (state.calendarEvents ?? initial.calendarEvents).map((e) => ({ ...e, group: mapGroup(e.group) }));
      state.notifications = (state.notifications ?? []).map((n) => ({ ...n, targetGroup: n.targetGroup === "all" || n.targetGroup === "wet" || n.targetGroup === "dry" || n.targetGroup === "hp" ? n.targetGroup : mapGroup(n.targetGroup) }));
      if (state.notifications.length === 0) state.notifications = initial.notifications;
      state.personalPlans ??= initial.personalPlans ?? [];
      state.apiTokens ??= [];
      state.users = state.users.map((user) => ({ ...user, username: user.username || user.id, passwordHash: user.passwordHash || hashPassword("igem2027") }));
      await ensureSampleFiles();
      await saveJson(state);
      state.canvasNodes = upgradeCanvasNodes(state.canvasNodes);
      return state;
    }
    if (!Array.isArray(state.canvasNodes) || !Array.isArray(state.docs) || !Array.isArray(state.files) || !Array.isArray(state.calendarEvents) || !Array.isArray(state.notifications) || !Array.isArray(state.canvasEdges)) {
      const initial = initialState();
      for (const key of ["canvasNodes", "canvasEdges", "docs", "files", "calendarEvents", "notifications"] as const) state[key] ??= initial[key] as never;
      await ensureSampleFiles();
      await saveJson(state);
    }
    state.canvasNodes = upgradeCanvasNodes(state.canvasNodes);
    state.personalPlans ??= [];
    state.apiTokens ??= [];
    if (state.users.some((user) => !user.username || !user.passwordHash)) {
      state.users = state.users.map((user) => ({ ...user, username: user.username || user.id, passwordHash: user.passwordHash || hashPassword("igem2027") }));
      await saveJson(state);
    }
    if (state.notifications.length === 0) {
      state.notifications = initialState().notifications;
      await saveJson(state);
    }
    if (missingAuthConfig) await saveJson(state);
    return state;
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const state = initialState();
    await ensureSampleFiles();
    await saveJson(state);
    return state;
  }
}

async function saveJson(state: State) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(state, null, 2), "utf8");
  await rename(temporary, filePath);
}

async function readDatabase(): Promise<State> {
  if (!prisma) throw new Error("Database is not configured");
  const [users, groups, stages, tasks, logs, messages, audits, extras] = await Promise.all([
    prisma.user.findMany(), prisma.groupSetting.findMany(), prisma.stage.findMany({ orderBy: { order: "asc" } }),
    prisma.task.findMany({ include: { assignees: true } }), prisma.labLog.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.botMessage.findMany({ orderBy: { createdAt: "desc" } }), prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.workspaceExtras.findUnique({ where: { id: "main" } }),
  ]);
  if (!users.length) {
    const initial = initialState();
    await ensureSampleFiles();
    await saveDatabase(initial);
    return initial;
  }
  const initial = initialState();
  if (!extras) await ensureSampleFiles();
  const shared = extras?.data as (Partial<State> & { logFiles?: Record<string,string[]>; taskDetails?: Record<string, Pick<State["tasks"][number], "progressLog" | "linkedDocIds" | "linkedFileIds">> }) | undefined;
  const profiles = new Map((shared?.users ?? []).map((user) => [user.id, user]));
  return {
    canvasNodes: upgradeCanvasNodes(shared?.canvasNodes ?? initial.canvasNodes),
    canvasEdges: shared?.canvasEdges ?? initial.canvasEdges,
    docs: shared?.docs ?? initial.docs,
    files: shared?.files ?? initial.files,
    driveFolders: shared?.driveFolders ?? initial.driveFolders,
    calendarEvents: shared?.calendarEvents ?? initial.calendarEvents,
    notifications: shared?.notifications?.length ? shared.notifications : initial.notifications,
    personalPlans: shared?.personalPlans ?? [],
    apiTokens: shared?.apiTokens ?? [],
    authConfig: shared?.authConfig ?? { passwordRequired: false },
    agentBridge: shared?.agentBridge ?? { writePaused: false, docSnapshots: [] },
    aiConfig: shared?.aiConfig,
    users: users.map(({ id, name, initials, role, group, color }) => ({ id, name, initials, role: role as State["users"][number]["role"], group: group as State["users"][number]["group"], color, ...profiles.get(id), username: profiles.get(id)?.username || id, passwordHash: profiles.get(id)?.passwordHash || hashPassword("igem2027") })),
    groups: groups.map(({ id, name, enabled, color }) => {
      const meta = initial.groups.find((g) => g.id === id);
      return { id: id as State["groups"][number]["id"], name, division: meta?.division ?? "wet", divisionName: meta?.divisionName ?? "湿组", enabled, color };
    }),
    stages: stages.map(({ id, name, subtitle, order }) => ({ id, name, subtitle, order })),
    tasks: tasks.map(({ id, title, description, stageId, group, priority, status, dueDate, capacity, assignees }) => ({ id, title, description, stageId, group: group as State["tasks"][number]["group"], priority: priority as State["tasks"][number]["priority"], status: status as State["tasks"][number]["status"], dueDate: dueDate?.toISOString().slice(0, 10) ?? null, capacity, assigneeIds: assignees.map((item) => item.userId), ...((shared?.taskDetails as Record<string, Pick<State["tasks"][number], "progressLog" | "linkedDocIds" | "linkedFileIds">> | undefined)?.[id] ?? {}) })),
    logs: logs.map(({ id, title, content, plainText, status, stageId, group, authorId, createdAt }) => ({ id, title, content, plainText, linkedFileIds: shared?.logFiles?.[id] ?? [], status: status as State["logs"][number]["status"], stageId, group: group as State["logs"][number]["group"], authorId, createdAt: createdAt.toISOString() })),
    messages: messages.map(({ id, kind, title, body, status, action, source, createdAt }) => ({ id, kind, title, body, status: status as State["messages"][number]["status"], action: action as State["messages"][number]["action"], source, createdAt: createdAt.toISOString() })),
    audits: audits.map(({ id, actorId, action, detail, allowed, createdAt }) => ({ id, actorId, action, detail, allowed, createdAt: createdAt.toISOString() })),
    revision: extras?.revision ?? 1,
  };
}

async function saveDatabase(state: State) {
  if (!prisma) throw new Error("Database is not configured");
  await prisma.$transaction(async (transaction) => {
    const { canvasNodes, canvasEdges, docs, files, driveFolders, calendarEvents, notifications, personalPlans, apiTokens, authConfig, agentBridge, aiConfig, revision } = state;
    const logFiles = Object.fromEntries(state.logs.map(log=>[log.id,log.linkedFileIds??[]]));
    const taskDetails = Object.fromEntries(state.tasks.map(({ id, progressLog, linkedDocIds, linkedFileIds }) => [id, { progressLog: progressLog ?? [], linkedDocIds: linkedDocIds ?? [], linkedFileIds: linkedFileIds ?? [] }]));
    await transaction.workspaceExtras.upsert({ where: { id: "main" }, update: { data: { canvasNodes, canvasEdges, docs, files, driveFolders, calendarEvents, notifications, personalPlans: personalPlans ?? [], apiTokens: apiTokens ?? [], authConfig: authConfig ?? { passwordRequired: false }, agentBridge: agentBridge ?? { writePaused: false, docSnapshots: [] }, aiConfig: aiConfig ?? null, users: state.users, taskDetails, logFiles } as Prisma.InputJsonValue, revision }, create: { id: "main", data: { canvasNodes, canvasEdges, docs, files, driveFolders, calendarEvents, notifications, personalPlans: personalPlans ?? [], apiTokens: apiTokens ?? [], authConfig: authConfig ?? { passwordRequired: false }, agentBridge: agentBridge ?? { writePaused: false, docSnapshots: [] }, aiConfig: aiConfig ?? null, users: state.users, taskDetails, logFiles } as Prisma.InputJsonValue, revision } });
    for (const { id, name, initials, role, group, color } of state.users) await transaction.user.upsert({ where: { id }, update: { name, initials, role, group, color }, create: { id, name, initials, role, group, color } });
    for (const { id, name, enabled, color } of state.groups) await transaction.groupSetting.upsert({ where: { id }, update: { name, enabled, color }, create: { id, name, enabled, color } });
    for (const stage of state.stages) await transaction.stage.upsert({ where: { id: stage.id }, update: stage, create: stage });
    for (const task of state.tasks) {
      const { assigneeIds, progressLog, linkedDocIds, linkedFileIds, ...data } = task;
      const values = { ...data, dueDate: task.dueDate ? new Date(task.dueDate) : null };
      await transaction.task.upsert({ where: { id: task.id }, update: values, create: values });
      await transaction.taskAssignee.deleteMany({ where: { taskId: task.id } });
      if (assigneeIds.length) await transaction.taskAssignee.createMany({ data: assigneeIds.map((userId) => ({ taskId: task.id, userId })) });
    }
    for (const log of state.logs) {
      const { linkedFileIds: _fileIds, ...fields } = log;
      const data = { ...fields, content: log.content as Prisma.InputJsonValue, createdAt: new Date(log.createdAt) };
      await transaction.labLog.upsert({ where: { id: log.id }, update: data, create: data });
    }
    for (const message of state.messages) {
      const data = { ...message, action: (message.action ?? Prisma.JsonNull) as Prisma.InputJsonValue, createdAt: new Date(message.createdAt) };
      await transaction.botMessage.upsert({ where: { id: message.id }, update: data, create: data });
    }
    for (const audit of state.audits) {
      const data = { ...audit, detail: audit.detail as Prisma.InputJsonValue, createdAt: new Date(audit.createdAt) };
      await transaction.auditLog.upsert({ where: { id: audit.id }, update: data, create: data });
    }
  });
}

export async function getState() { return prisma ? readDatabase() : readJson(); }

export async function mutateState<T>(operation: (state: State) => Promise<T> | T): Promise<T> {
  const run = pending.then(async () => {
    const state = await getState();
    const result = await operation(state);
    state.revision += 1;
    if (prisma) await saveDatabase(state); else await saveJson(state);
    return result;
  });
  pending = run.catch(() => undefined);
  return run;
}

export async function findPatOwner(token: string): Promise<string | null> {
  const hash = createHash("sha256").update(token).digest("hex");
  const configured = process.env.ADMIN_PAT;
  if (configured) {
    const adminHash = Buffer.from(createHash("sha256").update(configured).digest("hex"), "hex");
    if (timingSafeEqual(adminHash, Buffer.from(hash, "hex"))) return "admin";
  }
  const state = await getState();
  const match = state.apiTokens?.find((item) => item.hash === hash);
  if (!match) return null;
  await mutateState((draft) => { const item = draft.apiTokens?.find((entry) => entry.id === match.id); if (item) item.lastUsedAt = new Date().toISOString(); });
  return match.userId;
}

