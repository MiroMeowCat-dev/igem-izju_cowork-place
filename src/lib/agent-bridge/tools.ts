import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { publishChange } from "@/lib/events";
import { markdownToTiptap, tiptapToMarkdown } from "@/lib/markdown";
import { computeTeamProgress } from "@/lib/progress";
import { getState, mutateState } from "@/lib/store";
import type { CanvasNode, DivisionId, GroupId, State, Task, TeamNotification } from "@/lib/types";
import {
  AgentSecurityError,
  assertPayloadSize,
  assertWriteAllowed,
  checkRateLimit,
  MAX_FILE_BYTES,
  MAX_TEXT_BYTES,
  recordAgentActivity,
  saveDocSnapshot,
  type AgentAuthContext,
} from "./security";

export type McpToolDefinition = {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: {
    type: "object";
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
  execute: (args: Record<string, unknown>, auth: AgentAuthContext) => Promise<unknown>;
};

const VALID_GROUPS: GroupId[] = ["wetlab", "modeling", "hardware", "software", "media", "business"];
const GROUP_ALIASES: Record<string, GroupId> = {
  wet: "wetlab",
  wetlab: "wetlab",
  "湿组": "wetlab",
  "湿实验": "wetlab",
  "实验": "wetlab",
  modeling: "modeling",
  model: "modeling",
  "建模": "modeling",
  "建模组": "modeling",
  hardware: "hardware",
  hw: "hardware",
  "硬件": "hardware",
  "硬件组": "hardware",
  software: "software",
  sw: "software",
  web: "software",
  "软件": "software",
  "软件组": "software",
  "干组": "software",
  media: "media",
  wiki: "media",
  "多媒体": "media",
  "美工": "media",
  business: "business",
  hp: "business",
  "商业": "business",
  "联络": "business",
  "hp组": "business",
};

function normalizeGroup(input: unknown, fallback: GroupId | null): GroupId {
  if (typeof input === "string" && input.trim()) {
    const key = input.trim().toLowerCase();
    if (key in GROUP_ALIASES) return GROUP_ALIASES[key];
    if (VALID_GROUPS.includes(key as GroupId)) return key as GroupId;
    throw new AgentSecurityError(
      `无效分组 "${input}"。可选分组 ID：wetlab（湿组）、modeling（干组-建模）、hardware（干组-硬件）、software（干组-软件）、media（HP-多媒体）、business（HP-联络/商业）`,
      400,
      "INVALID_GROUP",
    );
  }
  return fallback ?? "wetlab";
}

function normalizeTargetGroup(input: unknown, fallback: GroupId | null): GroupId | DivisionId | "all" {
  if (typeof input === "string" && input.trim()) {
    const key = input.trim().toLowerCase();
    if (key === "all" || key === "全员" || key === "全部") return "all";
    if (key === "wet" || key === "湿组") return "wet";
    if (key === "dry" || key === "干组") return "dry";
    if (key === "hp" || key === "hp组") return "hp";
    return normalizeGroup(input, fallback);
  }
  return fallback ?? "all";
}

function requiredText(value: unknown, field: string, maxLen = 200): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new AgentSecurityError(`缺少必填参数 ${field}`, 400, "MISSING_PARAM");
  }
  return value.trim().slice(0, maxLen);
}

function optionalText(value: unknown, maxLen = 2000): string {
  return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}

function safeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 120);
  return cleaned || `agent-upload-${Date.now()}.txt`;
}

function nextCanvasPosition(nodes: CanvasNode[], parentNode?: CanvasNode): { x: number; y: number } {
  if (parentNode) {
    return { x: Math.round(parentNode.position.x + 340), y: Math.round(parentNode.position.y + 40) };
  }
  if (!nodes.length) return { x: 120, y: 180 };
  const maxX = Math.max(...nodes.map((n) => n.position.x));
  return { x: Math.round(maxX + 340), y: 180 };
}

function syncMilestonePendingReview(state: State, taskId: string, actorName: string): string[] {
  const promoted: string[] = [];
  for (const node of state.canvasNodes) {
    const linkedIds = node.data.linkedTaskIds ?? [];
    if (!linkedIds.includes(taskId) || !linkedIds.length) continue;
    const linkedTasks = state.tasks.filter((t) => linkedIds.includes(t.id));
    if (linkedTasks.length > 0 && linkedTasks.every((t) => t.status === "done") && node.data.status !== "done" && node.data.status !== "pending_review") {
      node.data.status = "pending_review";
      promoted.push(node.id);
      state.notifications.unshift({
        id: `ntf_${randomUUID().slice(0, 8)}`,
        title: `节点待审核：${node.data.title}`,
        body: `${actorName}（via Agent）完成了最后一个子任务，该大节点已自动进入待审核状态，请管理员确认。`,
        targetGroup: "all",
        senderId: "admin",
        category: "system",
        linkedType: "canvas",
        linkedId: node.id,
        readBy: [],
        createdAt: new Date().toISOString(),
      });
    }
  }
  return promoted;
}

export const AGENT_TOOLS: McpToolDefinition[] = [
  // 1. 总览与上下文
  {
    name: "get_my_brief",
    description: "【推荐首调】一次性获取当前登录成员的身份、全部合法分组字典、全队进度、画布大节点目录、我的认领任务、我的个人计划、未读通知与近期文档 ID，实现零探索协作。",
    readOnly: true,
    inputSchema: { type: "object", properties: {} },
    execute: async (_args, auth) => {
      const state = await getState();
      const progress = computeTeamProgress(state);
      const myTasks = state.tasks
        .filter((t) => t.assigneeIds.includes(auth.user.id))
        .map((t) => ({ id: t.id, title: t.title, group: t.group, priority: t.priority, status: t.status, dueDate: t.dueDate }));
      const myPlans = (state.personalPlans ?? [])
        .filter((p) => p.userId === auth.user.id)
        .map((p) => ({ id: p.id, title: p.title, horizon: p.horizon, done: p.done, note: p.note ?? "" }));
      const unreadNotifications = state.notifications
        .filter((n) => !n.readBy.includes(auth.user.id))
        .slice(0, 15)
        .map((n) => ({ id: n.id, title: n.title, category: n.category ?? "announcement", targetGroup: n.targetGroup, body: n.body, createdAt: n.createdAt }));
      return {
        currentUser: {
          id: auth.user.id,
          name: auth.user.name,
          role: auth.user.role,
          group: auth.user.group,
          tokenScope: auth.scope,
        },
        agentWritesPaused: state.agentBridge?.writePaused === true,
        groups: state.groups.map((g) => ({ id: g.id, name: g.name, division: g.division, divisionName: g.divisionName, enabled: g.enabled })),
        stages: state.stages.map((s) => ({ id: s.id, name: s.name })),
        teamProgress: {
          overallPercent: progress.overall.percent,
          completedMilestones: progress.overall.completedMilestones,
          totalMilestones: progress.overall.totalMilestones,
          completedTasks: progress.overall.completedTasks,
          totalTasks: progress.overall.totalTasks,
          pendingReview: progress.overall.pendingReview,
        },
        canvasNodes: state.canvasNodes.map((n) => ({
          id: n.id,
          title: n.data.title,
          group: n.data.group,
          status: n.data.status,
          linkedTaskCount: (n.data.linkedTaskIds ?? []).length,
        })),
        myTasks,
        myPlans,
        unreadNotifications,
        recentDocs: state.docs.slice(0, 15).map((d) => ({ id: d.id, title: d.title, folder: d.folder, group: d.group, updatedAt: d.updatedAt })),
      };
    },
  },
  {
    name: "search_workspace",
    description: "跨全站搜索画布节点、任务、共享文档、云盘文件与实验日志。",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词" },
      },
      required: ["query"],
    },
    execute: async (args) => {
      const q = requiredText(args.query, "query", 100).toLowerCase();
      const state = await getState();
      return {
        query: q,
        canvasNodes: state.canvasNodes
          .filter((n) => n.data.title.toLowerCase().includes(q) || (n.data.notes ?? "").toLowerCase().includes(q))
          .slice(0, 10)
          .map((n) => ({ id: n.id, title: n.data.title, group: n.data.group, status: n.data.status })),
        tasks: state.tasks
          .filter((t) => t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q))
          .slice(0, 15)
          .map((t) => ({ id: t.id, title: t.title, group: t.group, status: t.status, priority: t.priority, dueDate: t.dueDate })),
        docs: state.docs
          .filter((d) => d.title.toLowerCase().includes(q) || d.plainText.toLowerCase().includes(q))
          .slice(0, 10)
          .map((d) => ({ id: d.id, title: d.title, folder: d.folder, group: d.group })),
        files: state.files
          .filter((f) => f.name.toLowerCase().includes(q) || f.folder.toLowerCase().includes(q))
          .slice(0, 10)
          .map((f) => ({ id: f.id, name: f.name, group: f.group, folder: f.folder })),
        logs: state.logs
          .filter((l) => l.title.toLowerCase().includes(q) || l.plainText.toLowerCase().includes(q))
          .slice(0, 10)
          .map((l) => ({ id: l.id, title: l.title, status: l.status, group: l.group, createdAt: l.createdAt })),
      };
    },
  },

  // 2. 思维画布
  {
    name: "list_canvas_nodes",
    description: "查看思维画布中的里程碑大节点、关联子任务及最近进度说明。",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        group: { type: "string", description: "可选，按分组筛选（如 wetlab / software / modeling / hardware / media / business）" },
      },
    },
    execute: async (args, auth) => {
      const state = await getState();
      const filterGroup = args.group ? normalizeGroup(args.group, auth.user.group) : null;
      return state.canvasNodes
        .filter((n) => !filterGroup || n.data.group === filterGroup)
        .map((n) => ({
          id: n.id,
          title: n.data.title,
          group: n.data.group,
          status: n.data.status,
          weight: n.data.weight ?? 3,
          linkedTasks: (n.data.linkedTaskIds ?? []).map((id) => {
            const t = state.tasks.find((item) => item.id === id);
            return t ? { id: t.id, title: t.title, status: t.status, priority: t.priority } : { id };
          }),
          recentProgress: (n.data.progressLog ?? []).slice(0, 5),
        }));
    },
  },
  {
    name: "create_canvas_milestone",
    description: "在思维画布中新增一个里程碑大节点，系统自动排版位置并可自动从父节点连线。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "节点标题" },
        group: { type: "string", description: "所属分组（不填默认当前成员所属分组）" },
        parentNodeId: { type: "string", description: "可选，前置父节点 ID，填写后自动连线" },
        edgeLabel: { type: "string", description: "可选，连线说明" },
        weight: { type: "number", description: "可选，里程碑权重 1~5，默认 3" },
        initialProgress: { type: "string", description: "可选，初始进度说明" },
      },
      required: ["title"],
    },
    execute: async (args, auth) => {
      const title = requiredText(args.title, "title", 120);
      const group = normalizeGroup(args.group, auth.user.group);
      const initialProgress = optionalText(args.initialProgress, 1000);
      const weight = Math.max(1, Math.min(5, Math.round(Number(args.weight) || 3)));
      const result = await mutateState((state) => {
        assertWriteAllowed(state, auth, { targetGroup: group });
        const parentNode = typeof args.parentNodeId === "string"
          ? state.canvasNodes.find((n) => n.id === args.parentNodeId)
          : undefined;
        const id = `node_${randomUUID().slice(0, 8)}`;
        const now = new Date().toISOString();
        const node: CanvasNode = {
          id,
          position: nextCanvasPosition(state.canvasNodes, parentNode),
          data: {
            title,
            group,
            status: "todo",
            weight,
            linkedDocIds: [],
            linkedFileIds: [],
            linkedTaskIds: [],
            progressLog: initialProgress
              ? [{ id: `prog_${randomUUID().slice(0, 8)}`, authorId: auth.user.id, status: "progress", text: initialProgress, createdAt: now }]
              : [],
          },
        };
        state.canvasNodes.push(node);
        if (parentNode) {
          state.canvasEdges.push({
            id: `edge_${randomUUID().slice(0, 8)}`,
            source: parentNode.id,
            target: id,
            label: optionalText(args.edgeLabel, 40) || undefined,
          });
        }
        recordAgentActivity(state, auth, "create_canvas_milestone", { nodeId: id, title, group }, true);
        return { id, title, group, weight, connectedFrom: parentNode?.id ?? null };
      });
      publishChange();
      return result;
    },
  },
  {
    name: "append_node_progress",
    description: "向指定画布大节点追加一条带时间戳和作者的「进度说明」（非破坏性追加，保留全部历史记录）。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        nodeId: { type: "string", description: "画布节点 ID（可先通过 get_my_brief 获取）" },
        text: { type: "string", description: "本次进度说明内容" },
        status: { type: "string", enum: ["progress", "issue", "completed"], description: "进度类型：progress（进展）/ issue（问题）/ completed（阶段完成）" },
      },
      required: ["nodeId", "text"],
    },
    execute: async (args, auth) => {
      const nodeId = requiredText(args.nodeId, "nodeId", 80);
      const text = requiredText(args.text, "text", 2000);
      assertPayloadSize(text, MAX_TEXT_BYTES, "进度说明");
      const entryStatus = args.status === "issue" || args.status === "completed" ? args.status : "progress";
      const result = await mutateState((state) => {
        const node = state.canvasNodes.find((n) => n.id === nodeId);
        if (!node) throw new AgentSecurityError(`未找到画布节点 ${nodeId}，请先调用 list_canvas_nodes 确认 ID`, 404, "NOT_FOUND");
        assertWriteAllowed(state, auth, { targetGroup: node.data.group });
        node.data.progressLog ??= [];
        const entry = {
          id: `prog_${randomUUID().slice(0, 8)}`,
          authorId: auth.user.id,
          status: entryStatus as "progress" | "issue" | "completed",
          text,
          createdAt: new Date().toISOString(),
        };
        node.data.progressLog.unshift(entry);
        if (node.data.status === "todo") node.data.status = "active";
        recordAgentActivity(state, auth, "append_node_progress", { nodeId, nodeTitle: node.data.title, entryStatus }, true);
        return { nodeId, nodeTitle: node.data.title, entry };
      });
      publishChange();
      return result;
    },
  },
  {
    name: "request_node_status_update",
    description: "更新画布节点状态。安全规则：普通成员请求标为 done 时会自动转为 pending_review（待管理员审核）并通知管理员；管理员可直接审核通过为 done。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        nodeId: { type: "string", description: "画布节点 ID" },
        status: { type: "string", enum: ["todo", "active", "pending_review", "done", "blocked"], description: "目标状态" },
        note: { type: "string", description: "可选，状态变更说明" },
      },
      required: ["nodeId", "status"],
    },
    execute: async (args, auth) => {
      const nodeId = requiredText(args.nodeId, "nodeId", 80);
      const requested = requiredText(args.status, "status", 30);
      if (!["todo", "active", "pending_review", "done", "blocked"].includes(requested)) {
        throw new AgentSecurityError("status 必须为 todo / active / pending_review / done / blocked", 400, "INVALID_STATUS");
      }
      const note = optionalText(args.note, 500);
      const result = await mutateState((state) => {
        const node = state.canvasNodes.find((n) => n.id === nodeId);
        if (!node) throw new AgentSecurityError(`未找到画布节点 ${nodeId}`, 404, "NOT_FOUND");
        assertWriteAllowed(state, auth, { targetGroup: node.data.group });
        let effectiveStatus = requested as CanvasNode["data"]["status"];
        let routedToReview = false;
        if (effectiveStatus === "done" && auth.user.role !== "admin") {
          effectiveStatus = "pending_review";
          routedToReview = true;
          state.notifications.unshift({
            id: `ntf_${randomUUID().slice(0, 8)}`,
            title: `节点完工待审：${node.data.title}`,
            body: `${auth.user.name}（via Agent）申请将节点标记为完成${note ? `：${note}` : ""}，请管理员审核确认。`,
            targetGroup: "all",
            senderId: auth.user.id,
            category: "system",
            linkedType: "canvas",
            linkedId: node.id,
            readBy: [auth.user.id],
            createdAt: new Date().toISOString(),
          });
        }
        node.data.status = effectiveStatus;
        if (note) {
          node.data.progressLog ??= [];
          node.data.progressLog.unshift({
            id: `prog_${randomUUID().slice(0, 8)}`,
            authorId: auth.user.id,
            status: effectiveStatus === "blocked" ? "issue" : effectiveStatus === "done" ? "completed" : "progress",
            text: `[状态变更 → ${effectiveStatus}] ${note}`,
            createdAt: new Date().toISOString(),
          });
        }
        recordAgentActivity(state, auth, "request_node_status_update", { nodeId, requested, effectiveStatus, routedToReview }, true);
        return {
          nodeId,
          title: node.data.title,
          status: effectiveStatus,
          routedToReview,
          message: routedToReview ? "普通成员无法直接完结大节点，已自动转为 pending_review 并通知管理员审核" : "节点状态已更新",
        };
      });
      publishChange();
      return result;
    },
  },

  // 3. 多维任务表
  {
    name: "list_tasks",
    description: "按分组、状态或重要性筛选多维任务表中的任务。",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        group: { type: "string", description: "可选，分组筛选" },
        status: { type: "string", enum: ["open", "done"], description: "可选，任务状态" },
        onlyMine: { type: "boolean", description: "可选，仅看我认领的任务" },
      },
    },
    execute: async (args, auth) => {
      const state = await getState();
      const filterGroup = args.group ? normalizeGroup(args.group, auth.user.group) : null;
      return state.tasks
        .filter((t) => (!filterGroup || t.group === filterGroup))
        .filter((t) => (!args.status || t.status === args.status))
        .filter((t) => (!args.onlyMine || t.assigneeIds.includes(auth.user.id)))
        .map((t) => ({
          id: t.id,
          title: t.title,
          group: t.group,
          priority: t.priority,
          status: t.status,
          dueDate: t.dueDate,
          capacity: `${t.assigneeIds.length}/${t.capacity}`,
          assignees: t.assigneeIds.map((id) => state.users.find((u) => u.id === id)?.name ?? id),
        }));
    },
  },
  {
    name: "create_task",
    description: "在多维任务表中新建任务，可选关联到指定画布大节点并设置权重、DDL 与认领人数上限。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "任务标题" },
        description: { type: "string", description: "可选，任务详细说明" },
        group: { type: "string", description: "所属分组（不填默认当前成员分组）" },
        priority: { type: "string", enum: ["low", "normal", "high"], description: "重要性权重：high(×3) / normal(×2) / low(×1)" },
        dueDate: { type: "string", description: "可选，截止日期 YYYY-MM-DD" },
        capacity: { type: "number", description: "可选，认领人数上限，默认 2" },
        canvasNodeId: { type: "string", description: "可选，关联的画布大节点 ID" },
        autoClaim: { type: "boolean", description: "可选，创建后是否自动由当前用户认领" },
      },
      required: ["title"],
    },
    execute: async (args, auth) => {
      const title = requiredText(args.title, "title", 140);
      const description = optionalText(args.description, 1500);
      const group = normalizeGroup(args.group, auth.user.group);
      const priority: Task["priority"] = args.priority === "high" || args.priority === "low" ? args.priority : "normal";
      const dueDate = typeof args.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate.trim()) ? args.dueDate.trim() : null;
      const capacity = Math.max(1, Math.min(10, Math.round(Number(args.capacity) || 2)));
      const result = await mutateState((state) => {
        assertWriteAllowed(state, auth, { targetGroup: group });
        const id = `t_${randomUUID().slice(0, 8)}`;
        const task: Task = {
          id,
          title,
          description,
          stageId: state.stages[0]?.id ?? "design",
          group,
          priority,
          status: "open",
          dueDate,
          capacity,
          assigneeIds: args.autoClaim === true ? [auth.user.id] : [],
          progressLog: [],
          linkedDocIds: [],
          linkedFileIds: [],
        };
        state.tasks.unshift(task);
        let linkedNodeId: string | null = null;
        if (typeof args.canvasNodeId === "string" && args.canvasNodeId.trim()) {
          const node = state.canvasNodes.find((n) => n.id === args.canvasNodeId);
          if (node) {
            node.data.linkedTaskIds ??= [];
            if (!node.data.linkedTaskIds.includes(id)) node.data.linkedTaskIds.push(id);
            linkedNodeId = node.id;
          }
        }
        recordAgentActivity(state, auth, "create_task", { taskId: id, title, group, priority, linkedNodeId }, true);
        return { id, title, group, priority, dueDate, capacity, linkedNodeId, claimedByMe: args.autoClaim === true };
      });
      publishChange();
      return result;
    },
  },
  {
    name: "claim_or_complete_task",
    description: "认领任务、取消认领或标记任务完成（若所属画布节点下子任务全部完成，自动把大节点推进至待审核状态）。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string", description: "任务 ID" },
        operation: { type: "string", enum: ["claim", "unclaim", "complete", "reopen"], description: "操作类型" },
      },
      required: ["taskId", "operation"],
    },
    execute: async (args, auth) => {
      const taskId = requiredText(args.taskId, "taskId", 80);
      const op = requiredText(args.operation, "operation", 20);
      const result = await mutateState((state) => {
        const task = state.tasks.find((t) => t.id === taskId);
        if (!task) throw new AgentSecurityError(`未找到任务 ${taskId}`, 404, "NOT_FOUND");
        assertWriteAllowed(state, auth, { targetGroup: task.group, allowCrossGroup: op === "claim" || op === "unclaim" });

        let promotedNodes: string[] = [];
        if (op === "claim") {
          if (!task.assigneeIds.includes(auth.user.id)) {
            if (task.assigneeIds.length >= task.capacity) throw new AgentSecurityError("任务认领人数已满", 409, "CAPACITY_FULL");
            task.assigneeIds.push(auth.user.id);
          }
        } else if (op === "unclaim") {
          task.assigneeIds = task.assigneeIds.filter((id) => id !== auth.user.id);
        } else if (op === "complete") {
          if (!task.assigneeIds.includes(auth.user.id) && auth.user.role !== "admin") {
            if (task.assigneeIds.length < task.capacity) task.assigneeIds.push(auth.user.id);
          }
          task.status = "done";
          promotedNodes = syncMilestonePendingReview(state, task.id, auth.user.name);
        } else if (op === "reopen") {
          task.status = "open";
        } else {
          throw new AgentSecurityError("operation 必须为 claim / unclaim / complete / reopen", 400, "INVALID_OP");
        }
        recordAgentActivity(state, auth, "claim_or_complete_task", { taskId, title: task.title, op, promotedNodes }, true);
        return { taskId, title: task.title, status: task.status, assigneeCount: task.assigneeIds.length, promotedNodes };
      });
      publishChange();
      return result;
    },
  },

  // 4. 共享文档（Markdown 双向无损）
  {
    name: "list_docs",
    description: "列出共享文档目录与文档 ID。",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        group: { type: "string", description: "可选，按分组筛选" },
      },
    },
    execute: async (args, auth) => {
      const state = await getState();
      const filterGroup = args.group ? normalizeGroup(args.group, auth.user.group) : null;
      return state.docs
        .filter((d) => !filterGroup || d.group === filterGroup)
        .map((d) => ({ id: d.id, title: d.title, folder: d.folder, group: d.group, updatedAt: d.updatedAt }));
    },
  },
  {
    name: "read_doc_markdown",
    description: "以纯 Markdown 格式读取指定共享文档的完整内容。",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        docId: { type: "string", description: "文档 ID" },
      },
      required: ["docId"],
    },
    execute: async (args) => {
      const docId = requiredText(args.docId, "docId", 80);
      const state = await getState();
      const doc = state.docs.find((d) => d.id === docId);
      if (!doc) throw new AgentSecurityError(`未找到文档 ${docId}`, 404, "NOT_FOUND");
      return {
        id: doc.id,
        title: doc.title,
        folder: doc.folder,
        group: doc.group,
        updatedAt: doc.updatedAt,
        markdown: tiptapToMarkdown(doc.content) || doc.plainText,
      };
    },
  },
  {
    name: "upsert_doc_markdown",
    description: "用 Markdown 新建或更新一篇共享文档。若传入 docId 则更新原文档并在覆写前自动保存历史快照（支持网页端一键回滚）。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        docId: { type: "string", description: "可选，传入则更新现有文档，不传则新建文档" },
        title: { type: "string", description: "文档标题" },
        markdown: { type: "string", description: "Markdown 正文内容" },
        folder: { type: "string", description: "可选，所属目录名称（默认“实验方案”）" },
        group: { type: "string", description: "可选，所属分组（不填默认当前成员分组）" },
      },
      required: ["title", "markdown"],
    },
    execute: async (args, auth) => {
      const title = requiredText(args.title, "title", 140);
      const markdown = requiredText(args.markdown, "markdown", 200_000);
      assertPayloadSize(markdown, MAX_TEXT_BYTES, "文档内容");
      const folder = optionalText(args.folder, 60) || "实验方案";
      const content = markdownToTiptap(markdown);
      const now = new Date().toISOString();

      const result = await mutateState((state) => {
        if (typeof args.docId === "string" && args.docId.trim()) {
          const existing = state.docs.find((d) => d.id === args.docId);
          if (!existing) throw new AgentSecurityError(`未找到文档 ${args.docId}`, 404, "NOT_FOUND");
          assertWriteAllowed(state, auth, { targetGroup: existing.group });
          const snapshot = saveDocSnapshot(state, existing, auth.user.id, "agent");
          existing.title = title;
          existing.content = content;
          existing.plainText = markdown;
          existing.updatedAt = now;
          recordAgentActivity(state, auth, "upsert_doc_markdown", { mode: "update", docId: existing.id, title, snapshotId: snapshot.id }, true);
          return { mode: "updated", docId: existing.id, title, snapshotId: snapshot.id };
        }
        const group = normalizeGroup(args.group, auth.user.group);
        assertWriteAllowed(state, auth, { targetGroup: group });
        const id = `doc_${randomUUID().slice(0, 8)}`;
        state.docs.unshift({
          id,
          title,
          folder,
          group,
          content,
          plainText: markdown,
          linkedFileIds: [],
          authorId: auth.user.id,
          updatedAt: now,
        });
        recordAgentActivity(state, auth, "upsert_doc_markdown", { mode: "create", docId: id, title, group, folder }, true);
        return { mode: "created", docId: id, title, group, folder };
      });
      publishChange();
      return result;
    },
  },

  // 5. 共享云盘
  {
    name: "list_drive_files",
    description: "查看共享云盘中的文件列表与目录。",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        group: { type: "string", description: "可选，按分组筛选" },
      },
    },
    execute: async (args, auth) => {
      const state = await getState();
      const filterGroup = args.group ? normalizeGroup(args.group, auth.user.group) : null;
      return state.files
        .filter((f) => !filterGroup || f.group === filterGroup)
        .map((f) => ({ id: f.id, name: f.name, group: f.group, folder: f.folder, mimeType: f.mimeType, size: f.size, createdAt: f.createdAt }));
    },
  },
  {
    name: "upload_text_file_to_drive",
    description: "将文本类文件（如 .md / .csv / .json / .py / .txt / 实验数据表）上传到指定分组云盘，并可选自动挂载到画布节点或文档。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        fileName: { type: "string", description: "文件名，例如 pcr_results.csv" },
        content: { type: "string", description: "文件文本内容（≤ 5MB）" },
        group: { type: "string", description: "所属分组（不填默认当前成员分组）" },
        folder: { type: "string", description: "可选，子目录路径，默认根目录空字符串" },
        attachToCanvasNodeId: { type: "string", description: "可选，上传后自动挂载到指定画布节点" },
        attachToDocId: { type: "string", description: "可选，上传后自动挂载到指定共享文档" },
      },
      required: ["fileName", "content"],
    },
    execute: async (args, auth) => {
      const cleanName = safeFileName(requiredText(args.fileName, "fileName", 120));
      const content = requiredText(args.content, "content", MAX_FILE_BYTES);
      assertPayloadSize(content, MAX_FILE_BYTES, "上传文件");
      const group = normalizeGroup(args.group, auth.user.group);
      const folder = optionalText(args.folder, 120).replace(/^\/+|\/+$/g, "");
      const ext = path.extname(cleanName).toLowerCase();
      const mimeMap: Record<string, string> = {
        ".md": "text/markdown",
        ".csv": "text/csv",
        ".json": "application/json",
        ".py": "text/x-python",
        ".txt": "text/plain",
      };
      const mimeType = mimeMap[ext] ?? "text/plain";
      const fileId = `file_${randomUUID().slice(0, 8)}`;
      const storedName = `${fileId}_${cleanName}`;
      const uploadDir = path.join(process.cwd(), "uploads");

      const result = await mutateState(async (state) => {
        assertWriteAllowed(state, auth, { targetGroup: group });
        await mkdir(uploadDir, { recursive: true });
        await writeFile(path.join(uploadDir, storedName), content, "utf8");
        const size = Buffer.byteLength(content, "utf8");
        state.files.unshift({
          id: fileId,
          name: cleanName,
          folder,
          group,
          mimeType,
          size,
          storedName,
          uploaderId: auth.user.id,
          createdAt: new Date().toISOString(),
        });
        if (folder) {
          state.driveFolders ??= [];
          if (!state.driveFolders.some((item) => item.group === group && item.path === folder)) {
            state.driveFolders.push({ group, path: folder });
          }
        }
        if (typeof args.attachToCanvasNodeId === "string") {
          const node = state.canvasNodes.find((n) => n.id === args.attachToCanvasNodeId);
          if (node && !node.data.linkedFileIds.includes(fileId)) node.data.linkedFileIds.push(fileId);
        }
        if (typeof args.attachToDocId === "string") {
          const doc = state.docs.find((d) => d.id === args.attachToDocId);
          if (doc && !doc.linkedFileIds.includes(fileId)) doc.linkedFileIds.push(fileId);
        }
        recordAgentActivity(state, auth, "upload_text_file_to_drive", { fileId, name: cleanName, group, size }, true);
        return { fileId, name: cleanName, group, folder, size };
      });
      publishChange();
      return result;
    },
  },

  // 6. 日历 & Lab Book
  {
    name: "list_calendar_and_logs",
    description: "查看团队共享日历日程与近期 Lab Book 实验日志。",
    readOnly: true,
    inputSchema: {
      type: "object",
      properties: {
        group: { type: "string", description: "可选，按分组筛选" },
      },
    },
    execute: async (args, auth) => {
      const state = await getState();
      const filterGroup = args.group ? normalizeGroup(args.group, auth.user.group) : null;
      return {
        calendarEvents: state.calendarEvents
          .filter((e) => !filterGroup || e.group === filterGroup)
          .slice(0, 25),
        labLogs: state.logs
          .filter((l) => !filterGroup || l.group === filterGroup)
          .slice(0, 15)
          .map((l) => ({ id: l.id, title: l.title, status: l.status, group: l.group, plainText: l.plainText, createdAt: l.createdAt })),
      };
    },
  },
  {
    name: "create_calendar_event",
    description: "在团队共享日历中新建会议、实验排期或 DDL 日程。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "日程标题" },
        start: { type: "string", description: "开始时间（YYYY-MM-DD 或 ISO 字符串，如 2026-12-20T20:00:00）" },
        end: { type: "string", description: "可选，结束时间" },
        kind: { type: "string", enum: ["meeting", "experiment", "arrangement", "ddl"], description: "日程类型" },
        group: { type: "string", description: "所属分组（不填默认当前成员分组）" },
        description: { type: "string", description: "可选，备注说明" },
      },
      required: ["title", "start"],
    },
    execute: async (args, auth) => {
      const title = requiredText(args.title, "title", 120);
      const start = requiredText(args.start, "start", 40);
      const end = optionalText(args.end, 40) || undefined;
      const kind = ["meeting", "experiment", "arrangement", "ddl"].includes(String(args.kind))
        ? (args.kind as "meeting" | "experiment" | "arrangement" | "ddl")
        : "meeting";
      const group = normalizeGroup(args.group, auth.user.group);
      const description = optionalText(args.description, 800) || undefined;
      const result = await mutateState((state) => {
        assertWriteAllowed(state, auth, { targetGroup: group });
        const id = `cal_${randomUUID().slice(0, 8)}`;
        state.calendarEvents.unshift({
          id,
          title,
          start,
          end,
          allDay: start.length <= 10,
          kind,
          group,
          description,
          createdBy: auth.user.id,
        });
        recordAgentActivity(state, auth, "create_calendar_event", { eventId: id, title, start, group }, true);
        return { id, title, start, kind, group };
      });
      publishChange();
      return result;
    },
  },
  {
    name: "write_lab_log",
    description: "写入一条 Lab Book 实验记录。若 status 为 warning 或 failed，会自动触发 Lab Muse 待审批建议卡片。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "实验记录标题" },
        text: { type: "string", description: "实验过程、结果与结论" },
        status: { type: "string", enum: ["success", "warning", "failed"], description: "实验结果状态，默认 success" },
        group: { type: "string", description: "所属分组（不填默认当前成员分组）" },
      },
      required: ["title", "text"],
    },
    execute: async (args, auth) => {
      const title = requiredText(args.title, "title", 140);
      const text = requiredText(args.text, "text", 20_000);
      assertPayloadSize(text, MAX_TEXT_BYTES, "实验记录");
      const status = args.status === "warning" || args.status === "failed" ? args.status : "success";
      const group = normalizeGroup(args.group, auth.user.group);
      const result = await mutateState((state) => {
        assertWriteAllowed(state, auth, { targetGroup: group });
        const id = `log_${randomUUID().slice(0, 8)}`;
        const now = new Date().toISOString();
        state.logs.unshift({
          id,
          title,
          content: markdownToTiptap(text),
          plainText: text,
          status,
          stageId: state.stages[0]?.id ?? "design",
          group,
          authorId: auth.user.id,
          createdAt: now,
          linkedFileIds: [],
        });
        let museAlertCreated = false;
        if (status === "warning" || status === "failed") {
          state.messages.unshift({
            id: `msg_${randomUUID().slice(0, 8)}`,
            kind: "alert",
            title: `Lab Book 异常预警：${title}`,
            body: `${auth.user.name}（via Agent）记录了一条 ${status === "failed" ? "失败" : "异常"} 实验日志，建议复核方案或同步相关小组。`,
            status: "pending",
            action: { type: "notify", payload: { group, title: `实验异常提醒：${title}` } },
            source: "agent-lab-log",
            createdAt: now,
          });
          museAlertCreated = true;
        }
        recordAgentActivity(state, auth, "write_lab_log", { logId: id, title, status, group, museAlertCreated }, true);
        return { id, title, status, group, museAlertCreated };
      });
      publishChange();
      return result;
    },
  },

  // 7. 通知与个人工作台
  {
    name: "send_notification",
    description: "发送团队通知。安全规则：普通成员发送「全员紧急通知」会自动转为待管理员审批建议，防止误发打扰全队。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "通知标题" },
        body: { type: "string", description: "通知正文" },
        targetGroup: { type: "string", description: "接收对象：all / wet / dry / hp 或具体小组 ID" },
        category: { type: "string", enum: ["announcement", "meeting", "recruit", "urgent"], description: "通知类型" },
      },
      required: ["title", "body"],
    },
    execute: async (args, auth) => {
      const title = requiredText(args.title, "title", 120);
      const body = requiredText(args.body, "body", 2000);
      const targetGroup = normalizeTargetGroup(args.targetGroup, auth.user.group);
      const category: NonNullable<TeamNotification["category"]> =
        args.category === "meeting" || args.category === "recruit" || args.category === "urgent" ? args.category : "announcement";

      const result = await mutateState((state) => {
        assertWriteAllowed(state, auth, { allowCrossGroup: true });
        const now = new Date().toISOString();
        if (targetGroup === "all" && category === "urgent" && auth.user.role !== "admin") {
          const msgId = `msg_${randomUUID().slice(0, 8)}`;
          state.messages.unshift({
            id: msgId,
            kind: "proposal",
            title: `待审全员紧急通知：${title}`,
            body: `${auth.user.name}（via Agent）请求向全员发送紧急通知：「${body}」`,
            status: "pending",
            action: { type: "sendNotification", payload: { title, body, targetGroup: "all", category: "urgent" } },
            source: "agent-guard",
            createdAt: now,
          });
          recordAgentActivity(state, auth, "send_notification", { title, targetGroup, category, routedToApproval: true }, true);
          return { routedToApproval: true, proposalId: msgId, message: "全员紧急通知已转交管理员审批确认，审批通过后将自动发出" };
        }
        const id = `ntf_${randomUUID().slice(0, 8)}`;
        state.notifications.unshift({
          id,
          title,
          body,
          targetGroup,
          senderId: auth.user.id,
          category,
          responses: {},
          readBy: [auth.user.id],
          createdAt: now,
        });
        recordAgentActivity(state, auth, "send_notification", { notificationId: id, title, targetGroup, category }, true);
        return { id, title, targetGroup, category, routedToApproval: false };
      });
      publishChange();
      return result;
    },
  },
  {
    name: "reply_notification",
    description: "一键标记已读或回复某条团队通知（如：已收到 / 确认参加 / 报名参与）。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        notificationId: { type: "string", description: "通知 ID" },
        response: { type: "string", description: "回复选项，如“已收到”“确认参加”“报名参与”" },
      },
      required: ["notificationId", "response"],
    },
    execute: async (args, auth) => {
      const notificationId = requiredText(args.notificationId, "notificationId", 80);
      const response = requiredText(args.response, "response", 60);
      const result = await mutateState((state) => {
        assertWriteAllowed(state, auth, { allowCrossGroup: true });
        const ntf = state.notifications.find((n) => n.id === notificationId);
        if (!ntf) throw new AgentSecurityError(`未找到通知 ${notificationId}`, 404, "NOT_FOUND");
        if (!ntf.readBy.includes(auth.user.id)) ntf.readBy.push(auth.user.id);
        ntf.responses ??= {};
        ntf.responses[auth.user.id] = response;
        recordAgentActivity(state, auth, "reply_notification", { notificationId, response }, true);
        return { notificationId, title: ntf.title, response };
      });
      publishChange();
      return result;
    },
  },
  {
    name: "manage_personal_plan",
    description: "在「我的工作台」新增、勾选完成或更新本人的个人待办计划。",
    readOnly: false,
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["create", "toggle_done", "update"], description: "操作类型" },
        planId: { type: "string", description: "toggle_done 或 update 时必填" },
        title: { type: "string", description: "计划标题（create 时必填）" },
        horizon: { type: "string", enum: ["today", "week", "later"], description: "时间维度：today / week / later，默认 today" },
        note: { type: "string", description: "可选备注" },
      },
      required: ["mode"],
    },
    execute: async (args, auth) => {
      const mode = requiredText(args.mode, "mode", 20);
      const result = await mutateState((state) => {
        assertWriteAllowed(state, auth, { allowCrossGroup: true });
        state.personalPlans ??= [];
        if (mode === "create") {
          const title = requiredText(args.title, "title", 140);
          const horizon = args.horizon === "week" || args.horizon === "later" ? args.horizon : "today";
          const item = {
            id: `plan_${randomUUID().slice(0, 8)}`,
            userId: auth.user.id,
            title,
            horizon: horizon as "today" | "week" | "later",
            done: false,
            note: optionalText(args.note, 500) || undefined,
            createdAt: new Date().toISOString(),
          };
          state.personalPlans.unshift(item);
          recordAgentActivity(state, auth, "manage_personal_plan", { mode, planId: item.id, title }, true);
          return item;
        }
        const planId = requiredText(args.planId, "planId", 80);
        const existing = state.personalPlans.find((p) => p.id === planId && p.userId === auth.user.id);
        if (!existing) throw new AgentSecurityError(`未找到属于你的个人计划 ${planId}`, 404, "NOT_FOUND");
        if (mode === "toggle_done") {
          existing.done = !existing.done;
        } else if (mode === "update") {
          if (typeof args.title === "string" && args.title.trim()) existing.title = args.title.trim().slice(0, 140);
          if (args.horizon === "today" || args.horizon === "week" || args.horizon === "later") existing.horizon = args.horizon;
          if (typeof args.note === "string") existing.note = args.note.trim().slice(0, 500);
        } else {
          throw new AgentSecurityError("mode 必须为 create / toggle_done / update", 400, "INVALID_MODE");
        }
        recordAgentActivity(state, auth, "manage_personal_plan", { mode, planId, done: existing.done }, true);
        return existing;
      });
      publishChange();
      return result;
    },
  },
];

export async function invokeAgentTool(toolName: string, args: Record<string, unknown>, auth: AgentAuthContext): Promise<unknown> {
  const tool = AGENT_TOOLS.find((t) => t.name === toolName);
  if (!tool) {
    throw new AgentSecurityError(
      `未知工具 "${toolName}"。可用工具：${AGENT_TOOLS.map((t) => t.name).join(", ")}`,
      404,
      "TOOL_NOT_FOUND",
    );
  }
  checkRateLimit(auth.tokenId, !tool.readOnly);
  try {
    const result = await tool.execute(args ?? {}, auth);
    if (tool.readOnly) {
      // Lightweight touch of lastUsedAt for read calls without cluttering audits
      await mutateState((state) => {
        const token = state.apiTokens?.find((item) => item.id === auth.tokenId);
        if (token) {
          token.lastUsedAt = new Date().toISOString();
          token.lastTool = toolName;
        }
      });
    }
    return result;
  } catch (error) {
    if (!tool.readOnly) {
      await mutateState((state) => {
        recordAgentActivity(
          state,
          auth,
          toolName,
          { error: error instanceof Error ? error.message : String(error) },
          false,
        );
      });
    }
    throw error;
  }
}
