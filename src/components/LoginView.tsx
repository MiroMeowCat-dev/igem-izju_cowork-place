"use client";

import { ArrowRight } from "lucide-react";
import { useState, type FormEvent } from "react";
import { HelixCoreLogo } from "@/components/PlasmidOrbitLogo";

export type DemoAccount = { username: string; name: string; role: string; group: string | null };

export function LoginView({ demoMode, demoAccounts, passwordRequired, onLogin }: { demoMode: boolean; demoAccounts: DemoAccount[]; passwordRequired: boolean; onLogin: () => Promise<void> }) {
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function login(nextAccount: string) {
    if (!nextAccount.trim() || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: nextAccount.trim(), ...(passwordRequired ? { password } : {}) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "身份验证失败");
      await onLogin();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "身份验证失败"); setBusy(false); }
  }

  function submit(event: FormEvent) { event.preventDefault(); void login(account); }

  return <main className="helix-login">
    <header className="helix-login-chrome"><strong>iGEM-iZJU</strong><span>SYNTHETIC BIOLOGY　/　COLLABORATION OS</span></header>
    <div className="helix-login-content">
      <div className="helix-verify">
        <div className="helix-verify-mark"><HelixCoreLogo size={188} showWordmark /></div>
        <section inert={busy} className="helix-terminal">
          <h1>登录工作台</h1>
          <form onSubmit={submit}>
            <div className="sign-in-line">
              <input id="helix-account" list="helix-accounts" aria-label="姓名或账号" autoComplete="username" value={account}
                onChange={event => setAccount(event.target.value)} placeholder="姓名或账号" required />
              <datalist id="helix-accounts">{demoAccounts.map(item =>
                <option key={item.username} value={item.name}>{item.username}</option>)}</datalist>
              {!passwordRequired && <button type="submit" disabled={busy} aria-label="进入工作台">
                {busy ? "正在进入" : "进入"} <ArrowRight size={18}/>
              </button>}
            </div>
            {passwordRequired && <div className="sign-in-line">
              <input id="helix-password" aria-label="密码" type="password" autoComplete="current-password"
                value={password} onChange={event => setPassword(event.target.value)} placeholder="密码" required />
              <button type="submit" disabled={busy} aria-label="进入工作台">{busy ? "正在进入" : "进入"} <ArrowRight size={18}/></button>
            </div>}
            {error && <p className="login-error" role="alert">{error}</p>}
          </form>
          {demoMode && demoAccounts.length > 0 && <div className="helix-account-picks">
            <small>{passwordRequired ? "选择成员后输入密码" : "快速进入"}</small>
            <div>{demoAccounts.map(item => <button type="button" key={item.username} disabled={busy}
              onClick={() => {
                setAccount(item.username);
                if (!passwordRequired) void login(item.username);
                else document.getElementById("helix-password")?.focus();
              }}>{item.name}</button>)}</div>
          </div>}
        </section>
      </div>
    </div>
    <footer className="helix-login-footer"><span>LAB SYSTEM</span><span>POWERED BY iZJU-CHINA —</span></footer>
  </main>;
}




