import { useState } from "react";
import { INITIAL_REMINDERS, type Reminder } from "../config/reminders";

interface Props {
  reminders: Reminder[];
  notificationsEnabled: boolean;
  onSave: (item: Reminder) => void;
  onDelete: (id: number) => void;
}

const primary = "rounded-xl bg-[#12645f] px-5 py-2.5 font-semibold text-[#ffffff] disabled:opacity-50";
const field = "mt-2 block w-full rounded-lg border border-[#a9bbb5] bg-white px-3 py-2 font-normal";
const card = "rounded-2xl border border-slate-800 bg-slate-900 p-5";

export default function Reminders({ reminders, notificationsEnabled, onSave, onDelete }: Props) {
  const [draft, setDraft] = useState<Reminder | null>(null);
  const [deleting, setDeleting] = useState(false);

  function close() {
    setDraft(null);
    setDeleting(false);
  }

  const editor = draft && (
    <form className={card + " space-y-5"} onSubmit={event => {
      event.preventDefault();
      if (deleting || !draft.title.trim() || !draft.description.trim()) return;
      onSave({
        ...draft,
        id: draft.id || Date.now(),
        title: draft.title.trim(),
        description: draft.description.trim(),
        unit: draft.interval === 1 ? "minute" : "minutes",
      });
      close();
    }}>
      <h2 className="text-xl font-semibold">{draft.id ? "Edit reminder" : "New reminder"}</h2>
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <label>Reminder name
          <input autoFocus required maxLength={36} className={field} placeholder="Relax your shoulders"
            value={draft.title} onChange={e => setDraft({...draft, title: e.target.value})}/>
        </label>
        <label>Every (minutes)
          <input required type="number" min={1} max={1440} step={1} className={field}
            value={draft.interval || ""} onChange={e => setDraft({...draft, interval: Number(e.target.value)})}/>
        </label>
      </div>
      <label className="block">Notification message
        <input required maxLength={90} className={field} placeholder="Lower your shoulders and take a slow breath."
          value={draft.description} onChange={e => setDraft({...draft, description: e.target.value})}/>
      </label>
      <p className="text-sm text-slate-400">{draft.id === 1
        ? "This timer restarts after an idle break."
        : "This timer counts active time and pauses while you’re idle."}</p>
      {deleting ? <div className="flex flex-wrap items-center gap-5">
        <span>Delete this reminder?</span>
        <button type="button" onClick={() => setDeleting(false)}>Keep</button>
        <button type="button" className="font-semibold text-red-700" onClick={() => { onDelete(draft.id); close(); }}>Delete permanently</button>
      </div> : <div className="flex flex-wrap items-center gap-5">
        <button className={primary} disabled={!draft.title.trim() || !draft.description.trim()}>Save reminder</button>
        <button type="button" onClick={close}>Cancel</button>
        {draft.id > 0 && !INITIAL_REMINDERS.some(r => r.id === draft.id) &&
          <button type="button" className="ml-auto text-red-700" onClick={() => setDeleting(true)}>Delete</button>}
      </div>}
    </form>
  );

  return <div className="mx-auto max-w-4xl space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="page-intro"><h1>Reminders</h1><p>Choose what to see and how often.</p></div>
      {!draft && <button className={primary} onClick={() => setDraft({
        id: 0, title: "", description: "", interval: 30, unit: "minutes", enabled: true,
      })}>+ Add reminder</button>}
    </header>
    {!notificationsEnabled && <p role="status">Notifications are off. Enable them in Settings to receive reminders.</p>}
    {draft?.id === 0 && editor}
    {reminders.map(r => draft?.id === r.id ? <div key={r.id}>{editor}</div> :
      <article key={r.id} className={card + " flex flex-wrap items-center gap-5"}>
        <div className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">
          <h2 className="font-semibold">{r.title}</h2>
          <p className="mt-1 text-sm text-slate-400">{r.description}</p>
          <p className="mt-2 text-sm font-medium text-[#12645f]">Every {r.interval} {r.interval === 1 ? "minute" : "minutes"}</p>
        </div>
        {!draft && <button className="rounded-lg border border-[#cad6d1] px-4 py-2 text-sm font-medium"
          aria-label={"Edit " + r.title} onClick={() => setDraft(r)}>Edit</button>}
        <button role="switch" aria-label={r.title} aria-checked={r.enabled}
          onClick={() => onSave({...r, enabled: !r.enabled})}
          className={"relative h-6 w-11 rounded-full " + (r.enabled ? "bg-[#12645f]" : "bg-[#788680]")}>
          <span className={"absolute top-1 h-4 w-4 rounded-full bg-white " + (r.enabled ? "left-6" : "left-1")}/>
        </button>
      </article>)}
  </div>;
}
