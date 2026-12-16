import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { CANONICAL_SITE_ORIGIN } from "@/lib/siteIdentity.mjs";
import { Icon } from "./Icon.jsx";
import { playerRequest } from "./playerRequest.mjs";
import OceanFilm from "./OceanFilm.jsx";
import "./player-access.css";

const web = !Capacitor.isNativePlatform();
const site = web ? "" : CANONICAL_SITE_ORIGIN;

export default function PlayerAccess({ pendingEmail, unavailable, onRefresh }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const lock = useRef(false);
  const codeInput = useRef(null);
  const approval = useRef(null);
  const step = pendingEmail ? "approve" : sentTo ? "verify" : "send";
  const attestedForEmail = adult && (!pendingEmail || email.trim().toLowerCase() === pendingEmail.toLowerCase());
  const needsApproval = step === "send" || (step === "approve" && (!attestedForEmail || sentTo !== pendingEmail.toLowerCase()));

  useEffect(() => {
    if (step === "verify") codeInput.current?.focus();
  }, [step]);
  useEffect(() => {
    if (!retryAt) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      setRemaining(left);
      if (!left) setRetryAt(0);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [retryAt]);

  async function submit(action, marketingOptIn) {
    if (lock.current) return;
    setError("");
    if ((action === "send" || action === "approve") && !attestedForEmail) {
      approval.current?.focus();
      setError("An adult, parent or guardian must approve this account.");
      return;
    }
    lock.current = true;
    setBusy(action);
    try {
      if (action === "retry") return await onRefresh();
      const address = (pendingEmail || sentTo || email).trim().toLowerCase();
      const body = action === "cancel" ? { action }
        : action === "verify" ? { action, email: address, code }
        : { action, email: address, adultAttested: attestedForEmail, marketingOptIn };
      const response = await playerRequest("/api/players/access", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        if (response.status === 429) setRetryAt(Date.now() + 60000);
        if ([401, 409].includes(response.status) && pendingEmail) await onRefresh();
        setError(result.error || "Sign-in didn’t finish. Please try again.");
        return;
      }
      setCode("");
      if (action === "send") {
        setSentTo(address);
        setRetryAt(Date.now() + 60000);
        codeInput.current?.focus();
        return;
      }
      if (action === "cancel") {
        setEmail("");
        setAdult(false);
      }
      if (action !== "verify") setSentTo("");
      const notice = action !== "approve" || !marketingOptIn ? undefined
        : result.newsletterStatus === "failed" ? "Your account is ready. Newsletter signup didn’t go through."
        : "Check your inbox to confirm your newsletter subscription.";
      await onRefresh(notice);
    } catch {
      setError("We couldn’t reach SeaRealm. Check your connection and try again.");
    } finally {
      setBusy("");
      lock.current = false;
    }
  }

  return <main className="player-access" aria-labelledby="access-title">
    <div className="access-scene" aria-hidden="true">
      <img src="/images/promo/reef-manta-scene.webp" alt="" fetchPriority="high" />
      <OceanFilm reducedMotion={document.documentElement.dataset.reducedMotion === "true"} />
    </div>
    <section className="access-sheet" aria-busy={!!busy}>
      <img className="access-logo" src="/images/brand/searealm-tcg-logo.png" alt="SeaRealm Trading Card Game" />
      <h1 id="access-title">{step === "approve" ? "Finish your account" : step === "verify" ? "Check your email" : "Welcome to SeaRealm"}</h1>
      {step === "send" && <p>Sign in or create a free account to save your collection and play with friends.</p>}
      {step === "verify" && <p>Enter the code we sent to <strong>{sentTo}</strong>. You can stay here and use AutoFill.</p>}
      {step === "approve" && <>
        <p>Verified email<br /><strong>{pendingEmail}</strong></p>
        <div className="access-updates">
          <Icon name="inbox" /><div><h2>SeaRealm newsletter</h2>
            <p>Get new card reveals and launch news. Kit will email you to confirm. Unsubscribe anytime.</p>
          </div>
        </div>
      </>}
      {unavailable && <div className="access-error" role="status">We couldn’t check your account. Connect to the internet to sign in.
        <button disabled={!!busy} onClick={() => submit("retry")}>Try again</button></div>}
      <form onSubmit={event => { event.preventDefault(); if (step !== "approve") void submit(step); }}>
        {step === "send" && <label className="access-field">Email address
          <input type="email" placeholder="you@example.com" inputMode="email" autoCapitalize="none"
            autoComplete="email" required maxLength={254} spellCheck={false} value={email}
            disabled={!!busy} onChange={event => { setEmail(event.target.value); setError(""); }} />
        </label>}
        {step === "verify" && <label className="access-field">Sign-in code
          <input ref={codeInput} type="text" inputMode="numeric" pattern="[0-9]{6,10}" required
            autoComplete="one-time-code" value={code} readOnly={!!busy}
            onChange={event => { setCode(event.target.value.replace(/\D/g, "").slice(0, 10)); setError(""); }} />
        </label>}
        {needsApproval && <label className="access-adult">
          <input type="checkbox" required ref={approval} checked={attestedForEmail} disabled={!!busy}
            onChange={event => {
              if (pendingEmail) setEmail(pendingEmail);
              setAdult(event.target.checked);
              setError("");
            }} />
          <span>I’m 18 or older, or I’m the player’s parent or legal guardian and approve this account.</span>
        </label>}
        {error && <div className="access-error" role="alert">{error}</div>}
        {step === "approve" ? <>
          <button type="button" className="primary-button" disabled={!!busy} onClick={() => submit("approve", true)}>Create account &amp; join the newsletter</button>
          <button type="button" className="secondary-button" disabled={!!busy} onClick={() => submit("approve", false)}>Create account only</button>
          <button type="button" className="text-button" disabled={!!busy} onClick={() => submit("cancel")}>Use a different email</button>
        </> : <>
          <button className="primary-button" disabled={!!busy} type="submit">
            {busy === "send" ? "Sending…" : busy === "verify" ? "Checking…" : step === "send" ? "Send code" : "Verify code"}<Icon name="arrow" />
          </button>
          {step === "verify" ? <div className="access-options">
            <button type="button" className="text-button" disabled={!!busy || !!remaining} onClick={() => submit("send")}>
              {remaining ? `Resend in ${remaining}s` : "Resend code"}
            </button>
            <button type="button" className="text-button" disabled={!!busy}
              onClick={() => { setSentTo(""); setCode(""); setError(""); setAdult(false); }}>Change email</button>
          </div> : web && <a className="text-button" href="/app/account">Other sign-in options</a>}
        </>}
      </form>
      {step !== "verify" && <footer>
        <p>By continuing, you agree to the <a href={site + "/terms"} target="_blank" rel="noreferrer">Terms of Use</a> and acknowledge the <a href={site + "/privacy"} target="_blank" rel="noreferrer">Privacy Policy</a>.</p>
        <details>
          <summary>For parents and guardians</summary>
          <p>Players under 13 need a grown-up to manage their account. Use the adult’s email. Supabase handles sign-in, progress and friend matches. Only adults who choose the newsletter share their email with Kit.</p>
        </details>
      </footer>}
    </section>
  </main>;
}
