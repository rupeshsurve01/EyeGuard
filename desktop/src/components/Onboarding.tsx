import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { finishSetup, initialSetup, launchesAtSignIn, type SetupDraft, type SetupResult } from "../lib/onboarding";
import type { StartupMode } from "../startup";
import Icon from "./Icon";
import brandMark from "../../src-tauri/icons/blinksentry.svg";
import "./Onboarding.css";

const steps = [
  { title: "Welcome to BlinkSentry", summary: "Track your blinks and viewing distance in real\u00a0time. Get gentle reminders to take a break." },
  { title: "Your camera, your choice", summary: "Video is processed on this PC and is never saved or uploaded." },
  { title: "Make it yours", summary: "Choose how BlinkSentry fits into your day. You can change these preferences in Settings." },
];

function SetupIcon({ step }: { step: number }) {
  return (
    <div className="setup-icon" aria-hidden="true">
      {step === 0 ? <img src={brandMark} alt="" /> : (
        <svg viewBox="0 0 64 64" fill="none">
          <defs>
            <linearGradient id="setup-blue" x2=".3" y2="1">
              <stop stopColor="#4dcaff" /><stop offset="1" stopColor="#1243ec" />
            </linearGradient>
            <linearGradient id="setup-green" x2=".4" y2="1">
              <stop stopColor="#62f2da" /><stop offset="1" stopColor="#00aab6" />
            </linearGradient>
          </defs>
          {step === 1 ? <>
            <path d="M32 3Q43 10 56 12V30Q56 50 32 61Q8 50 8 30V12Q21 10 32 3Z" fill="url(#setup-blue)" />
            <path d="M32 3Q43 10 56 12V30Q56 50 32 61Z" fill="#0038c9" opacity=".21" />
            <path d="m21 31 8 8 15-16" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          </> : <>
            <rect x="5" y="9" width="54" height="20" rx="10" fill="url(#setup-blue)" />
            <rect x="5" y="35" width="54" height="20" rx="10" fill="url(#setup-green)" />
            <circle cx="48" cy="19" r="7.4" fill="white" />
            <circle cx="16" cy="45" r="7.4" fill="white" />
          </>}
        </svg>
      )}
    </div>
  );
}

function Toggle({ icon, title, children, checked, disabled, onChange }: {
  icon: "camera" | "Statistics" | "Reminders" | "Dashboard";
  title: string;
  children: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <label className="setup-option">
      <span className="setup-glyph" data-icon={icon}><Icon name={icon} size={18} /></span>
      <span><strong>{title}</strong><small id={icon + "-hint"}>{children}</small></span>
      <input type="checkbox" role="switch" aria-label={title} aria-describedby={icon + "-hint"}
        className="switch" checked={checked} disabled={disabled} onChange={onChange} />
    </label>
  );
}

export default function Onboarding({ policy, notifications, onFinish }: {
  policy: ReactNode;
  notifications: boolean;
  onFinish: (result: SetupResult) => void;
}) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(() => initialSetup(notifications));
  const [startup, setStartup] = useState<StartupMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [backward, setBackward] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void invoke<StartupMode>("start_with_system", { enabled: null }).then(mode => {
      if (!active) return;
      setStartup(mode);
      setDraft(previous => ({ ...previous, launch: launchesAtSignIn(mode) }));
    }, () => { /* Unsupported builds leave startup disabled. */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);

  function toggle(key: keyof SetupDraft) {
    if (key === "launch") setFailed(false);
    setDraft(previous => ({ ...previous, [key]: !previous[key] }));
  }

  async function complete(selection: SetupDraft | null) {
    setSaving(true);
    try {
      const result = await finishSetup(selection, startup,
        enabled => invoke<StartupMode>("start_with_system", { enabled }));
      onFinish(result);
    } catch {
      setDraft(previous => ({ ...previous, launch: launchesAtSignIn(startup) }));
      setFailed(true);
      setSaving(false);
    }
  }

  function move(direction: -1 | 1) {
    setBackward(direction < 0);
    setStep(step + direction);
  }

  return (
    <main className="privacy-welcome" data-step={step} data-backward={backward}>
      <header className="setup-nav">
        {step > 0 && <button className="setup-back" disabled={saving} onClick={() => move(-1)}>
          <Icon name="next" size={15} /> Back
        </button>}
        <div className="setup-progress" role="progressbar" aria-label="Setup progress"
          aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1}
          aria-valuetext={`Step ${step + 1} of ${steps.length}`}>
          {steps.map(({ title }, index) => <span key={title} data-active={step === index} />)}
        </div>
        <button className="setup-skip" disabled={saving} onClick={() => void complete(null)}>Skip setup</button>
      </header>

      <section aria-labelledby="setup-title" className="setup-content">
        <div className="setup-page" key={step}>
          <SetupIcon step={step} />
          <h1 ref={heading} tabIndex={-1} id="setup-title">{steps[step].title}</h1>
          <p className="setup-summary">{steps[step].summary}</p>
          {step === 1 && <>
            <div className="setup-group">
              <Toggle icon="camera" title="Camera features" checked={draft.camera} onChange={() => toggle("camera")}>
                Track blinks and distance. The camera stays off until you start it on the dashboard.
              </Toggle>
              <Toggle icon="Statistics" title="Save daily statistics" checked={draft.history} onChange={() => toggle("history")}>
                Keep daily totals on this PC until you delete them or set a time limit in Settings.
              </Toggle>
            </div>
            {policy}
          </>}
          {step === 2 && <>
            <div className="setup-group">
              <Toggle icon="Reminders" title="Desktop notifications" checked={draft.notifications} disabled={saving}
                onChange={() => toggle("notifications")}>
                Break reminders use keyboard and mouse idle time and work without the camera.
              </Toggle>
              <Toggle icon="Dashboard" title="Launch at sign-in" checked={draft.launch} disabled={startup === null || saving}
                onChange={() => toggle("launch")}>
                {startup === null ? "Windows startup is unavailable in this build."
                  : startup === "window" ? "Open the dashboard when you sign in to Windows."
                  : "Run quietly in the Windows system tray with the camera off."}
              </Toggle>
            </div>
            {failed && <p className="setup-error" role="alert">Windows couldn't update startup. Try again or continue without changing it.</p>}
            {draft.camera && <p className="setup-note">
              Monitoring pauses when Windows locks. You can stop it from the tray.
              {draft.launch && startup !== "window" && " To start automatically, use your preferred camera once, then enable Start camera at sign-in in Settings."}
            </p>}
          </>}
        </div>
        <button className="setup-next" disabled={saving}
          onClick={() => step === 2 ? void complete(draft) : move(1)}>
          {saving ? "Saving…" : step === 2 ? "Open dashboard" : step === 0 ? "Get started" : "Continue"}
        </button>
        {step === 0 && <p className="setup-private"><Icon name="shield" size={16} />Your video stays on this PC</p>}
      </section>
    </main>
  );
}
