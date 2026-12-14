import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { mutateState } from "@/lib/store";
import { actorFromRequest, apiFailure, ApiError, groupId, requiredString, stringArray } from "@/lib/workspace-api";
import type { CanvasEdge, CanvasNode, ProgressEntry } from "@/lib/types";

const statuses = ["todo", "active", "pending_review", "done", "blocked"];
const progressStatuses = ["progress", "issue", "completed"];
const milestoneWeight = (value: unknown) => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 5) throw new ApiError("里程碑权重须为 1–5 的整数");
  return value;
};

export async function PUT(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as { canvasNodes?: CanvasNode[]; canvasEdges?: CanvasEdge[] };
    if (!Array.isArray(body.canvasNodes) || !Array.isArray(body.canvasEdges)) throw new ApiError("画布节点和连线必须是数组");
    const nodes = body.canvasNodes.map((node) => ({
      id: requiredString(node.id, "节点 ID"),
      position: { x: Number(node.position?.x), y: Number(node.position?.y) },
      data: {
        title: requiredString(node.data?.title, "节点标题"),
        notes: typeof node.data?.notes === "string" ? node.data.notes : "",
        group: groupId(node.data?.group),
        status: node.data?.status,
        weight: node.data?.weight === undefined ? undefined : milestoneWeight(node.data.weight),
        linkedDocIds: stringArray(node.data?.linkedDocIds ?? [], "linkedDocIds"),
        linkedFileIds: stringArray(node.data?.linkedFileIds ?? [], "linkedFileIds"),
        linkedTaskIds: stringArray(node.data?.linkedTaskIds ?? (node.data?.linkedTaskId ? [node.data.linkedTaskId] : []), "linkedTaskIds"),
        progressLog: Array.isArray(node.data?.progressLog) ? node.data.progressLog : [],
      },
    })) as CanvasNode[];
    if (nodes.some((node) => !Number.isFinite(node.position.x) || !Number.isFinite(node.position.y) || !statuses.includes(node.data.status))) throw new ApiError("节点位置或状态无效");
    const nodeIds = new Set(nodes.map((node) => node.id));
    if (nodeIds.size !== nodes.length) throw new ApiError("节点 ID 重复");
    const edges = body.canvasEdges.map((edge) => ({ id: requiredString(edge.id, "连线 ID"), source: requiredString(edge.source, "source"), target: requiredString(edge.target, "target"), ...(edge.label ? { label: edge.label } : {}) }));
    if (new Set(edges.map((edge) => edge.id)).size !== edges.length || edges.some((edge) => !nodeIds.has(edge.source) || !nodeIds.has(edge.target))) throw new ApiError("连线 ID 重复或引用了不存在的节点");
    await mutateState((state) => {
      if (actor.role !== "admin") throw new ApiError("仅管理员可修改画布布局", 403);
      for (const node of nodes) {
        const existing = state.canvasNodes.find((item) => item.id === node.id);
        if (existing) node.data = { ...existing.data, weight: node.data.weight ?? existing.data.weight ?? 1 };
        else {
          node.data.weight ??= 1;
          if (node.data.linkedDocIds.some((id) => !state.docs.some((doc) => doc.id === id)) || node.data.linkedFileIds.some((id) => !state.files.some((file) => file.id === id)) || node.data.linkedTaskIds?.some((id) => !state.tasks.some((task) => task.id === id))) throw new ApiError("节点引用的资源或任务不存在");
        }
      }
      state.canvasNodes = nodes;
      state.canvasEdges = edges;
    });
    publishChange();
    return NextResponse.json({ canvasNodes: nodes, canvasEdges: edges });
  } catch (error) { return apiFailure(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as { nodeId?: string; data?: Partial<CanvasNode["data"]>; addProgress?: Pick<ProgressEntry, "status" | "text"> };
    const nodeId = requiredString(body.nodeId, "节点 ID");
    const updated = await mutateState((state) => {
      const node = state.canvasNodes.find((item) => item.id === nodeId);
      if (!node) throw new ApiError("画布节点不存在", 404);
      if (actor.role !== "admin" && actor.group !== node.data.group) throw new ApiError("无权编辑其他分组节点", 403);
      const data = body.data ?? {};
      if (data.title !== undefined) node.data.title = requiredString(data.title, "节点标题");
      if (data.group !== undefined) {
        if (actor.role !== "admin") throw new ApiError("仅管理员可修改节点分组", 403);
        node.data.group = groupId(data.group);
      }
      if (data.status !== undefined) {
        if (actor.role !== "admin") throw new ApiError("仅管理员可修改节点状态", 403);
        if (!statuses.includes(data.status)) throw new ApiError("节点状态无效");
        node.data.status = data.status;
      }
      if (data.weight !== undefined) {
        if (actor.role !== "admin") throw new ApiError("仅管理员可修改里程碑权重", 403);
        node.data.weight = milestoneWeight(data.weight);
      }
      if (data.linkedTaskIds !== undefined) {
        if (actor.role !== "admin") throw new ApiError("仅管理员可关联任务", 403);
        const ids = stringArray(data.linkedTaskIds, "linkedTaskIds");
        if (ids.some((id) => !state.tasks.some((task) => task.id === id))) throw new ApiError("关联任务不存在");
        node.data.linkedTaskIds = [...new Set(ids)];
        if ((node.data.status === "pending_review" || node.data.status === "done") && ids.some((id) => state.tasks.find((task) => task.id === id)?.status !== "done")) node.data.status = "active";
      }
      if (data.linkedDocIds !== undefined) {
        const ids = stringArray(data.linkedDocIds, "linkedDocIds");
        if (ids.some((id) => !state.docs.some((doc) => doc.id === id))) throw new ApiError("关联文档不存在");
        node.data.linkedDocIds = [...new Set(ids)];
      }
      if (data.linkedFileIds !== undefined) {
        const ids = stringArray(data.linkedFileIds, "linkedFileIds");
        if (ids.some((id) => !state.files.some((file) => file.id === id))) throw new ApiError("关联文件不存在");
        node.data.linkedFileIds = [...new Set(ids)];
      }
      if (body.addProgress !== undefined) {
        if (!progressStatuses.includes(body.addProgress.status)) throw new ApiError("进度状态无效");
        node.data.progressLog = [...(node.data.progressLog ?? []), { id: randomUUID(), authorId: actor.id, status: body.addProgress.status, text: requiredString(body.addProgress.text, "进度说明"), createdAt: new Date().toISOString() }];
      }
      return node;
    });
    publishChange();
    return NextResponse.json(updated);
  } catch (error) { return apiFailure(error); }
}
