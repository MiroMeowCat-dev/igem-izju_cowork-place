"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AgentConnectPanel } from "@/components/AgentConnectPanel";
import { GlassModal } from "@/components/liquid-glass";
import { groupFullName, type WorkspaceState } from "@/components/workspaces/shared";

export function ProfileModal({ open, onClose, state, request, onLogout, notify }: { open: boolean; onClose: () => void; state: WorkspaceState; request: <T>(path: string, method: string, body?: unknown) => Promise<T>; onLogout: () => Promise<void>; notify: (message: string) => void }) {
  const user = state.currentUser;
  const [tab, setTab] = useState<"profile" | "security" | "tokens">("profile");
  const [form, setForm] = useState({ name: user.name, studentId: user.studentId ?? "", contact: user.contact ?? "", skills: (user.skills ?? []).join(", "), bio: user.bio ?? "", color: user.color });
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm({ name: user.name, studentId: user.studentId ?? "", contact: user.contact ?? "", skills: (user.skills ?? []).join(", "), bio: user.bio ?? "", color: user.color }); }, [user]);

  async function perform(operation: () => Promise<void>) { setBusy(true); try { await operation(); } catch (error) { notify(error instanceof Error ? error.message : "操作失败"); } finally { setBusy(false); } }
  function saveProfile(event: FormEvent) { event.preventDefault(); void perform(async () => { await request("/api/profile", "PATCH", { ...form, skills: form.skills.split(/[,，\n]+/).map((item) => item.trim()).filter(Boolean) }); notify("个人资料已保存"); }); }
  function changePassword(event: FormEvent) { event.preventDefault(); void perform(async () => { await request("/api/profile", "PATCH", { currentPassword, newPassword }); setCurrentPassword(""); setNewPassword(""); notify("密码已更新"); }); }

  return <GlassModal open={open} onClose={onClose} className="profile-modal"><div className="modal-heading"><div><span className="section-index">MY ACCOUNT</span><h2>我的个人空间</h2></div><button className="icon-close" onClick={onClose}>×</button></div><div className="profile-tabs"><button className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")}>个人资料</button><button className={tab === "security" ? "active" : ""} onClick={() => setTab("security")}>账号安全</button><button className={tab === "tokens" ? "active" : ""} onClick={() => setTab("tokens")}>连接我的 AI</button></div>
    {tab === "profile" && <form className="profile-form" onSubmit={saveProfile}><div className="profile-avatar-row"><label className="profile-avatar-upload" title="点击更换头像">{user.avatarUrl ? <img src={user.avatarUrl} alt="我的头像" /> : <span style={{ background: user.color }}>{user.initials}</span>}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const data = new FormData(); data.append("file", file); void perform(async () => { await request("/api/profile/avatar", "POST", data); notify("头像已更新"); }); event.target.value = ""; }} /></label><div><strong>{user.name}</strong><small>点击头像上传图片 · 最多 3MB</small></div></div><div className="profile-form-grid"><label>姓名<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label><label>学号<input value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })} /></label><label>联系方式<input value={form.contact} onChange={(event) => setForm({ ...form, contact: event.target.value })} /></label><label>主题颜色<input type="color" value={form.color} onChange={(event) => setForm({ ...form, color: event.target.value })} /></label></div><label>擅长技能 <small>用逗号或回车分隔</small><input value={form.skills} onChange={(event) => setForm({ ...form, skills: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); setForm({ ...form, skills: `${form.skills.trim()}, ` }); } }} placeholder="建模, Python, 设计" /></label><label>个人简介<textarea value={form.bio} onChange={(event) => setForm({ ...form, bio: event.target.value })} rows={3} /></label><div className="profile-group">所属分组：{user.group ? groupFullName(state, user.group) : "团队管理员"}</div><button className="profile-primary" disabled={busy}>保存资料</button></form>}
    {tab === "security" && <div className="profile-form"><form onSubmit={changePassword}><label>当前密码<input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></label><label>新密码<input type="password" autoComplete="new-password" minLength={6} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></label><button className="profile-primary" disabled={busy}>修改密码</button></form><button className="profile-logout" onClick={() => void onLogout()}>退出登录</button></div>}
    {tab === "tokens" && <AgentConnectPanel notify={notify} />}
  </GlassModal>;
}
