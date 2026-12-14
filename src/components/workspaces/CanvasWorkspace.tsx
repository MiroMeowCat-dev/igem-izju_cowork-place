"use client";

import { WorkspaceHeading, ProgressReadout } from "@/components/WorkspaceHeading";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ReactFlow, Background, Controls, Handle, MiniMap, Position, addEdge, useEdgesState, useNodesState, type Connection, type Node, BaseEdge, getBezierPath, useReactFlow, useNodesStore, type ReactFlowInstance, type FitViewOptions, type EdgeProps, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Circle, CircleCheck, ChevronDown, FileText, FolderOpen, ListTree, Plus, Save } from "lucide-react";
import "./canvas-paper.css";
import type { CanvasNode, DivisionId, GroupId, ProgressEntry, Task } from "@/lib/types";
import { computeTeamProgress, type ProgressSummary } from "@/lib/progress";
import { downloadHref, groupName, type WorkspaceProps } from "./shared";

const taskRowHeight = 54;
const visibleRows = 4;
type MilestoneData = CanvasNode["data"] & {
  groupColor: string; groupLabel: string; expanded: boolean;
  rows: { task: Task; owners: string }[];
  selectedTaskId?: string;
  onToggle: (id: string) => void;
  onTask: (id: string) => void;
} & Record<string, unknown>;
type MilestoneNode = Node<MilestoneData, "milestone">;
type StoredNode = Node<CanvasNode["data"] & Record<string, unknown>, "milestone">;
const statusText: Record<CanvasNode["data"]["status"], string> = { todo: "待开始", active: "进行中", pending_review: "待审核", done: "已完成", blocked: "受阻" };
const progressText: Record<ProgressEntry["status"], string> = { progress: "进展", issue: "问题", completed: "完成记录" };
const progressTime = (value: string) => new Intl.DateTimeFormat("en-US", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
const taskIds = (node: CanvasNode) => node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : []);
const toStored = (node: CanvasNode): StoredNode => ({ id: node.id, position: node.position, type: "milestone", data: node.data as StoredNode["data"] });

function SegmentedProgressBar({ summary, label, compact = false }: { summary: ProgressSummary; label: string; compact?: boolean }) {
  return <div className={`segmented-progress-track${compact ? " compact" : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={summary.percent}>{summary.segments.filter((segment) => segment.percentOfTrack > 0).map((segment) => <span key={segment.id} aria-hidden="true" title={`${segment.name} +${segment.percentOfTrack.toFixed(1)}%`} style={{ width: `${segment.percentOfTrack}%`, backgroundColor: segment.color }} />)}</div>;
}

function MilestoneCard({ id, data, selected }: NodeProps<MilestoneNode>) {
  const flow = useReactFlow();
  const count = data.rows.length;
  const completed = data.rows.filter(({ task }) => task.status === "done").length;
  function toggle(button: HTMLButtonElement) {
    data.onToggle(id);
    if (data.expanded) return;
    // Pan just enough to show the newly opened list above the toolbar.
    const { bottom, top, left } = button.getBoundingClientRect();
    const surface = button.closest(".flow-surface");
    if (!surface) return;
    const bounds = surface.getBoundingClientRect();
    const view = flow.getViewport();
    const overflow = bottom + (Math.min(count, visibleRows) * taskRowHeight + 14) * view.zoom - bounds.bottom + (bounds.width < 550 ? 154 : 84);
    let dy = Math.min(overflow, top - bounds.top - 14);
    if (bounds.width < 820) {
      const column = surface.querySelectorAll(".milestone-node");
      const siblings = Array.from(column, el => el.getBoundingClientRect()).filter(rect =>
        rect.left < left && rect.right > left && rect.top > bottom && rect.bottom <= bounds.bottom);
      const last = Math.max(...siblings.map(rect => rect.bottom));
      // Leave the first milestone title visible while reserving the bottom controls.
      const shift = last + Math.min(count, visibleRows)*taskRowHeight*view.zoom - bounds.bottom + 150;
      dy = Math.max(dy, Math.min(shift, top - bounds.top - 82*view.zoom));
    }
    if (dy > 0) void flow.setViewport({ ...view, y: view.y - dy }, {
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220,
    });
  }
  return <div className={`flow-node milestone-node ${selected ? "selected" : ""}`}
      style={{ "--group-color": data.groupColor, "--row-height": taskRowHeight+"px", "--list-max": visibleRows*taskRowHeight+"px" } as CSSProperties}>
    <Handle type="target" position={Position.Left} />
    <div className="milestone-top">
      <span className="branch-name">{data.groupLabel}</span>
      <span className={`node-pill ${data.status}`}>{statusText[data.status]}</span>
    </div>
    <strong title={data.title}>{data.title}</strong>
    <div className="flow-node-meta">
      {count ? <button type="button" aria-expanded={data.expanded} className="expand-tasks nodrag nopan"
        aria-label={`${data.expanded ? "收起" : "展开"}子任务，已完成 ${completed} / ${count}`}
        onClick={event => { event.stopPropagation(); toggle(event.currentTarget); }}>
        <ChevronDown size={15} aria-hidden/>子任务 {completed}/{count}
      </button> : <span>暂无子任务</span>}
      <span title="关联文档"><FileText aria-label="文档" size={14}/>{data.linkedDocIds.length}</span>
      <span title="关联文件"><FolderOpen aria-label="文件" size={15}/>{data.linkedFileIds.length}</span>
    </div>
    {data.expanded && count > 0 && <div className="map-tasks nodrag nopan nowheel">
      {data.rows.map(({task, owners}) => {
        const done = task.status === "done";
        return <button key={task.id} type="button" aria-current={data.selectedTaskId === task.id || undefined}
          title={task.title + " · " + owners} onClick={event => { event.stopPropagation(); data.onTask(task.id); }}>
          {done ? <CircleCheck size={14} aria-label="已完成"/> : <Circle size={12} aria-label="未完成"/>}
          <span>{task.title}</span><small>{owners}</small>
        </button>;
      })}
    </div>}
    <Handle type="source" position={Position.Right} />
    <Handle id="tasks-out" type="source" position={Position.Bottom} className="task-branch-handle" />
  </div>;
}
const nodeTypes = { milestone: MilestoneCard };

// For an edge skipping one or more columns, keep the line out of the intervening cards.
function PaperEdge(props: EdgeProps) {
  const { sourceX:x, sourceY:y, targetX:tx, targetY:ty, source, target } = props;
  const lane = useNodesStore(state => {
    if (tx - x < 245) return null;
    let upper = Infinity, lower = -Infinity, crosses = false;
    for (const [id, node] of state.nodeLookup) {
      if (id === source || id === target || node.hidden) continue;
      const { x:left, y:top } = node.internals.positionAbsolute;
      const width = node.measured.width ?? 0, height = node.measured.height ?? 0;
      if (!width || left < x+26 || left+width > tx-26) continue;
      const middle = y + (ty-y)*(left+width/2-x)/(tx-x);
      if (middle >= top-14 && middle <= top+height+14) crosses = true;
      upper = Math.min(upper,top-20);
      lower = Math.max(lower,top+height+20);
    }
    if (!crosses) return null;
    return Math.abs(upper-y)+Math.abs(upper-ty) < Math.abs(lower-y)+Math.abs(lower-ty) ? upper : lower;
  });
  const [path,labelX,labelY] = lane === null ? getBezierPath(props) : [
    `M ${x} ${y} C ${x+34} ${y}, ${x+12} ${lane}, ${x+48} ${lane} H ${tx-48} C ${tx-12} ${lane}, ${tx-34} ${ty}, ${tx} ${ty}`,
    (x+tx)/2, lane
  ] as const;
  return <BaseEdge id={props.id} path={path} label={props.label} labelX={labelX} labelY={labelY}
    markerStart={props.markerStart} markerEnd={props.markerEnd} style={props.style} interactionWidth={props.interactionWidth}/>;
}
const edgeTypes = { default: PaperEdge };

export function CanvasWorkspace({ state, actorId, request, runAction, openDoc, openModule, notify }: WorkspaceProps) {
  const [nodes, setNodes] = useNodesState<StoredNode>(state.canvasNodes.map(toStored));
  const [edges, setEdges] = useEdgesState(state.canvasEdges);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const focus = sessionStorage.getItem("canvas:focus-node");
    return state.canvasNodes.some(node => node.id === focus) ? focus : null;
  });
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editGroup, setEditGroup] = useState<GroupId>("wetlab");
  const [editStatus, setEditStatus] = useState<CanvasNode["data"]["status"]>("todo");
  const [editWeight, setEditWeight] = useState(1);
  const [progressStatus, setProgressStatus] = useState<ProgressEntry["status"]>("progress");
  const [progressTextValue, setProgressTextValue] = useState("");
  const [taskChoice, setTaskChoice] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [picker, setPicker] = useState<"docs" | "files" | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerSelected, setPickerSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [edgeLabel, setEdgeLabel] = useState("");
  const [initialWidth] = useState(() => typeof window === "undefined" ? 1440 : window.innerWidth);
  const startNarrow = initialWidth < 1070;
  const [progressOpen, setProgressOpen] = useState(false);
  const [progressView, setProgressView] = useState<DivisionId | "overall">("overall");
  useEffect(() => {
    sessionStorage.removeItem("canvas:focus-node");
  }, []);
  useEffect(() => { setNodes(state.canvasNodes.map(toStored)); setEdges(state.canvasEdges); }, [state.canvasNodes, state.canvasEdges, setNodes, setEdges]);
  const toggleExpanded = useCallback((id: string) => setExpandedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]), []);
  const milestone = nodes.find((node) => node.id === selectedId);
  const selectedTaskParts = selectedId?.startsWith("task:") ? selectedId.slice(5).split(":") : null;
  const selectedTaskId = selectedTaskParts ? (selectedTaskParts.length >= 2 ? selectedTaskParts.slice(1).join(":") : selectedTaskParts[0]) : undefined;
  const selectedParentId = selectedTaskParts && selectedTaskParts.length >= 2 ? selectedTaskParts[0] : undefined;
  const selectedTask = selectedTaskId ? state.tasks.find((task) => task.id === selectedTaskId) : undefined;
  const parent = selectedTask ? (nodes.find((node) => node.id === selectedParentId) ?? nodes.find((node) => taskIds(node).includes(selectedTask.id))) : undefined;
  const selected = milestone ?? parent;
  const linkedTasks = selected && !selectedTask ? taskIds(selected).map((id) => state.tasks.find((task) => task.id === id)).filter((task): task is Task => Boolean(task)) : [];
  const linkedDocIds = selectedTask ? selectedTask.linkedDocIds ?? [] : selected?.data.linkedDocIds ?? [];
  const linkedFileIds = selectedTask ? selectedTask.linkedFileIds ?? [] : selected?.data.linkedFileIds ?? [];
  const canEdit = state.currentUser.role === "admin" || state.currentUser.group === (selectedTask?.group ?? selected?.data.group);
  const canCompleteTask = selectedTask ? state.currentUser.role === "admin" || selectedTask.assigneeIds.includes(actorId) : false;
  const progress = selectedTask ? selectedTask.progressLog ?? [] : selected?.data.progressLog ?? [];
  const legacyNote = !selectedTask && !progress.length ? selected?.data.notes : null;

  const [dragOffsets, setDragOffsets] = useState<Map<string, number> | null>(null);
  const map = useRef<Pick<ReactFlowInstance<MilestoneNode>, "fitView"> | null>(null);
  const activeMilestoneId = selectedParentId ?? selectedId;
  const flow = useMemo(() => {
    const taskById = new Map(state.tasks.map((task) => [task.id, task]));
    const linkedByNode = new Map(nodes.map((node) => [node.id, taskIds(node).map((id) => taskById.get(id)).filter((task): task is Task => Boolean(task))]));
    const users = new Map(state.users.map(user => [user.id, user.name]));
    // Reserve space below the open list in its own column only. The saved
    // coordinates and the graph of milestone dependencies stay unchanged.
    const offsetsY = new Map<string, number>();
    const above: {x:number; y:number; bottom:number}[] = [];
    for (const node of [...nodes].sort((a,b) => a.position.y - b.position.y)) {
      const {x,y} = node.position;
      let offset = 0;
      for (const prev of above) {
        if (Math.abs(x - prev.x) < 246 && y > prev.y) offset = Math.max(offset, prev.bottom - y);
      }
      offsetsY.set(node.id, offset);
      const count = expandedIds.includes(node.id) ? linkedByNode.get(node.id)?.length ?? 0 : 0;
      // Allow a two-line heading, then keep a small gap to the next card.
      if (offset || count) above.push({x, y, bottom: y + offset + 146 + Math.min(count, visibleRows) * taskRowHeight});
    }
    const visibleNodes: MilestoneNode[] = nodes.map(node => {
      const group = state.groups.find(item => item.id === node.data.group);
      const rows = (linkedByNode.get(node.id) ?? []).map(task => ({
        task, owners: task.assigneeIds.length ? task.assigneeIds.map(id => users.get(id) ?? "成员").join("、") : "待认领",
      }));
      return { ...node, position: { x: node.position.x, y: node.position.y + ((dragOffsets ?? offsetsY).get(node.id) ?? 0) },
        selected: activeMilestoneId === node.id,
        data: { ...node.data, groupColor: group?.color ?? "#5275c1", groupLabel: groupName(state, node.data.group),
          expanded: expandedIds.includes(node.id), rows, onToggle: toggleExpanded,
          selectedTaskId: selectedParentId === node.id ? selectedTaskId : undefined,
          onTask: taskId => { setSelectedId(`task:${node.id}:${taskId}`); setSelectedEdgeId(null); setEditing(false); },
        },
      };
    });
    return { visibleNodes, offsetsY: dragOffsets ?? offsetsY };
  }, [nodes, expandedIds, state, toggleExpanded, activeMilestoneId, selectedParentId, selectedTaskId, dragOffsets]);
  const expandableIds = nodes.filter((node) => taskIds(node).some((id) => state.tasks.some((task) => task.id === id))).map((node) => node.id);
  const allExpanded = expandableIds.length > 0 && expandableIds.every((id) => expandedIds.includes(id));
  const teamProgress = computeTeamProgress({ ...state, canvasNodes: nodes.map(({ id, position, data }) => ({ id, position, data })) });
  const overallProgress = teamProgress.overall;
  const divisionProgress = ([{ id: "wet", name: "湿组" }, { id: "dry", name: "干组" }, { id: "hp", name: "HP 组" }] as const).map((division) => ({ ...division, ...teamProgress.divisions[division.id] }));
  const selectedProgress = progressView === "overall" ? overallProgress : teamProgress.divisions[progressView];
  const selectedProgressName = progressView === "overall" ? "全队进度" : `${divisionProgress.find((division) => division.id === progressView)?.name}进度`;
  const onVisibleNodesChange = useCallback((changes: unknown) => {
    const list = Array.isArray(changes)
      ? changes
      : typeof (changes as { toArray?: () => unknown[] })?.toArray === "function"
        ? (changes as { toArray: () => unknown[] }).toArray()
        : [];
    const posUpdates = new Map<string, { x: number; y: number }>();
    for (const ch of list as Array<{ type?: string; id?: string; position?: { x: number; y: number } }>) {
      if (ch.type === "position" && ch.id && ch.position) {
        posUpdates.set(ch.id, { x: ch.position.x, y: ch.position.y - (flow.offsetsY.get(ch.id) ?? 0) });
      }
    }
    if (posUpdates.size > 0) {
      setNodes((prev) => prev.map((n) => (posUpdates.has(n.id) ? { ...n, position: posUpdates.get(n.id)! } : n)));
    }
  }, [flow.offsetsY, setNodes]);
  const onVisibleEdgesChange = useCallback((changes: unknown) => {
    const list = Array.isArray(changes)
      ? changes
      : typeof (changes as { toArray?: () => unknown[] })?.toArray === "function"
        ? (changes as { toArray: () => unknown[] }).toArray()
        : [];
    const removedIds = new Set<string>();
    for (const ch of list as Array<{ type?: string; id?: string }>) {
      if (ch.type === "remove" && ch.id) removedIds.add(ch.id);
    }
    if (removedIds.size > 0) {
      setEdges((prev) => prev.filter((e) => !removedIds.has(e.id)));
    }
  }, [setEdges]);
  const onConnect = useCallback((connection: Connection) => setEdges((current) => addEdge({ ...connection, id: crypto.randomUUID() }, current)), [setEdges]);
  const saveLayout = async (nextNodes = nodes, nextEdges = edges, silent = false) => {
    setSaving(true);
    try {
      await request("/api/canvas", "PUT", { canvasNodes: nextNodes.map(({ id, position, data }) => ({ id, position, data })), canvasEdges: nextEdges.map(({ id, source, target, label }) => ({ id, source, target, label })) });
      if (!silent) notify("画布布局已保存");
    } catch (error) { notify(error instanceof Error ? error.message : "保存失败"); }
    finally { setSaving(false); }
  };
  const saveDraggedNode = (_event: unknown, node: MilestoneNode) => {
    setDragOffsets(null);
    if (state.currentUser.role !== "admin") return;
    const position = { x: node.position.x, y: node.position.y - (flow.offsetsY.get(node.id) ?? 0) };
    const nextNodes = nodes.map((item) => item.id === node.id ? { ...item, position } : item);
    setNodes(nextNodes);
    void saveLayout(nextNodes, edges, true);
  };
  const saveEdgeLabel = async () => {
    if (!selectedEdgeId) return;
    const nextEdges = edges.map((edge) => edge.id === selectedEdgeId ? { ...edge, label: edgeLabel.trim() || undefined } : edge);
    setEdges(nextEdges); setSelectedEdgeId(null);
    await saveLayout(nodes, nextEdges, true);
  };
  const removeEdge = async () => {
    if (!selectedEdgeId) return;
    const nextEdges = edges.filter((edge) => edge.id !== selectedEdgeId);
    setEdges(nextEdges); setSelectedEdgeId(null);
    await saveLayout(nodes, nextEdges, true);
  };
  const addNode = (source?: StoredNode) => {
    const id = crypto.randomUUID();
    const next: StoredNode = { id, type: "milestone", position: source ? { x: source.position.x + 290, y: source.position.y + 70 } : { x: 80 + nodes.length * 22, y: 90 + nodes.length * 22 }, data: { title: "新里程碑", group: source?.data.group ?? "wetlab", status: "todo", weight: 1, linkedDocIds: [], linkedFileIds: [], linkedTaskIds: [], progressLog: [] } };
    const nextNodes = [...nodes, next];
    const nextEdges = source ? addEdge({ id: crypto.randomUUID(), source: source.id, target: id }, edges) : edges;
    setNodes(nextNodes); setEdges(nextEdges); setSelectedId(id);
    void saveLayout(nextNodes, nextEdges);
  };
  const removeNode = async () => {
    if (!milestone) return;
    const deletedId = milestone.id;
    const nextNodes = nodes.filter((node) => node.id !== deletedId);
    const nextEdges = edges.filter((edge) => edge.source !== deletedId && edge.target !== deletedId);
    setSelectedId(null);
    setEditing(false);
    setExpandedIds((current) => current.filter((id) => id !== deletedId));
    setNodes(nextNodes);
    setEdges(nextEdges);
    await saveLayout(nextNodes, nextEdges);
  };
  const patchNode = async (data: Partial<CanvasNode["data"]>) => {
    if (!milestone) return;
    try {
      const updated = await request<CanvasNode>("/api/canvas", "PATCH", { nodeId: milestone.id, data });
      setNodes((current) => current.map((node) => node.id === updated.id ? toStored(updated) : node));
    } catch (error) { notify(error instanceof Error ? error.message : "更新节点失败"); }
  };
  const startEditing = () => {
    if (!milestone) return;
    setEditTitle(milestone.data.title); setEditGroup(milestone.data.group); setEditStatus(milestone.data.status); setEditWeight(milestone.data.weight ?? 1); setEditing(true);
  };
  const saveEdit = async () => { await patchNode({ title: editTitle, ...(state.currentUser.role === "admin" ? { group: editGroup, status: editStatus, weight: editWeight } : {}) }); setEditing(false); };
  const submitProgress = async () => {
    const text = progressTextValue.trim();
    if (!text || !selected) return;
    if (selectedTask) { if(!await runAction("updateTaskDetails", { taskId: selectedTask.id, addProgress: { status: progressStatus, text } }))return; }
    else try { await request("/api/canvas", "PATCH", { nodeId: selected.id, addProgress: { status: progressStatus, text } }); }
      catch (error) { notify(error instanceof Error ? error.message : "记录进展失败"); return; }
    setProgressTextValue(""); notify("进展已记录");
  };
  const setTaskStatus = async (task: Task) => { const result = await runAction("toggleTaskStatus", { taskId: task.id, status: task.status === "done" ? "open" : "done" }); if (result) notify(task.status === "done" ? "任务已重新打开" : "任务已标记完成"); };
  const updateLinks = async (kind: "docs" | "files", ids: string[]) => {
    if (!selected) return;
    const field = kind === "docs" ? "linkedDocIds" : "linkedFileIds";
    if (selectedTask) await runAction("updateTaskDetails", { taskId: selectedTask.id, [field]: ids });
    else await patchNode({ [field]: ids });
  };
  const openPicker = (kind: "docs" | "files") => { setPicker(kind); setPickerSearch(""); setPickerSelected([]); };
  const pickerItems = (picker === "docs" ? state.docs.map((doc) => ({ id: doc.id, name: doc.title, folder: doc.folder, group: doc.group })) : state.files.map((file) => ({ id: file.id, name: file.name, folder: file.folder, group: file.group }))).filter((item) => item.name.toLowerCase().includes(pickerSearch.toLowerCase()) || item.folder.toLowerCase().includes(pickerSearch.toLowerCase()));
  const pickerGroups = [...new Set(pickerItems.map((item) => `${item.group} / ${item.folder}`))];
  const addResources = async () => { if (!picker) return; await updateLinks(picker, [...new Set([...(picker === "docs" ? linkedDocIds : linkedFileIds), ...pickerSelected])]); setPicker(null); };
  const review = async (decision: "approve" | "reject") => { if (!milestone) return; const result = await runAction("reviewCanvasNode", { nodeId: milestone.id, decision }); if (result) notify(decision === "approve" ? "审核已通过" : "已打回继续"); };
  const createChild = async () => {
    if (!milestone || !newTaskTitle.trim()) return;
    const result = await runAction<Task>("createTask", { canvasNodeId: milestone.id, title: newTaskTitle.trim(), group: milestone.data.group });
    if (result) { setNewTaskTitle(""); setExpandedIds((current) => [...new Set([...current, milestone.id])]); notify("子任务已创建并关联"); }
  };
  const availableTasks = milestone ? state.tasks.filter((task) => !taskIds(milestone).includes(task.id)) : [];

  // Start on a readable branch on phones. The fit button still frames the entire graph.
  const root = startNarrow && (nodes.find(n=>!edges.some(e=>e.target===n.id)) ?? nodes[0]);
  const frame: FitViewOptions = { padding: startNarrow
    ? { left: "9px", right: "12px", top: "20px", bottom: "146px" }
    : { left: "28px", right: "32px", top: "28px", bottom: "104px" }, maxZoom: 1.18 };
  const focus = root && initialWidth < 585 && !taskIds(root).length
    ? nodes.find(node => edges.some(edge => edge.source === root.id && edge.target === node.id) && taskIds(node).length) ?? root
    : root;
  const firstBranch = focus && nodes.filter(node => node.id === focus.id || (initialWidth < 585
    ? Math.abs(node.position.x - focus.position.x) < 70
    : node.position.x >= focus.position.x && node.position.x - focus.position.x <= 355));
  return <div className="module-content canvas-workspace">
    <div className={`canvas-layout${selected ? " inspector-open" : ""}`}><div className="flow-surface"><ReactFlow nodes={flow.visibleNodes} edges={edges} onInit={instance => { map.current = instance; }} onNodeDragStart={() => setDragOffsets(flow.offsetsY)} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onVisibleNodesChange} onEdgesChange={onVisibleEdgesChange} onConnect={onConnect} onNodeDragStop={saveDraggedNode} onEdgeClick={(_, edge) => { if (state.currentUser.role !== "admin") return; setSelectedEdgeId(edge.id); setEdgeLabel(String(edge.label ?? "")); }} onNodeClick={(_, node) => { setSelectedId(node.id); setSelectedEdgeId(null); setEditing(false); }} onPaneClick={() => { setSelectedId(null); setSelectedEdgeId(null); setProgressOpen(false); }} deleteKeyCode={null} nodesDraggable={state.currentUser.role === "admin"} nodesConnectable={state.currentUser.role === "admin"} minZoom={0.08} fitView fitViewOptions={firstBranch ? {...frame,nodes:firstBranch,maxZoom:1} : frame}>
        <Background gap={24} size={0.85} color="#e4ded3" />
        <Controls fitViewOptions={frame} />
        <MiniMap pannable zoomable nodeBorderRadius={10} maskColor="rgba(239,234,223,0.62)" nodeColor={(node) => state.groups.find((group) => group.id === node.data.group)?.color ?? "#0d9488"} /></ReactFlow></div>
      <section className="canvas-progress-hud" aria-label="项目进度">
        <WorkspaceHeading page="canvas"/><button type="button" className="canvas-progress-toggle glass-surface" aria-expanded={progressOpen} onClick={() => setProgressOpen((value) => !value)}><ProgressReadout label={selectedProgressName} summary={selectedProgress} open={progressOpen}/></button>{progressOpen && <div className="canvas-progress-card glass-surface"><div className="canvas-progress-switch" role="group" aria-label="选择项目进度范围">{([{ id: "overall", name: "全队" }, ...divisionProgress] as const).map((view) => <button type="button" key={view.id} className={progressView === view.id ? "active" : ""} aria-pressed={progressView === view.id} onClick={() => setProgressView(view.id)}>{view.name}</button>)}</div><div className="canvas-progress-head"><strong>{selectedProgressName}</strong><b>{selectedProgress.percent}%</b></div><SegmentedProgressBar summary={selectedProgress} label={`${selectedProgressName} ${selectedProgress.percent}%`} />{progressView !== "overall" && <p className="canvas-progress-counts">里程碑 {selectedProgress.completedMilestones}/{selectedProgress.totalMilestones} · 任务 {selectedProgress.completedTasks}/{selectedProgress.totalTasks}</p>}<div className="canvas-progress-legend">{selectedProgress.segments.map((segment) => <span key={segment.id}><i style={{ backgroundColor: segment.color }} />{segment.name} +{segment.percentOfTrack.toFixed(1)}%</span>)}</div>{progressView === "overall" ? <div className="canvas-progress-divisions">{divisionProgress.map((division) => <button type="button" className="canvas-progress-division" key={division.id} onClick={() => setProgressView(division.id)}><span className="canvas-progress-division-head"><strong>{division.name}</strong><b>{division.percent}% ↗</b></span><SegmentedProgressBar summary={division} label={`${division.name}进度 ${division.percent}%`} compact /><span className="canvas-progress-subgroups">{division.segments.map((segment) => <span key={segment.id}><i style={{ backgroundColor: segment.color }} />{segment.name} +{segment.percentOfTrack.toFixed(1)}% · 自身 {segment.ownPercent}%</span>)}</span></button>)}</div> : <div className="canvas-progress-focus">{selectedProgress.segments.map((segment) => <div key={segment.id}><span><i style={{ backgroundColor: segment.color }} />{segment.name}</span><strong>+{segment.percentOfTrack.toFixed(1)}%</strong><small>自身完成 {segment.ownPercent}%</small></div>)}</div>}<p className="progress-method">按 {selectedProgress.totalMilestones} 个里程碑加权与 {selectedProgress.totalTasks} 项任务实时计算，含 {selectedProgress.pendingReview} 个待审核。已完成 {selectedProgress.completedMilestones} 个里程碑、{selectedProgress.completedTasks} 项任务。</p></div>}</section>
      <div className="canvas-dock glass-surface"><button className="glass-button" disabled={!expandableIds.length} onClick={() => {
          setExpandedIds(allExpanded ? [] : expandableIds);
          requestAnimationFrame(() => requestAnimationFrame(() => {
            void map.current?.fitView({ ...frame, nodes: firstBranch || undefined, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260 });
          }));
        }}><ListTree size={17} aria-hidden/>{allExpanded ? "全部收起" : "展开全部任务"}</button>{state.currentUser.role === "admin" && <><button className="glass-button" onClick={() => addNode()}><Plus size={17} aria-hidden/>新增里程碑</button><button className="glass-button primary-button" disabled={saving} onClick={() => saveLayout()}><Save size={16} aria-hidden/>{saving ? "保存中…" : "保存布局"}</button></>}</div>
      {selectedEdgeId && <div className="edge-editor glass-surface"><input aria-label="连线标签" placeholder="连线说明，例如成功 / 失败回退" value={edgeLabel} onChange={(event) => setEdgeLabel(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void saveEdgeLabel(); }} /><button className="glass-button primary-button" onClick={saveEdgeLabel}>保存</button><button className="danger-text" onClick={removeEdge}>删除连线</button><button aria-label="关闭连线编辑" onClick={() => setSelectedEdgeId(null)}>×</button></div>}
      {selected && <aside className="inspector glass-surface">
        <div className="inspector-titlebar"><div className="inspector-title"><strong>{selectedTask?.title ?? selected.data.title}</strong><span className="inspector-group">{groupName(state, selectedTask?.group ?? selected.data.group)}</span><span className={`node-pill ${selectedTask?.status ?? selected.data.status}`}>{selectedTask ? (selectedTask.status === "done" ? "已完成" : "进行中") : statusText[selected.data.status]}</span></div><div className="inspector-title-actions">{!selectedTask && canEdit && <button onClick={startEditing}>✎ 编辑</button>}<button aria-label="关闭检查器" onClick={() => setSelectedId(null)}>×</button></div></div>
        {editing && milestone && <div className="inspector-inline-edit"><input aria-label="节点标题" value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />{state.currentUser.role === "admin" && <><select aria-label="分组" value={editGroup} onChange={(event) => setEditGroup(event.target.value as GroupId)}>{state.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select><select aria-label="状态" value={editStatus} onChange={(event) => setEditStatus(event.target.value as CanvasNode["data"]["status"])}>{Object.entries(statusText).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><label>权重 (1~5)<input type="number" min={1} max={5} step={1} value={editWeight} onChange={(event) => setEditWeight(Number(event.target.value))} /></label></>}<div><button className="glass-button primary-button" disabled={editWeight < 1 || editWeight > 5 || !Number.isInteger(editWeight)} onClick={saveEdit}>保存修改</button><button className="glass-button" onClick={() => setEditing(false)}>取消</button></div></div>}
        {!selectedTask && milestone?.data.status === "pending_review" && <div className="review-banner">{state.currentUser.role === "admin" ? <><span>全部子任务已完成，等待审核</span><button onClick={() => review("approve")}>✓ 审核通过</button><button onClick={() => review("reject")}>↩ 打回</button></> : "全部子任务已完成，等待管理员审核"}</div>}
        <section className="inspector-section"><h3>项目进展</h3><div className="progress-feed">{[...progress].sort((first, second) => second.createdAt.localeCompare(first.createdAt)).map((entry) => { const user = state.users.find((item) => item.id === entry.authorId); return <article key={entry.id} className="progress-entry"><i className="progress-avatar" style={{ background: user?.color ?? "#64748b" }}>{user?.initials ?? "?"}</i><div><div className="progress-entry-head"><strong>{user?.name ?? "未知成员"}</strong><time>{progressTime(entry.createdAt)}</time><span className={`progress-tag ${entry.status}`}>{progressText[entry.status]}</span></div><p>{entry.text}</p></div></article>; })}{legacyNote && <p className="legacy-note">{legacyNote}</p>}{!progress.length && !legacyNote && <p className="empty-hint">还没有进展记录。</p>}</div>{canEdit && <div className="progress-compose"><select aria-label="进展标注" value={progressStatus} onChange={(event) => setProgressStatus(event.target.value as ProgressEntry["status"])}>{Object.entries(progressText).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><textarea rows={3} placeholder="本次完成了什么？记录将同步显示在项目进展中。" value={progressTextValue} onChange={(event) => setProgressTextValue(event.target.value)} /><button className="glass-button primary-button" disabled={!progressTextValue.trim()} onClick={submitProgress}>记录进展</button></div>}</section>
        <section className="inspector-section"><h3>任务联动</h3>{selectedTask ? <><div className="parent-link">所属里程碑：<button onClick={() => setSelectedId(parent?.id ?? null)}>{parent?.data.title ?? "未关联"}</button></div><div className="inspector-claimers">{selectedTask.assigneeIds.length ? selectedTask.assigneeIds.map((id) => { const user = state.users.find((item) => item.id === id); return user && <span key={id} className="claimer-chip"><i className="claimer-dot" style={{ background: user.color }}>{user.initials}</i>{user.name}</span>; }) : <span className="empty-hint">待认领</span>}</div><div className="inspector-button-row"><button className="glass-button" disabled={!canEdit || selectedTask.status === "done" || (!selectedTask.assigneeIds.includes(actorId) && selectedTask.assigneeIds.length >= selectedTask.capacity)} onClick={() => runAction("claimTask", { taskId: selectedTask.id })}>{selectedTask.assigneeIds.includes(actorId) ? "取消认领" : "认领任务"}</button><button className="glass-button primary-button" disabled={!canCompleteTask} onClick={() => setTaskStatus(selectedTask)}>{selectedTask.status === "done" ? "重新打开" : "✓ 标记已完成"}</button></div><button className="inspector-link" onClick={() => openModule("table")}>在多维任务表中查看 ↗</button></> : <><div className="linked-task-list">{linkedTasks.map((task) => <div key={task.id} className="linked-task-row"><input type="checkbox" aria-label={`完成 ${task.title}`} checked={task.status === "done"} disabled={state.currentUser.role !== "admin" && !task.assigneeIds.includes(actorId)} onChange={() => setTaskStatus(task)} /><button onClick={() => { setExpandedIds((current) => [...new Set([...current, selected.id])]); setSelectedId(`task:${selected.id}:${task.id}`); }}>{task.title}</button>{state.currentUser.role === "admin" && <button className="remove-link" aria-label={`解除关联 ${task.title}`} onClick={() => patchNode({ linkedTaskIds: taskIds(selected).filter((id) => id !== task.id) })}>×</button>}</div>)}</div>{state.currentUser.role === "admin" && <><div className="task-link-form"><select aria-label="关联已有任务" value={taskChoice} onChange={(event) => setTaskChoice(event.target.value)}><option value="">+ 关联已有任务</option>{availableTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select><button className="glass-button" disabled={!taskChoice} onClick={() => { void patchNode({ linkedTaskIds: [...taskIds(selected), taskChoice] }); setTaskChoice(""); }}>关联</button></div><div className="task-link-form"><input aria-label="新子任务标题" placeholder="+ 新建子任务" value={newTaskTitle} onChange={(event) => setNewTaskTitle(event.target.value)} /><button className="glass-button" disabled={!newTaskTitle.trim()} onClick={createChild}>创建</button></div></>}<button className="inspector-link" onClick={() => openModule("table")}>前往多维任务表 ↗</button></>}</section>
        <section className="inspector-section"><h3>资源引用</h3><div className="resource-subhead"><strong>文档</strong>{canEdit && <button onClick={() => openPicker("docs")}>+ 选择文档</button>}</div>{linkedDocIds.map((id) => { const doc = state.docs.find((item) => item.id === id); return doc && <div key={id} className="resource-row"><button onClick={() => openDoc(id)}>{doc.title} ↗</button>{canEdit && <button className="remove-link" aria-label={`移出 ${doc.title}`} onClick={() => updateLinks("docs", linkedDocIds.filter((item) => item !== id))}>×</button>}</div>; })}<div className="resource-subhead"><strong>云盘文件</strong>{canEdit && <button onClick={() => openPicker("files")}>+ 选择文件</button>}</div>{linkedFileIds.map((id) => { const file = state.files.find((item) => item.id === id); return file && <div key={id} className="resource-row"><a href={downloadHref(id)}>{file.name} ↓</a>{canEdit && <button className="remove-link" aria-label={`移出 ${file.name}`} onClick={() => updateLinks("files", linkedFileIds.filter((item) => item !== id))}>×</button>}</div>; })}</section>
        {milestone && state.currentUser.role === "admin" && <div className="inspector-footer"><button className="glass-button" onClick={() => addNode(milestone)}>＋ 添加相连里程碑</button><button className="danger-button" onClick={removeNode}>删除节点</button></div>}
      </aside>}</div>
    {picker && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setPicker(null); }}><div className="glass-modal resource-picker" role="dialog" aria-modal="true" aria-label={picker === "docs" ? "选择文档" : "选择文件"}><div className="picker-head"><h2>{picker === "docs" ? "选择文档" : "选择文件"}</h2><button aria-label="关闭选择器" onClick={() => setPicker(null)}>×</button></div><input autoFocus placeholder="搜索名称或文件夹…" value={pickerSearch} onChange={(event) => setPickerSearch(event.target.value)} /><div className="picker-list">{pickerGroups.map((section) => <section key={section}><h3>{section}</h3>{pickerItems.filter((item) => `${item.group} / ${item.folder}` === section).map((item) => <label key={item.id}><input type="checkbox" checked={pickerSelected.includes(item.id)} disabled={(picker === "docs" ? linkedDocIds : linkedFileIds).includes(item.id)} onChange={() => setPickerSelected((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])} /><span>{item.name}</span></label>)}</section>)}{!pickerItems.length && <p className="empty-hint">没有找到资源。</p>}</div><div className="picker-actions"><button className="glass-button" onClick={() => setPicker(null)}>取消</button><button className="glass-button primary-button" disabled={!pickerSelected.length} onClick={addResources}>确认添加 ({pickerSelected.length})</button></div></div></div>}
  </div>;
}

