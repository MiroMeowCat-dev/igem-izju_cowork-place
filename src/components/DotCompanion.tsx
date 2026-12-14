"use client";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { ArrowUpRight, Check, LogOut, LayoutDashboard, Settings2, UserRound, Settings, Sparkles, ArrowUp, Bell, X } from "lucide-react";
import { GardenButterfly, useGarden } from "./GardenButterfly";
import { motion } from "framer-motion";
import { groupName, type ModuleId, type WorkspaceProps } from "@/components/workspaces/shared";


function usePanel(){
  const [open, setOpen] = useState(false);
  const panel=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    function outside(event:PointerEvent){
      if(!panel.current?.contains(event.target as Node))setOpen(false);
    }
    function escape(event:KeyboardEvent){
      if(event.key==="Escape"){
        event.preventDefault();
        setOpen(false);
        panel.current?.querySelector("button")?.focus();
      }
    }
    document.addEventListener("pointerdown",outside);
    document.addEventListener("keydown",escape);
    return ()=>{
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("keydown",escape);
    };
  },[open]);

  return {open,setOpen,panel};
}

export function AccountSettings({state,onProfile,onAdmin,onLogout}:Pick<WorkspaceProps,"state"> & {
  onProfile:()=>void;onAdmin:()=>void;onLogout:()=>Promise<void>
}){
  const {open,setOpen,panel}=usePanel();
  const user=state.currentUser;
  return <div className="lab-settings" ref={panel}>
    <button title="设置" aria-label="设置" aria-expanded={open} onClick={()=>setOpen(!open)}><Settings size={20}/><span>设置</span></button>
    {open && <section aria-label="账户设置">
      <header><b>{user.initials}</b><div><strong>{user.name}</strong><small>{user.group?groupName(state,user.group):user.role==="admin"?"管理员":"团队成员"}</small></div></header>
      <button onClick={()=>{setOpen(false);onProfile()}}><UserRound/>个人资料与 PAT</button>
      {user.role==="admin" && <button onClick={()=>{setOpen(false);onAdmin()}}><Settings2/>管理与贡献</button>}
      <button onClick={()=>{setOpen(false);void onLogout()}}><LogOut/>退出登录</button>
    </section>}
  </div>
}

// Keep one focusable Muse button while its illustrated seat changes with the workspace.
function useCompanion(panel: React.RefObject<HTMLDivElement | null>, room: ModuleId) {
  useLayoutEffect(() => {
    if (room === "personal") return;
    const host = panel.current!;
    if (room === "canvas") {
      host.classList.add("at-desk");
      return () => host.classList.remove("at-desk");
    }
    const main = document.querySelector<HTMLElement>(".spatial-module-content.module-" + room);
    const heading = main?.querySelector<HTMLElement>(".writing-head, .module-heading");
    if (!main || !heading) return;
    function place() {
      const rect = heading!.getBoundingClientRect();
      const narrow = matchMedia("(max-width: 780px)").matches;
      const compact = main!.scrollTop > 24 || innerHeight < 405;
      host.classList.toggle("at-desk", !compact);
      if (compact) return;
      // Subtract the translating module origin during its entrance.
      const edge = room === "docs" ? rect.height : narrow ? 76 : rect.bottom - main!.getBoundingClientRect().top + main!.scrollTop;
      host.style.setProperty("--seat-edge", edge + "px");
      host.style.setProperty("--seat-right", (document.documentElement.clientWidth - rect.right) + "px");
    }
    const observer = new ResizeObserver(place);
    observer.observe(heading);
    observer.observe(main);
    place();
    main.addEventListener("scroll", place, {passive:true});
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      main.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      host.classList.remove("at-desk");
      host.style.removeProperty("--seat-right");
      host.style.removeProperty("--seat-edge");
    };
  }, [panel, room]);

  useEffect(() => {
    const button = panel.current!.querySelector<HTMLButtonElement>(".dot-orb")!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, tracking = false;
    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!tracking) return;
      tracking = false;
      button.style.removeProperty("--look-x");
      button.style.removeProperty("--look-y");
    }
    function look(event: PointerEvent) {
      if (motion.matches || event.pointerType !== "mouse" || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = button.getBoundingClientRect();
        const dx = event.clientX - box.left - box.width / 2;
        const dy = event.clientY - box.top - box.height / 2;
        const distance = Math.hypot(dx, dy);
        if (distance > Math.max(230, box.width * 3)) return reset();
        tracking = true;
        const scale = box.width / Math.max(50, distance);
        button.style.setProperty("--look-x", (dx * scale * .085) + "px");
        button.style.setProperty("--look-y", (dy * scale * .065) + "px");
      });
    }
    window.addEventListener("pointermove", look, {passive:true});
    document.documentElement.addEventListener("pointerleave", reset);
    motion.addEventListener("change", reset);
    return () => {
      reset();
      window.removeEventListener("pointermove", look);
      document.documentElement.removeEventListener("pointerleave", reset);
      motion.removeEventListener("change", reset);
    };
  }, [panel, room]);
}

import type { IrisActionOption, IrisProposalCard } from "@/lib/server-ai/types";

type Reply={source?:string;brief?:string;summary?:string;message?:string};
export function DotCompanion({state,actorId,request,runAction,notify,openModule,room,arriving}:WorkspaceProps & {room:ModuleId;arriving:boolean}){
  const home=room==="personal";
  const {open,setOpen,panel}=usePanel();
  useGarden(panel,home);
  useCompanion(panel,room);
  const [text,setText]=useState("");
  const [reply,setReply]=useState<Reply>();
  const [thinking,setThinking]=useState(false);
  const [proactiveCards,setProactiveCards]=useState<IrisProposalCard[]>([]);
  const [parsedCard,setParsedCard]=useState<IrisProposalCard|null>(null);
  const [dismissedIds,setDismissedIds]=useState<string[]>([]);
  const [execOptionId,setExecOptionId]=useState<string|null>(null);
  const [providerMode,setProviderMode]=useState<"ai"|"rule">("rule");
  const actor=state.currentUser;
  const division=state.groups.find(group=>group.id===actor.group)?.division;
  const notices=state.notifications.filter(item=>
    (actor.role==="admin"||item.targetGroup==="all"||item.targetGroup===actor.group||item.targetGroup===division)
    && (!item.readBy.includes(actorId)||(item.category!=="system"&&!item.responses?.[actorId]))
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const plans = (state.personalPlans ?? []).filter((item) => item.userId === actorId && item.horizon === "today" && !item.done).map((item) => ({ id: item.id, title: item.title, type: "plan" as const }));
  const tasks = state.tasks.filter((item) => item.status === "open" && item.assigneeIds.includes(actorId)).sort((a,b)=>(a.dueDate||"9999").localeCompare(b.dueDate||"9999")).map((item) => ({ id: item.id, title: item.title, type: "task" as const, due:item.dueDate }));
  const reminders = notices.length;
  const reviews = state.currentUser.role === "admin" ? state.canvasNodes.filter((item) => item.data.status === "pending_review").length : 0;

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void fetch("/api/proactive", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { cards?: IrisProposalCard[]; provider?: { configured?: boolean } } | null) => {
        if (!alive || !data) return;
        setProactiveCards(Array.isArray(data.cards) ? data.cards : []);
        setProviderMode(data.provider?.configured ? "ai" : "rule");
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [open, state.revision]);

  async function complete(id: string, type: "plan" | "task") {
    setBusyId(id);
    try {
      if (type === "plan") await request("/api/personal-plans", "PATCH", { id, done: true });
      else { const result = await runAction("toggleTaskStatus", { taskId: id, status: "done" }); if (!result) throw new Error("任务更新失败"); }
      notify("已完成今日事项");
    } catch (error) { notify(error instanceof Error ? error.message : "更新失败"); }
    finally { setBusyId(null); }
  }

  async function runIrisOption(option: IrisActionOption, cardId: string, isParsed = false) {
    setExecOptionId(option.id);
    try {
      const result = await request<{ message: string }>("/api/proactive", "POST", {
        mode: "execute",
        kind: option.kind,
        payload: option.payload,
      });
      notify(result.message || "Iris 已执行");
      if (isParsed) {
        setParsedCard((prev) => (prev && prev.id === cardId ? { ...prev, options: prev.options.filter((o) => o.id !== option.id) } : prev));
      } else {
        setDismissedIds((prev) => (prev.includes(cardId) ? prev : [...prev, cardId]));
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "执行失败");
    } finally {
      setExecOptionId(null);
    }
  }

  async function parseInput(raw: string) {
    if (thinking || !raw.trim()) return;
    setThinking(true);
    setReply(undefined);
    try {
      const res = await request<{ card: IrisProposalCard }>("/api/proactive", "POST", { mode: "parse", text: raw.trim() });
      setParsedCard(res.card);
      setText("");
    } catch (error) {
      setReply({ message: error instanceof Error ? error.message : "拆解失败，请重试" });
    } finally {
      setThinking(false);
    }
  }

  const visibleCards = proactiveCards.filter((card) => !dismissedIds.includes(card.id));
  const items=[...tasks,...plans];
  const go=(id:Parameters<typeof openModule>[0])=>{setOpen(false);openModule(id);if(id==="personal")window.scrollTo(0,0)};
  async function ask(mode:"plan_today"|"weekly_summary"){
    if(thinking)return;
    setThinking(true);
    setParsedCard(null);
    try{
      setReply(await request<Reply>("/api/personal-ai","POST",{mode}));
    }catch(error){setReply({message:error instanceof Error?error.message:"请求失败，请重试"})}
    finally{setThinking(false)}
  }
  return <div ref={panel} className="dot-companion" data-room={room}>
    {!home && <span className="muse-scenery" aria-hidden="true" key={room}/> }
    <button className={"dot-orb"+(reminders+reviews?" has-alert":"")} title="通知与 Iris" aria-label="通知与 Iris" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <span className="muse-gaze" aria-hidden="true"><span className="dot-face"><i/><i/></span></span>
      <span aria-hidden="true" className="muse-paws"><i/><i/></span>
      {reminders+reviews>0&&<b>{reminders+reviews}</b>}
    </button>
    {home && <span hidden={arriving}><GardenButterfly open={open} count={reminders+reviews}/></span>}
    {open&&<motion.section aria-label="Iris 个人简报" className="dot-popover muse-panel" initial={{opacity:0,y:-5}} animate={{opacity:1,y:0}} transition={{duration:.15}}>
      <header><strong>Iris · 今日简报</strong><button aria-label="关闭简报" onClick={()=>setOpen(false)}><X size={17}/></button></header>
      <div className="muse-scroll">
        <section><h3>我的待办 <small>{items.length}</small></h3>
          {items.slice(0,3).map(item=><button className="muse-row" key={item.type+item.id} disabled={!!busyId} aria-label={"完成 "+item.title} onClick={()=>void complete(item.id,item.type)}>
            <i><Check size={12}/></i><span>{item.title}</span>{item.type==="task"&&item.due&&<time>{item.due.slice(5,10)} 截止</time>}
          </button>)}
          {!items.length&&<p>今天暂无待办。</p>}
        </section>
        {visibleCards.length>0&&<section>
          <h3><Sparkles size={15}/> Iris 主动建议 <small>{visibleCards.length}</small></h3>
          <div style={{display:"grid",gap:"8px"}}>
            {visibleCards.slice(0,3).map(card=><div key={card.id} style={{padding:"9px 10px",borderRadius:"10px",border:"1px solid rgba(50,89,173,0.16)",background:"rgba(50,89,173,0.035)",display:"grid",gap:"6px"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"6px"}}>
                <strong style={{fontSize:"12.5px",lineHeight:1.35}}>{card.title}</strong>
                <button type="button" aria-label="忽略建议" onClick={()=>setDismissedIds(prev=>[...prev,card.id])} style={{padding:"2px 5px",fontSize:"11px",opacity:.65,flex:"none"}}>忽略</button>
              </div>
              <span style={{fontSize:"12px",opacity:.78,lineHeight:1.45}}>{card.summary}</span>
              <div style={{display:"flex",flexWrap:"wrap",gap:"6px"}}>
                {card.options.map(option=><button key={option.id} type="button" disabled={!!execOptionId} onClick={()=>void runIrisOption(option,card.id)} style={{padding:"5px 9px",fontSize:"11.5px",borderRadius:"7px",border:"1px solid rgba(50,89,173,0.22)",background:option.primary?"rgba(50,89,173,0.1)":"transparent",color:"var(--blue, #3259ad)",fontWeight:option.primary?600:500}}>
                  {execOptionId===option.id?"执行中…":option.label}
                </button>)}
              </div>
            </div>)}
          </div>
        </section>}
        <section><h3>通知与提醒 <small>{reminders+reviews}</small><button onClick={()=>go("notifications")}>全部通知 ↗</button></h3>
          {reviews>0&&<button className="muse-row" onClick={()=>go("canvas")}><Bell size={15}/>{reviews} 个里程碑待审核</button>}
          {notices.slice(0,3).map(item=><button className="muse-row" key={item.id} onClick={()=>go("notifications")}><Bell size={15}/><span>{item.title}</span>{item.category!=="system"&&!item.responses?.[actorId]&&<time>待回复</time>}</button>)}
          {!reviews&&!reminders&&<p>暂无新提醒。</p>}
        </section>
        <section><h3><Sparkles size={16}/> Iris <span style={{fontSize:"11px",fontWeight:400,opacity:.6}}>{providerMode==="ai"?"DeepSeek":"编排就绪"}</span></h3>
          <div className="muse-tools"><button disabled={thinking} onClick={()=>void ask("plan_today")}>安排今天</button><button disabled={thinking} onClick={()=>void ask("weekly_summary")}>总结近期进展</button></div>
          <div role="status">
            {thinking?"Iris 正在编排选项…":parsedCard?(
              <div style={{marginTop:"8px",padding:"9px 10px",borderRadius:"10px",border:"1px solid rgba(50,89,173,0.18)",background:"rgba(50,89,173,0.035)",display:"grid",gap:"6px"}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                  <strong style={{fontSize:"12px"}}>{parsedCard.title}</strong>
                  <button type="button" onClick={()=>setParsedCard(null)} style={{padding:"2px 5px",fontSize:"11px",opacity:.65}}>清空</button>
                </div>
                <span style={{fontSize:"11.5px",opacity:.78}}>{parsedCard.summary}</span>
                {parsedCard.options.length>0?<div style={{display:"flex",flexWrap:"wrap",gap:"6px"}}>
                  {parsedCard.options.map(option=><button key={option.id} type="button" disabled={!!execOptionId} onClick={()=>void runIrisOption(option,parsedCard.id,true)} style={{padding:"5px 9px",fontSize:"11.5px",borderRadius:"7px",border:"1px solid rgba(50,89,173,0.22)",background:option.primary?"rgba(50,89,173,0.1)":"transparent",color:"var(--blue, #3259ad)",fontWeight:option.primary?600:500}}>
                    {execOptionId===option.id?"执行中…":option.label}
                  </button>)}
                </div>:<span style={{fontSize:"11.5px",opacity:.7}}>已全部执行完成 ✓</span>}
              </div>
            ):reply&&<p>{reply.source==="structured-fallback"&&"根据团队记录整理 · "}{reply.message?.replace("智能生成今日计划建议","安排今天")||reply.brief||reply.summary}</p>}
          </div>
          <form onSubmit={e=>{e.preventDefault();if(text.trim())void parseInput(text)}}><input aria-label="Iris 编排指令" value={text} onChange={e=>setText(e.target.value)} placeholder="粘贴一段消息，Iris 自动拆出可执行按钮…" maxLength={800}/><button aria-label="拆解并编排" disabled={!text.trim()||thinking}><ArrowUp size={16}/></button></form>
        </section>
      </div>
      <button className="muse-desk" onClick={()=>go("personal")}><LayoutDashboard size={16}/>查看完整个人工作台<ArrowUpRight size={16}/></button>
    </motion.section>}
  </div>
}
