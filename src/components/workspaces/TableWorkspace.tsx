"use client";

import { WorkspaceHeading } from "@/components/WorkspaceHeading";
import { useMemo, useState } from "react";
import { flexRender, getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import type { GroupId, Task } from "@/lib/types";
import { DIVISIONS, groupFullName, groupName, matchesGroupFilter, type WorkspaceProps } from "./shared";

const priorityOptions: { value: Task["priority"]; label: string; badge: string }[] = [
  { value: "high", label: "高重要度（权重 ×3）", badge: "高 ×3" },
  { value: "normal", label: "常规重要度（权重 ×2）", badge: "中 ×2" },
  { value: "low", label: "低重要度（权重 ×1）", badge: "低 ×1" },
];
const priorityBadge = (task: Task) => <span className={`task-importance ${task.priority}`}>{priorityOptions.find((option) => option.value === task.priority)?.badge ?? "中 ×2"}</span>;

export function TableWorkspace({ state, actorId, runAction, notify }: WorkspaceProps) {
  const [view, setView] = useState<"table" | "board">("table");
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("all");
  const [status, setStatus] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [capacity, setCapacity] = useState(1);
  const [newGroup, setNewGroup] = useState<GroupId>(state.currentUser.group ?? "wetlab");
  const [newPriority, setNewPriority] = useState<Task["priority"]>("normal");
  const [canvasNodeId, setCanvasNodeId] = useState("");
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editGroup, setEditGroup] = useState<GroupId>("wetlab");
  const [editDueDate, setEditDueDate] = useState("");
  const [editCapacity, setEditCapacity] = useState(1);
  const [editPriority, setEditPriority] = useState<Task["priority"]>("normal");
  const [editCanvasNodeId, setEditCanvasNodeId] = useState("");
  const [busy, setBusy] = useState(false);
  const milestoneTitle = (taskId: string) => state.canvasNodes.find((n) => (n.data.linkedTaskIds ?? (n.data.linkedTaskId ? [n.data.linkedTaskId] : [])).includes(taskId))?.data.title ?? "—";
  const linkedNodeId = (taskId: string) => state.canvasNodes.find((node) => (node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : [])).includes(taskId))?.id ?? "";
  const startEdit = (task: Task) => { setEditingTask(task); setEditTitle(task.title); setEditDescription(task.description); setEditGroup(task.group); setEditDueDate(task.dueDate ?? ""); setEditCapacity(task.capacity); setEditPriority(task.priority); setEditCanvasNodeId(linkedNodeId(task.id)); };
  const saveEdit = async () => {
    if (!editingTask || !editTitle.trim()) return;
    const result = await runAction("updateTask", { taskId: editingTask.id, title: editTitle, description: editDescription, group: editGroup, dueDate: editDueDate, capacity: editCapacity, priority: editPriority, canvasNodeId: editCanvasNodeId });
    if (result) { setEditingTask(null); notify("任务已更新"); }
  };
  const deleteTask = async (task: Task) => {
    if (!window.confirm(`删除任务「${task.title}」？`)) return;
    const result = await runAction("deleteTask", { taskId: task.id });
    if (result) { setSelectedIds((current) => current.filter((id) => id !== task.id)); notify("任务已删除"); }
  };
  const adminActions = (task: Task) => state.currentUser.role === "admin" && <><button className="text-button" onClick={() => startEdit(task)}>编辑</button><button className="text-button danger-text" onClick={() => deleteTask(task)}>删除</button></>;
  const data = useMemo(() => state.tasks.filter((task) => matchesGroupFilter(state, task.group, group) && (status === "all" || task.status === status)), [state, group, status]);
  const toggle = (id: string) => setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const claim = async (task: Task) => {
    const result = await runAction<{ claimed: boolean }>("claimTask", { taskId: task.id });
    if (result) notify(result.claimed ? "已认领任务" : "已取消认领");
  };
  const changeStatus = async (task: Task) => {
    const nextStatus = task.status === "done" ? "open" : "done";
    const result = await runAction("toggleTaskStatus", { taskId: task.id, status: nextStatus });
    if (result) notify(nextStatus === "done" ? "任务已标记完成" : "任务已重新打开");
  };
  const statusButton = (task: Task) => <button className="text-button" disabled={busy || (state.currentUser.role !== "admin" && !task.assigneeIds.includes(actorId))} onClick={() => changeStatus(task)}>{task.status === "done" ? "重新打开" : "✓ 标记完成"}</button>;
  const renderClaimers = (task: Task) => {
    const claimers = task.assigneeIds.map((id) => state.users.find((user) => user.id === id)).filter((user): user is NonNullable<typeof user> => Boolean(user));
    const full = task.assigneeIds.length >= task.capacity;
    return <div className="claimer-list">
      {claimers.length > 0 ? claimers.map((user) => {
        const isMe = user.id === actorId;
        return <span key={user.id} className={`claimer-chip ${isMe ? "is-me" : ""}`} title={`${user.name}${user.group ? " · " + groupName(state, user.group) : ""}`}>
          <i className="claimer-dot" style={{ background: user.color }}>{user.initials}</i>
          <span>{user.name}</span>
          {isMe && <em className="claimer-me">我</em>}
        </span>;
      }) : <span className="claimer-empty">待认领</span>}
      <span className={`claimer-cap mono ${full ? "full" : ""}`}>{task.assigneeIds.length}/{task.capacity}</span>
    </div>;
  };
  const columns = useMemo<ColumnDef<Task>[]>(() => [
    { id: "select", header: () => <input type="checkbox" aria-label="选择全部可见任务" checked={data.length > 0 && data.every((task) => selectedIds.includes(task.id))} onChange={() => setSelectedIds(data.every((task) => selectedIds.includes(task.id)) ? selectedIds.filter((id) => !data.some((task) => task.id === id)) : [...new Set([...selectedIds, ...data.map((task) => task.id)])])} />, cell: ({ row }) => <input type="checkbox" aria-label={`选择 ${row.original.title}`} checked={selectedIds.includes(row.original.id)} onChange={() => toggle(row.original.id)} /> },
    { accessorKey: "title", header: "任务", cell: ({ row }) => <div className="task-cell"><strong>{row.original.title}</strong>{priorityBadge(row.original)}<small>{row.original.description}</small></div> },
    { accessorKey: "group", header: "分组", cell: ({ row }) => groupFullName(state, row.original.group) },
    { id: "milestone", header: "所属里程碑", cell: ({ row }) => milestoneTitle(row.original.id) },
    { accessorKey: "dueDate", header: "截止日期", cell: ({ row }) => row.original.dueDate || "—" },
    { accessorKey: "status", header: "状态", cell: ({ row }) => <span className={`table-status ${row.original.status}`}>{row.original.status === "done" ? "已完成" : "进行中"}</span> },
    { id: "assignees", header: "认领人", cell: ({ row }) => renderClaimers(row.original) },
    { id: "action", header: "操作", cell: ({ row }) => { const task = row.original; const claimed = task.assigneeIds.includes(actorId); return <div className="task-table-actions"><button className={`text-button ${claimed ? "claimed-action" : ""}`} disabled={busy || task.status === "done" || (state.currentUser.role !== "admin" && state.currentUser.group !== task.group) || (!claimed && task.assigneeIds.length >= task.capacity)} onClick={() => claim(task)}>{claimed ? "✓ 取消认领" : task.assigneeIds.length >= task.capacity ? "已满员" : "认领"}</button>{statusButton(task)}{adminActions(task)}</div>; } },
  ], [data, selectedIds, state, actorId, busy]);
  const table = useReactTable({ data, columns, state: { globalFilter: search }, onGlobalFilterChange: setSearch, globalFilterFn: (row, _columnId, value: string) => `${row.original.title} ${row.original.description} ${groupName(state, row.original.group)}`.toLowerCase().includes(value.toLowerCase()), getCoreRowModel: getCoreRowModel(), getFilteredRowModel: getFilteredRowModel() });
  const visible = table.getRowModel().rows.map((row) => row.original);
  const selected = state.tasks.filter((task) => selectedIds.includes(task.id));
  const summarize = async () => { const result = await runAction<{ summary: string }>("summarizeItems", { ids: selected.map((task) => task.id) }); if (result) notify(result.summary); };
  const dispatch = async () => {
    setBusy(true);
    try {
      for (const target of [...new Set(selected.map((task) => task.group))]) {
        const items = selected.filter((task) => task.group === target);
        const result = await runAction("dispatchNotification", { group: target, message: `请关注：${items.map((task) => task.title).join("、")}` });
        if (!result) return;
      }
      notify("已按分组发送通知"); setSelectedIds([]);
    } finally { setBusy(false); }
  };
  const create = async () => {
    if (!title.trim()) return;
    const result = await runAction("createTask", { title, description, group: newGroup, priority: newPriority, dueDate, capacity, ...(canvasNodeId ? { canvasNodeId } : {}) });
    if (result) { setTitle(""); setDescription(""); setDueDate(""); setCapacity(1); setNewPriority("normal"); setCanvasNodeId(""); setCreating(false); notify("任务已创建"); }
  };
  return <div className="module-content"><div className="module-heading"><div><WorkspaceHeading page="table"/><p>筛选、认领和编排各组下一步工作。</p></div>{state.currentUser.role === "admin" && <button className="glass-button primary-button" onClick={() => setCreating((value) => !value)}>＋ 新建任务</button>}</div>
    {creating && <div className="inline-form glass-surface"><input placeholder="任务标题" value={title} onChange={(event) => setTitle(event.target.value)} /><input placeholder="任务说明" value={description} onChange={(event) => setDescription(event.target.value)} /><select value={newGroup} onChange={(event) => setNewGroup(event.target.value as GroupId)}>{state.groups.map((item) => <option key={item.id} value={item.id}>{groupFullName(state, item.id)}</option>)}</select><select aria-label="任务重要度" value={newPriority} onChange={(event) => setNewPriority(event.target.value as Task["priority"])}>{priorityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><label>截止日期<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label><label>所需人数<input type="number" min={1} max={20} value={capacity} onChange={(event) => setCapacity(Number(event.target.value))} /></label><select value={canvasNodeId} onChange={(event) => setCanvasNodeId(event.target.value)}><option value="">不关联画布节点</option>{state.canvasNodes.map((node) => <option key={node.id} value={node.id}>{node.data.title}</option>)}</select><button className="glass-button primary-button" disabled={!title.trim() || capacity < 1 || capacity > 20} onClick={create}>创建</button></div>}
    <div className="table-toolbar"><div className="segmented"><button className={view === "table" ? "active" : ""} onClick={() => setView("table")}>多维表格视图</button><button className={view === "board" ? "active" : ""} onClick={() => setView("board")}>分组看板视图</button></div><input aria-label="搜索任务" placeholder="搜索任务…" value={search} onChange={(event) => setSearch(event.target.value)} /><select aria-label="按分组筛选" value={group} onChange={(event) => setGroup(event.target.value)}><option value="all">全部大组与小组</option>{DIVISIONS.map((div) => { const subs = state.groups.filter((item) => item.division === div.id); return <optgroup key={div.id} label={div.name}>{subs.length > 1 && <option value={`div:${div.id}`}>{div.name}（全部）</option>}{subs.map((item) => <option key={item.id} value={item.id}>{subs.length > 1 ? `${div.name} · ${item.name}` : `${div.name}（${item.name}）`}</option>)}</optgroup>; })}</select><select aria-label="按状态筛选" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">全部状态</option><option value="open">进行中</option><option value="done">已完成</option></select></div>
    {selected.length > 0 && <div className="selection-bar"><span>已选 {selected.length} 项</span><button onClick={summarize}>✨ 一键总结</button><button onClick={dispatch} disabled={busy}>📣 发分组通知</button><button onClick={() => setSelectedIds([])}>清除</button></div>}
    {view === "table" ? <div className="data-table-wrap"><table className="data-table"><thead>{table.getHeaderGroups().map((headerGroup) => <tr key={headerGroup.id}>{headerGroup.headers.map((header) => <th key={header.id}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getVisibleCells().map((cell) => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table>{!visible.length && <p className="empty-state">没有匹配的任务。</p>}</div> : <div className="kanban-board">{state.groups.filter((item) => matchesGroupFilter(state, item.id, group)).map((item) => <section key={item.id} className="kanban-column"><h3><i style={{ background: item.color }} />{groupFullName(state, item.id)}<span>{visible.filter((task) => task.group === item.id).length}</span></h3>{visible.filter((task) => task.group === item.id).map((task) => <article key={task.id} className="kanban-card"><label><input type="checkbox" checked={selectedIds.includes(task.id)} onChange={() => toggle(task.id)} />{task.title}</label><p>{task.description}</p><div className="kanban-meta">{priorityBadge(task)}<small>截止日期：{task.dueDate || "—"}</small></div><div className="kanban-claimers">{renderClaimers(task)}</div><div><span>{milestoneTitle(task.id)}</span><div className="task-table-actions"><button className={`text-button ${task.assigneeIds.includes(actorId) ? "claimed-action" : ""}`} disabled={busy || task.status === "done" || (state.currentUser.role !== "admin" && state.currentUser.group !== task.group) || (!task.assigneeIds.includes(actorId) && task.assigneeIds.length >= task.capacity)} onClick={() => claim(task)}>{task.assigneeIds.includes(actorId) ? "✓ 取消认领" : task.assigneeIds.length >= task.capacity ? "已满员" : "认领"}</button>{statusButton(task)}{adminActions(task)}</div></div></article>)}</section>)}</div>}
    {editingTask && <div className="modal-scrim" onClick={() => setEditingTask(null)}><div className="glass-modal" role="dialog" aria-modal="true" aria-label="编辑任务" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><h2>编辑任务</h2><button className="icon-close" onClick={() => setEditingTask(null)}>×</button></div><div className="form-grid"><label>标题<input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></label><label>分组<select value={editGroup} onChange={(event) => setEditGroup(event.target.value as GroupId)}>{state.groups.map((item) => <option key={item.id} value={item.id}>{groupFullName(state, item.id)}</option>)}</select></label><label>截止日期<input type="date" value={editDueDate} onChange={(event) => setEditDueDate(event.target.value)} /></label><label>所需人数<input type="number" min={Math.max(1, editingTask.assigneeIds.length)} max={20} value={editCapacity} onChange={(event) => setEditCapacity(Number(event.target.value))} /></label><label>重要度<select value={editPriority} onChange={(event) => setEditPriority(event.target.value as Task["priority"])}>{priorityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label>画布节点<select value={editCanvasNodeId} onChange={(event) => setEditCanvasNodeId(event.target.value)}><option value="">不关联</option>{state.canvasNodes.map((node) => <option key={node.id} value={node.id}>{node.data.title}</option>)}</select></label></div><label className="field-label">说明<textarea rows={3} value={editDescription} onChange={(event) => setEditDescription(event.target.value)} /></label><div className="modal-footer"><button className="glass-button" onClick={() => setEditingTask(null)}>取消</button><button className="glass-button primary-button" disabled={!editTitle.trim() || editCapacity < Math.max(1, editingTask.assigneeIds.length) || editCapacity > 20} onClick={saveEdit}>保存修改</button></div></div></div>}
  </div>;
}

