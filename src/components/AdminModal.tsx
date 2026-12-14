"use client";

import { useState, type FormEvent } from "react";
import { AdminAiPanel } from "@/components/AdminAiPanel";
import { GlassModal } from "@/components/liquid-glass";
import { computeContributions } from "@/lib/progress";
import type { DivisionId } from "@/lib/types";
import { dateLabel, groupName, type WorkspaceState } from "@/components/workspaces/shared";

export function AdminModal({ open, onClose, state, request, runAction, notify }: { open: boolean; onClose: () => void; state: WorkspaceState; request: <T>(path: string, method: string, body?: unknown) => Promise<T>; runAction: (name: string, payload: Record<string, unknown>) => Promise<unknown>; notify: (message: string) => void }) {
  const [tab, setTab] = useState<"members" | "groups" | "ai" | "audit">("members");
  const [divisionFilter, setDivisionFilter] = useState<DivisionId | "all">("all");
  const [contributionSort, setContributionSort] = useState<"progress" | "knowledge">("progress");
  const [adding, setAdding] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [form, setForm] = useState({ name: "", username: "", group: "wetlab", password: "", studentId: "" });
  const contributions = computeContributions(state);
  const members = state.users.filter((user) => user.role === "member");
  const maxEarned = Math.max(0, ...members.map((user) => contributions[user.id].earnedWeight));
  const visibleMembers = members.filter((user) => divisionFilter === "all" || state.groups.find((group) => group.id === user.group)?.division === divisionFilter).sort((left, right) => {
    const leftContribution = contributions[left.id];
    const rightContribution = contributions[right.id];
    return contributionSort === "progress"
      ? rightContribution.earnedWeight - leftContribution.earnedWeight || rightContribution.knowledgeScore - leftContribution.knowledgeScore
      : rightContribution.knowledgeScore - leftContribution.knowledgeScore || rightContribution.earnedWeight - leftContribution.earnedWeight;
  });
  async function update(id: string, body: Record<string, unknown>) { try { await request("/api/admin/users", "PATCH", { id, ...body }); notify("成员信息已更新"); } catch (error) { notify(error instanceof Error ? error.message : "操作失败"); } }
  async function togglePasswordProtection() {
    setAuthBusy(true);
    try {
      await request("/api/admin/users", "PATCH", { passwordRequired: state.authConfig?.passwordRequired !== true });
      notify("登录密码保护已更新");
    } catch (error) { notify(error instanceof Error ? error.message : "设置失败"); }
    finally { setAuthBusy(false); }
  }
  async function toggleAgentWritePause() {
    setAuthBusy(true);
    try {
      const nextPaused = state.agentBridge?.writePaused !== true;
      await request("/api/agent-bridge", "POST", { action: "toggleWritePause", paused: nextPaused });
      notify(nextPaused ? "已开启熔断：暂停外部 Agent 写入" : "已恢复外部 Agent 正常写入");
    } catch (error) { notify(error instanceof Error ? error.message : "设置失败"); }
    finally { setAuthBusy(false); }
  }
  function add(event: FormEvent) { event.preventDefault(); void (async () => { try { await request("/api/admin/users", "POST", form); setAdding(false); setForm({ name: "", username: "", group: "wetlab", password: "", studentId: "" }); notify("成员已新增"); } catch (error) { notify(error instanceof Error ? error.message : "新增失败"); } })(); }
  return <GlassModal open={open} onClose={onClose} className="manage-modal admin-modal"><div className="modal-heading"><div><span className="section-index">TEAM ADMIN</span><h2>管理与贡献</h2></div><button className="icon-close" onClick={onClose}>×</button></div><div className="profile-tabs"><button className={tab === "members" ? "active" : ""} onClick={() => setTab("members")}>成员名册管理</button><button className={tab === "groups" ? "active" : ""} onClick={() => setTab("groups")}>分组开关与贡献</button><button className={tab === "ai" ? "active" : ""} onClick={() => setTab("ai")}>AI 引擎与用量</button><button className={tab === "audit" ? "active" : ""} onClick={() => setTab("audit")}>审计日志</button></div>
    {tab === "members" && <div className="admin-members"><div className="admin-members-head"><p>团队成员 {state.users.length} 人</p><button className="glass-button" onClick={() => setAdding(!adding)}>+ 新增成员</button></div><button type="button" className={`admin-auth-switch${state.authConfig?.passwordRequired === true ? " enabled" : ""}`} aria-pressed={state.authConfig?.passwordRequired === true} disabled={authBusy} onClick={() => void togglePasswordProtection()}><span className="admin-auth-switch-indicator" />登录密码保护：{state.authConfig?.passwordRequired === true ? "已开启（需验密码）" : "已关闭（免密姓名进入）"}</button><button type="button" className={`admin-auth-switch${state.agentBridge?.writePaused === true ? " enabled" : ""}`} aria-pressed={state.agentBridge?.writePaused === true} disabled={authBusy} onClick={() => void toggleAgentWritePause()}><span className="admin-auth-switch-indicator" />外部 Agent 写入熔断：{state.agentBridge?.writePaused === true ? "已暂停外部写入（仅只读）" : "正常运行（允许带令牌写入）"}</button>{adding && <form className="admin-add-form" onSubmit={add}><input placeholder="姓名" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /><input placeholder="账号" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} required /><select value={form.group} onChange={(event) => setForm({ ...form, group: event.target.value })}>{state.groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select><input type="password" minLength={6} placeholder="初始密码（至少 6 位）" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required /><input placeholder="学号（选填）" value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })} /><button className="profile-primary">创建成员</button></form>}<div className="admin-member-list">{state.users.map((user) => <div className="admin-member-row" key={user.id}><span className="admin-member-avatar" style={{ background: user.color }}>{user.initials}</span><div className="admin-member-name"><strong>{user.name}</strong><small>@{user.username} · {user.studentId || "未填学号"}</small></div><select aria-label={`修改 ${user.name} 分组`} value={user.group ?? ""} onChange={(event) => void update(user.id, { group: event.target.value || null })}><option value="">团队</option>{state.groups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}</select><span className={user.active === false ? "admin-inactive" : "admin-active"}>{user.active === false ? "已停用" : "正常"}</span><button onClick={() => { const password = window.prompt(`为 ${user.name} 设置新密码（至少 6 位）`); if (password) void update(user.id, { resetPassword: password }); }}>重置密码</button><button disabled={user.id === state.currentUser.id && user.active !== false} onClick={() => void update(user.id, { active: user.active === false })}>{user.active === false ? "启用" : "停用"}</button></div>)}</div></div>}
    {tab === "groups" && <div className="admin-groups"><h3>分组开放状态</h3><div className="group-settings">{state.groups.map((group) => <div key={group.id}><span className="group-swatch" style={{ background: group.color }} />{group.name}<button className={group.enabled ? "enabled" : ""} onClick={() => void runAction("toggleGroupFeature", { group: group.id, enabled: !group.enabled })}>{group.enabled ? "已开放" : "已关闭"}</button></div>)}</div>
      <div className="contribution-heading"><h3>成员贡献 <span className="subtle">进度推进与知识沉淀</span></h3><div className="contribution-toolbar"><label>大组筛选<select aria-label="按大组筛选成员贡献" value={divisionFilter} onChange={(event) => setDivisionFilter(event.target.value as DivisionId | "all")}><option value="all">全部</option><option value="wet">湿组</option><option value="dry">干组</option><option value="hp">HP 组</option></select></label><label>排序<select aria-label="成员贡献排序" value={contributionSort} onChange={(event) => setContributionSort(event.target.value as "progress" | "knowledge")}><option value="progress">按进度推进</option><option value="knowledge">按知识沉淀</option></select></label></div></div>
      <div className="contribution-list">{visibleMembers.map((user) => { const contribution = contributions[user.id]; return <article className="contribution-card" key={user.id}><div className="contribution-person"><span className="admin-member-avatar" style={{ background: user.color }}>{user.initials}</span><div><strong>{user.name}</strong><small>{user.group ? groupName(state, user.group) : "团队"}{user.active === false && <span className="admin-inactive"> · 已停用</span>}</small></div></div><div className="contribution-progress"><div className="contribution-progress-label"><strong>+{contribution.overallPercentDelta.toFixed(1)}% <span>总进度</span></strong><small>组内占比 {contribution.divisionSharePercent}%</small></div><div className="contribution-track" role="meter" aria-label={`${user.name}推进全队进度`} aria-valuemin={0} aria-valuemax={maxEarned || 1} aria-valuenow={contribution.earnedWeight}><span style={{ width: `${maxEarned > 0 ? contribution.earnedWeight / maxEarned * 100 : 0}%` }} /></div></div><div className="contribution-details"><span>完成 {contribution.completedTasks}</span><span>进行中 {contribution.activeTasks}</span><span>文档 {contribution.docsCount}</span><span>云盘 {contribution.filesCount}</span><span>项目记录 {contribution.logsCount}</span><strong>沉淀 {contribution.knowledgeScore} 分</strong></div></article>; })}{!visibleMembers.length && <p className="contribution-empty">该大组暂无成员。</p>}</div></div>}
    {tab === "ai" && <AdminAiPanel notify={notify} />}
    {tab === "audit" && <div className="audit-list admin-audit">{state.audits.slice(0, 50).map((audit) => <div key={audit.id}><span className={audit.allowed ? "audit-ok" : "audit-denied"}>{audit.allowed ? "✓" : "!"}</span><strong>{audit.action}</strong><span>{state.users.find((user) => user.id === audit.actorId)?.name ?? "系统"}</span><time>{dateLabel(audit.createdAt)}</time></div>)}</div>}
  </GlassModal>;
}

