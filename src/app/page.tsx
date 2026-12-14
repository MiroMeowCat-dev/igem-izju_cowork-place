"use client";

import { Command } from "cmdk";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";

import { AdminModal } from "@/components/AdminModal";
import { DotCompanion, AccountSettings } from "@/components/DotCompanion";
import { LoginView, type DemoAccount } from "@/components/LoginView";
import { orbitModules, OrbitalHub } from "@/components/OrbitalHub";
import "./orbit.css";
import "./atelier.css";
import "./typography.css";
import { ButterflyEntrance } from "@/components/ButterflyEntrance";
import { ProfileModal } from "@/components/ProfileModal";
import { ProgressWorkspace } from "@/components/workspaces/ProgressWorkspace";
import { CalendarWorkspace } from "@/components/workspaces/CalendarWorkspace";
import { CanvasWorkspace } from "@/components/workspaces/CanvasWorkspace";
import { DocsWorkspace } from "@/components/workspaces/DocsWorkspace";
import { DriveWorkspace } from "@/components/workspaces/DriveWorkspace";
import { NotificationsWorkspace } from "@/components/workspaces/NotificationsWorkspace";
import { TableWorkspace } from "@/components/workspaces/TableWorkspace";
import type { ModuleId, WorkspaceProps, WorkspaceState } from "@/components/workspaces/shared";

const spring = { type: "spring" as const, stiffness: 260, damping: 28 };
const searchModules: { id: ModuleId; name: string }[] = [{ id: "personal", name: "个人工作台" }, ...orbitModules];

export default function Home() {
  const reduced = useReducedMotion();
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [auth, setAuth] = useState<{ demoMode: boolean; demoAccounts: DemoAccount[]; passwordRequired: boolean } | null>(null);
  const [intro, setIntro] = useState<typeof auth>(null);
  const finishIntro = useCallback(() => setIntro(null), []);
  const [active, setActive] = useState<ModuleId>("personal");
  useEffect(() => { window.scrollTo(0,0); }, [active]);
  const [requestedDocId, setRequestedDocId] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const notify = useCallback((message: string) => setNotice(message), []);
  const refresh = useCallback(async () => {
    const response = await fetch("/api/workspace", { cache: "no-store" });
    const data = await response.json();
    if (response.status === 401) { setState(null); setAuth({ demoMode: data.demoMode === true, demoAccounts: data.demoAccounts ?? [], passwordRequired: data.passwordRequired === true }); return; }
    if (!response.ok) throw new Error(data.error ?? "工作区加载失败");
    setState(data as WorkspaceState); setAuth(null);
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => { refresh().catch((error) => notify(error.message)); }, 0); return () => window.clearTimeout(timer); }, [refresh, notify]);
  useEffect(() => { if (!state?.currentUser.id) return; const source = new EventSource("/api/events"); source.addEventListener("change", () => { refresh().catch(() => undefined); }); return () => source.close(); }, [refresh, state?.currentUser.id]);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setSearchOpen((value) => !value); }
      if (!event.defaultPrevented && event.key === "Escape" && active !== "personal" && !searchOpen && !profileOpen && !manageOpen) setActive("personal");
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [active, searchOpen, profileOpen, manageOpen]);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(""), 5000); return () => window.clearTimeout(timer); }, [notice]);

  const request: WorkspaceProps["request"] = async <T,>(path: string, method: string, body?: unknown): Promise<T> => {
    const response = await fetch(path, { method, headers: body instanceof FormData ? {} : { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "请求失败");
    await refresh(); return result as T;
  };
  const runAction: WorkspaceProps["runAction"] = async <T,>(name: string, payload: Record<string, unknown>): Promise<T | null> => {
    try { const result = await request<{ result: T }>("/api/actions", "POST", { action: name, payload }); return result.result; }
    catch (error) { notify(error instanceof Error ? error.message : "操作失败"); return null; }
  };
  const openModule = (module: ModuleId) => { setActive(module); setSearchOpen(false); };
  const openDoc = (id: string) => { setRequestedDocId(id); openModule("docs"); };
  const actorId = state?.currentUser.id ?? "";
  const props: WorkspaceProps | null = state ? { state, actorId, request, runAction, openDoc, openModule, notify } : null;
  const enabled = !state?.currentUser.group || state.groups.find((group) => group.id === state.currentUser.group)?.enabled;
  const logout = async () => { await fetch("/api/auth/logout", { method: "POST" }); setProfileOpen(false); setManageOpen(false); setActive("personal"); setState(null); await refresh(); };

  const account = auth ?? intro;
  const login = account && <LoginView {...account} onLogin={async () => {
    setActive("personal");
    if (!reduced) setIntro(auth);
    try { await refresh(); } catch (error) { finishIntro(); throw error; }
  }} />;
  const entrance = account && !reduced && <ButterflyEntrance flying={!!(intro && state)} finish={finishIntro} />;
  if (!state || !props) return <>{login ?? <div className="orbit-loading">正在加载团队空间…</div>}{entrance}</>;

  return <>{login}
    {entrance}
    <div inert={!!intro} className={`spatial-shell${active !== "personal" ? " spatial-focused" : ""}${active === "canvas" ? " canvas-immersive" : ""}`}>
    <OrbitalHub {...props} focused={active !== "personal"} active={active}
      onSearch={() => setSearchOpen(true)} />
    <DotCompanion key={actorId} room={active} arriving={!!intro} {...props}/>
    <AccountSettings state={state} onProfile={() => setProfileOpen(true)} onAdmin={() => setManageOpen(true)}  onLogout={logout} />
    <AnimatePresence initial={false}>
      {active !== "personal" && <motion.div key="module" className="spatial-module-layer"
        initial={{opacity:0}} animate={{opacity:1,transition:{duration:reduced ? 0 : .16}}}
        exit={{opacity:0,transition:{duration:reduced ? 0 : .1}}}>
          <motion.main key={active} initial={{opacity:0,y:reduced ? 0 : 10}} animate={{opacity:1,y:0}} className={`spatial-module-content module-${active}`} transition={spring}>
            {!enabled && <div className="disabled-banner">当前分组功能已暂停，请联系管理员。</div>}
            {active === "canvas" && <CanvasWorkspace {...props} />}
              {active === "docs" && <DocsWorkspace {...props} requestedDocId={requestedDocId} />}
            {active === "table" && <TableWorkspace {...props} />}
            {active === "drive" && <DriveWorkspace {...props} />}
            {active === "journal" && <ProgressWorkspace {...props} />}
            {active === "calendar" && <CalendarWorkspace {...props} />}
            {active === "notifications" && <NotificationsWorkspace {...props} />}
          </motion.main>
        </motion.div>}
    </AnimatePresence>
    {notice && <div className="toast" role="status">{notice}</div>}
    <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} state={state} request={request} notify={notify} onLogout={logout} />
    <AdminModal open={manageOpen && state.currentUser.role === "admin"} onClose={() => setManageOpen(false)} state={state} request={request} runAction={runAction} notify={notify} />
    <Command.Dialog open={searchOpen} onOpenChange={setSearchOpen} label="全局搜索" className="command-dialog"><Command.Input placeholder="搜索文档、任务、文件、画布节点…" /><Command.List><Command.Empty>没有找到匹配项</Command.Empty><Command.Group heading="工作区">{searchModules.map((item) => <Command.Item key={item.id} value={item.name} onSelect={() => openModule(item.id)}>{item.name}</Command.Item>)}</Command.Group><Command.Group heading="共享文档">{state.docs.map((doc) => <Command.Item key={doc.id} value={`文档 ${doc.title}`} onSelect={() => openDoc(doc.id)}>{doc.title}</Command.Item>)}</Command.Group><Command.Group heading="画布节点">{state.canvasNodes.map((node) => <Command.Item key={node.id} value={`节点 ${node.data.title}`} onSelect={() => openModule("canvas")}>{node.data.title}</Command.Item>)}</Command.Group><Command.Group heading="任务">{state.tasks.map((task) => <Command.Item key={task.id} value={`任务 ${task.title}`} onSelect={() => openModule("table")}>{task.title}</Command.Item>)}</Command.Group><Command.Group heading="云盘文件">{state.files.map((file) => <Command.Item key={file.id} value={`文件 ${file.name}`} onSelect={() => { setSearchOpen(false); window.location.href = `/api/drive/${encodeURIComponent(file.id)}/download`; }}>{file.name} ↗</Command.Item>)}</Command.Group><Command.Group heading="日程">{state.calendarEvents.map((event) => <Command.Item key={event.id} value={`日程 ${event.title}`} onSelect={() => openModule("calendar")}>{event.title}</Command.Item>)}</Command.Group></Command.List></Command.Dialog>
  </div></>;
}
