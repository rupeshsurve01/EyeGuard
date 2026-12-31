import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { historyStore, retentionOptions, type Retention } from "../lib/blinkHistory";
import { clearedKey, loadChoices, privacyKey, saveChoices, saveSetting, type PrivacyChoices } from "../lib/privacy";
import "./Privacy.css";
import policy from "../../PRIVACY.md?raw";

type PrivacyState = {
  choices: PrivacyChoices;
  update: (choices: PrivacyChoices) => void;
  testedCamera: string;
  setTestedCamera: (id: string) => void;
};

const Privacy = createContext<PrivacyState | null>(null);

export function usePrivacy() {
  const value = useContext(Privacy);
  if (!value) throw new Error("Missing privacy settings");
  return value;
}

function Policy() {
  return (
    <details className="privacy-policy">
      <summary>Read the privacy policy</summary>
      <article>
        {policy.trim().split(/\r?\n\r?\n/).map(text => text.startsWith("#")
          ? <h3 key={text}>{text.replace(/^#+ /, "")}</h3>
          : <p key={text}>{text}</p>)}
      </article>
    </details>
  );
}

function FirstRun({ choose }: { choose: PrivacyState["update"] }) {
  const [save, setSave] = useState(false);
  return (
    <main className="privacy-welcome">
      <section aria-labelledby="privacy-title">
        <div className="brand"><img className="brand-eye" src="/blinksentry.png" alt="" />BlinkSentry</div>
        <h1 id="privacy-title">Your camera, your choice</h1>
        <p>BlinkSentry counts blinks and estimates viewing distance on this PC.
          Your video is never saved or uploaded.</p>
        <p>You choose when to start. Automatic monitoring at sign-in is optional in Settings.
          The camera can keep running in the tray, pauses when
          Windows locks and resumes on unlock. Stop it anytime from the tray.</p>
        <label className="save-choice">
          <input type="checkbox" checked={save} onChange={event => setSave(event.target.checked)} />
          <span>Save daily statistics on this PC
            <small>Blinks, tracking time and distance summaries. Keep until deleted or set a time limit in Settings.</small>
          </span>
        </label>
        <p>Prefer reminders only? Timers use keyboard and mouse idle time without the camera.</p>
        <Policy />
        <div className="privacy-actions">
          <button onClick={() => choose({ camera: false, retention: save ? -1 : 0 })}>Continue without camera</button>
          <button className="primary" onClick={() => choose({ camera: true, retention: save ? -1 : 0 })}>Enable camera features</button>
        </div>
      </section>
    </main>
  );
}

export function PrivacyGate({ children }: { children: ReactNode }) {
  const [choices, setChoices] = useState(loadChoices);
  const [testedCamera, setTestedCamera] = useState("");
  const [temporary, setTemporary] = useState(false);
  const [cleanupFailed, setCleanupFailed] = useState(false);

  function update(next: PrivacyChoices) {
    if (!next.camera) setTestedCamera("");
    const saved = saveChoices(next);
    setTemporary(!saved);
    setChoices(saved && next.camera ? next : { ...next, startupCamera: undefined });
  }

  useLayoutEffect(() => {
    setCleanupFailed(!historyStore.setRetention(choices?.retention ?? 0));
  }, [choices]);

  useEffect(() => {
    function prune() { setCleanupFailed(!historyStore.prune()); }
    function sync(event: StorageEvent) {
      if (event.key === clearedKey || event.key === null) historyStore.invalidate();
      if (event.key === privacyKey || event.key === null) {
        const next = loadChoices();
        if (!next?.camera) setTestedCamera("");
        setChoices(next);
        setTemporary(false);
      }
    }
    const timer = window.setInterval(prune, 60_000);
    window.addEventListener("focus", prune);
    window.addEventListener("storage", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", prune);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (!choices) return <FirstRun choose={update} />;
  return (
    <Privacy.Provider value={{ choices, update, testedCamera, setTestedCamera }}>
      {temporary && <p role="alert" className="privacy-warning">Privacy choices could not be saved. Check your settings next time you open BlinkSentry.</p>}
      {cleanupFailed && <p role="alert" className="privacy-warning">Some expired history could not be removed. Check local storage and retry.</p>}
      {children}
    </Privacy.Provider>
  );
}

const retentionLabels = {
  0: "Don't save new history",
  7: "7 days",
  30: "30 days",
  90: "90 days",
  [-1]: "Until I delete it",
};

export function HistoryControls() {
  const { choices, update } = usePrivacy();
  const [action, setAction] = useState<"delete" | Retention | null>(null);
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  function confirm(next: "delete" | Retention) {
    setNotice("");
    setAction(next);
    dialog.current?.showModal();
  }

  function apply() {
    if (action === "delete") {
      const removed = historyStore.clear();
      saveSetting(clearedKey, String(Date.now()));
      setNotice(removed ? "Daily history deleted." : "Some history could not be deleted. Check local storage and try again.");
    } else if (action !== null) {
      update({ ...choices, retention: action });
    }
    dialog.current?.close();
  }

  return (
    <div className="privacy-controls p-6">
      <label htmlFor="keep-days">Daily blink and distance history</label>
      <select id="keep-days" value={choices.retention} onChange={event => {
        const days = retentionOptions.find(n => n === Number(event.target.value));
        if (days === undefined) return;
        setNotice("");
        if (days > 0) confirm(days);
        else update({ ...choices, retention: days });
      }}>
        {retentionOptions.map(days => <option key={days} value={days}>{retentionLabels[days]}</option>)}
      </select>
      <p>{choices.retention === 0 ? "Saving is off. Previously saved days stay on this PC."
        : choices.retention === -1 ? "Daily totals stay on this PC until you delete them."
        : "Includes today. Older days are removed automatically when BlinkSentry runs."}</p>
      <button className="delete-link" onClick={() => confirm("delete")}>Delete history</button>
      {notice && <p role="status">{notice}</p>}
      <Policy />
      <dialog ref={dialog} aria-labelledby="privacy-confirm" onClose={() => setAction(null)}>
        <h3 id="privacy-confirm">{action === "delete" ? "Delete all daily history?" : "Keep only the last " + action + " days?"}</h3>
        <p>{action === "delete" ? "This permanently removes saved blink and distance totals. Your live session and settings stay unchanged."
          : "Older daily summaries will be permanently deleted, starting now. Today counts as one day."}</p>
        {action === "delete" && choices.retention !== 0 && <p>New activity will still be saved.</p>}
        <div className="privacy-actions">
          <button onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="destructive" onClick={apply}>{action === "delete" ? "Delete history" : "Apply limit"}</button>
        </div>
      </dialog>
    </div>
  );
}
