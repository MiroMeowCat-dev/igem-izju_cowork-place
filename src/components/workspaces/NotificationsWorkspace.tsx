"use client";

import { WorkspaceHeading } from "@/components/WorkspaceHeading";
import { useEffect, useState } from "react";
import type { DivisionId, GroupId, TeamNotification } from "@/lib/types";
import { DIVISIONS, dateLabel, downloadHref, targetGroupLabel, type WorkspaceProps } from "./shared";

type Tab = "all" | "unread" | "events" | "system";
const tabs: { id: Tab; label: string }[] = [{ id: "all", label: "全部" }, { id: "unread", label: "未读" }, { id: "events", label: "会议与招募" }, { id: "system", label: "系统动态" }];
const categoryNames: Record<NonNullable<TeamNotification["category"]>, string> = { announcement: "公告", meeting: "会议", recruit: "招募", urgent: "紧急", system: "系统" };
const responseChoices = (category: TeamNotification["category"]) => category === "meeting" ? [{ value: "参加", label: "✓ 准时参加" }, { value: "请假", label: "请假" }] : category === "recruit" ? [{ value: "已报名", label: "✓ 一键报名" }, { value: "这次没空", label: "这次没空" }] : category === "system" ? [] : [{ value: "已知晓", label: "✓ 已知晓" }];

export function NotificationsWorkspace({ state, actorId, request, runAction, openDoc, openModule, notify }: WorkspaceProps) {
  const [tab, setTab] = useState<Tab>("all");
  const [composeOpen, setComposeOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<Exclude<NonNullable<TeamNotification["category"]>, "system">>("announcement");
  const [targetGroup, setTargetGroup] = useState<GroupId | DivisionId | "all">("all");
  const [linkedType, setLinkedType] = useState<"" | NonNullable<TeamNotification["linkedType"]>>("");
  const [linkedId, setLinkedId] = useState("");
  const [today, setToday] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setToday(new Date().toISOString().slice(0, 10)); }, []);
  const actorDivision = state.groups.find((group) => group.id === state.currentUser.group)?.division;
  const inbox = state.notifications.filter((item) => item.targetGroup === "all" || item.targetGroup === state.currentUser.group || item.targetGroup === actorDivision || state.currentUser.role === "admin");
  const unread = inbox.filter((item) => !item.readBy.includes(actorId));
  const visible = inbox.filter((item) => tab === "all" || (tab === "unread" && !item.readBy.includes(actorId)) || (tab === "events" && (item.category === "meeting" || item.category === "recruit")) || (tab === "system" && item.category === "system"));
  const linkedItems = linkedType === "doc" ? state.docs.map((item) => ({ id: item.id, name: item.title })) : linkedType === "file" ? state.files.map((item) => ({ id: item.id, name: item.name })) : linkedType === "canvas" ? state.canvasNodes.map((item) => ({ id: item.id, name: item.data.title })) : linkedType === "task" ? state.tasks.map((item) => ({ id: item.id, name: item.title })) : linkedType === "calendar" ? state.calendarEvents.filter(e=>e.kind!=="log").map((item) => ({ id: item.id, name: item.title })) : [];
  const pendingNodes = state.canvasNodes.filter((node) => node.data.status === "pending_review");
  const upcomingTasks = today ? state.tasks.filter((task) => task.status !== "done" && task.dueDate && task.dueDate >= today && (Date.parse(`${task.dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000 <= 7 && (state.currentUser.role === "admin" || task.assigneeIds.includes(actorId))) : [];

  const openLink = (item: TeamNotification) => {
    if (item.linkedType === "doc" && item.linkedId) openDoc(item.linkedId);
    else if (item.linkedType === "file" && item.linkedId) window.location.href = downloadHref(item.linkedId);
    else if (item.linkedType === "canvas") { if (item.linkedId) sessionStorage.setItem("canvas:focus-node", item.linkedId); openModule("canvas"); }
    else if (item.linkedType === "task") openModule("table");
    else if (item.linkedType === "calendar") openModule("calendar");
  };
  const send = async () => {
    if (!title.trim() || !body.trim()) return;
    setBusy(true);
    try { await request("/api/notifications", "POST", { title, body, category, targetGroup, ...(linkedType && linkedId ? { linkedType, linkedId } : {}) }); setTitle(""); setBody(""); setLinkedType(""); setLinkedId(""); setComposeOpen(false); notify("通知已发送"); }
    catch (error) { notify(error instanceof Error ? error.message : "发送失败"); }
    finally { setBusy(false); }
  };
  const markRead = async (id: string) => { try { await request("/api/notifications", "PATCH", { id }); } catch (error) { notify(error instanceof Error ? error.message : "操作失败"); } };
  const markAllRead = async () => { try { await request("/api/notifications", "PATCH", { markAllRead: true }); notify("全部通知已标为已读"); } catch (error) { notify(error instanceof Error ? error.message : "操作失败"); } };
  const respond = async (item: TeamNotification, response: string) => {
    setBusy(true);
    try {
      if (item.category === "recruit" && response === "已报名" && item.linkedType === "task") {
        const task = state.tasks.find((entry) => entry.id === item.linkedId);
        if (!task) throw new Error("关联任务已不存在");
        if (!task.assigneeIds.includes(actorId)) {
          const result = await runAction("claimTask", { taskId: task.id });
          if (!result) return;
        }
      }
      await request("/api/notifications", "PATCH", { id: item.id, response });
      notify("回执已记录");
    } catch (error) { notify(error instanceof Error ? error.message : "回执失败"); }
    finally { setBusy(false); }
  };
  const trigger = async () => {
    setBusy(true);
    try { const result = await request<{ mode: string }>("/api/muse/trigger", "POST"); notify(result.mode === "ai" ? "AI 巡检建议已生成" : "巡检建议已生成"); }
    catch (error) { notify(error instanceof Error ? error.message : "巡检失败"); }
    finally { setBusy(false); }
  };
  const setMuse = async (messageId: string, status: "approved" | "ignored" | "undone") => { const result = await runAction("setMuseStatus", { messageId, status }); if (result) notify(status === "approved" ? "任务已建立" : status === "undone" ? "任务已撤销" : "建议已忽略"); };

  return <div className="module-content"><div className="module-heading"><div><WorkspaceHeading page="notifications"/><p>在这里查看通知、确认参会和报名任务。</p></div><span className="module-counter">{unread.length} 条未读</span></div>
    <div className="notification-layout"><section className="notice-section glass-surface"><div className="notice-heading"><h2>收件箱 <span>{inbox.length}</span></h2><div className="row-actions"><button onClick={markAllRead} disabled={!unread.length}>✓ 一键全部已读</button><button className="glass-button primary-button" onClick={() => setComposeOpen(true)}>＋ 发通知</button></div></div>
      <div className="notice-tabs" role="tablist" aria-label="通知分类">{tabs.map((entry) => <button key={entry.id} role="tab" aria-selected={tab === entry.id} className={tab === entry.id ? "active" : ""} onClick={() => setTab(entry.id)}>{entry.label}</button>)}</div>
      {visible.map((item) => { const responders = Object.entries(item.responses ?? {}); return <article key={item.id} className={`notice-item ${item.readBy.includes(actorId) ? "read" : "unread"}`}><div><span className="notice-indicator" /><strong>{item.title}</strong><span className={`notice-category ${item.category ?? "announcement"}`}>{categoryNames[item.category ?? "announcement"]}</span><small>{dateLabel(item.createdAt)} · {targetGroupLabel(state, item.targetGroup)}</small></div><p>{item.body}</p><div className="notice-responses">已回执 {responders.length} 人{responders.length > 0 && ` · ${responders.map(([id, value]) => `${state.users.find((user) => user.id === id)?.name ?? id}：${value}`).join("、")}`}</div><div className="row-actions">{responseChoices(item.category).map((choice) => <button key={choice.value} disabled={busy} className={item.responses?.[actorId] === choice.value ? "response-active" : ""} onClick={() => respond(item, choice.value)}>{choice.label}</button>)}{item.linkedType && <button onClick={() => openLink(item)}>{item.linkedType === "file" ? "下载关联文件 ↓" : "查看关联内容 ↗"}</button>}{!item.readBy.includes(actorId) && <button onClick={() => markRead(item.id)}>标为已读</button>}</div></article>; })}{!visible.length && <p className="empty-state">这一类暂无通知。</p>}</section>
      <aside className="notice-summary glass-surface"><h2>待我处理摘要</h2><div className="notice-summary-count"><strong>{unread.length}</strong><span>我的未读通知</span></div><div className="notice-summary-count"><strong>{pendingNodes.length}</strong><span>待审核画布节点</span></div>{pendingNodes.map((node) => <button key={node.id} onClick={() => openLink({ linkedType: "canvas", linkedId: node.id } as TeamNotification)}>{node.data.title} ↗</button>)}<div className="notice-summary-count"><strong>{upcomingTasks.length}</strong><span>未来 7 天到期的任务</span></div>{upcomingTasks.map((task) => <button key={task.id} onClick={() => openModule("table")}>{task.dueDate} · {task.title} ↗</button>)}<details className="muse-fold"><summary>✳ Lab Muse 巡检入口 · {state.messages.filter((item) => item.status === "pending").length} 项待确认</summary><button className="glass-button muse-trigger" disabled={busy} onClick={trigger}>⚡ 触发 AI 巡检</button>{state.messages.filter((item) => item.status === "pending").map((item) => <article key={item.id} className="approval-card"><h3>{item.title}</h3><p>{item.body}</p><div className="approval-buttons">{state.currentUser.role === "admin" && item.action?.type === "createTask" && <button className="approve" onClick={() => setMuse(item.id, "approved")}>✓ 批准建任务</button>}<button onClick={() => setMuse(item.id, "ignored")}>忽略</button></div></article>)}</details></aside></div>
    {composeOpen && <div className="modal-scrim" onClick={() => setComposeOpen(false)}><div className="glass-modal notice-compose" role="dialog" aria-modal="true" aria-label="发送通知" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><h2>发送团队通知</h2><button className="icon-close" onClick={() => setComposeOpen(false)}>×</button></div><div className="form-grid"><label>通知类型<select value={category} onChange={(event) => setCategory(event.target.value as typeof category)}><option value="announcement">公告</option><option value="meeting">会议</option><option value="recruit">招募</option><option value="urgent">紧急</option></select></label><label>发送范围<select value={targetGroup} onChange={(event) => setTargetGroup(event.target.value as typeof targetGroup)}><option value="all">全员</option>{DIVISIONS.map((division) => <optgroup key={division.id} label={division.name}><option value={division.id}>{division.name}（全部）</option>{state.groups.filter((group) => group.division === division.id).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</optgroup>)}</select></label><label>关联内容<select value={linkedType} onChange={(event) => { setLinkedType(event.target.value as typeof linkedType); setLinkedId(""); }}><option value="">无</option><option value="doc">共享文档</option><option value="file">云盘文件</option><option value="canvas">画布里程碑</option><option value="task">任务</option><option value="calendar">共享日程</option></select></label>{linkedType && <label>选择对象<select value={linkedId} onChange={(event) => setLinkedId(event.target.value)}><option value="">请选择</option>{linkedItems.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}</div><label className="field-label">标题<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><label className="field-label">内容<textarea rows={5} value={body} onChange={(event) => setBody(event.target.value)} /></label><div className="modal-footer"><button className="glass-button primary-button" disabled={busy || !title.trim() || !body.trim() || (Boolean(linkedType) && !linkedId)} onClick={send}>发送通知 →</button></div></div></div>}
  </div>;
}

