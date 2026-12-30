import Icon from "../components/Icon";
import { useState } from "react";
import { INITIAL_REMINDERS, type Reminder } from "../config/reminders";

interface Props {
  reminders: Reminder[];
  notificationsEnabled: boolean;
  onSave: (item: Reminder) => void;
  onDelete: (id: number) => void;
}

const primary = "primary-action";
const field = "form-field";
const card = "surface";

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

  return <div className="reminder-page">
    <header className="page-head">
      <div className="page-intro"><h1>Reminders</h1><p>Set a schedule for breaks and daily habits.</p></div>
      {!draft && <button className={primary} onClick={() => setDraft({
        id: 0, title: "", description: "", interval: 30, unit: "minutes", enabled: true,
      })}><Icon name="plus" size={16}/>Add reminder</button>}
    </header>
    <div className="options-list">
    {!notificationsEnabled && <p role="status" className="notice">Timed reminders are paused. Turn on desktop notifications in Settings to resume them.</p>}
    {draft?.id === 0 && editor}
    {reminders.map(r => draft?.id === r.id ? <div key={r.id}>{editor}</div> :
      <article key={r.id} className={card + " option-row"}>
        <span className={"glyph " + (r.id === 2 ? "mint" : r.id === 3 ? "violet" : "")}>
          <Icon name={r.id === 1 ? "eye" : r.id === 2 ? "water" : r.id === 3 ? "stretch" : "Reminders"} size={22}/>
        </span>
        <div className="min-w-0 flex-1 basis-36 [overflow-wrap:anywhere]">
          <h2 className="font-semibold">{r.title}</h2>
          <p className="mt-1 text-sm text-slate-400">{r.description}</p>
          <p className="interval">Every {r.interval} {r.interval === 1 ? "minute" : "minutes"}</p>
        </div>
        {!draft && <button className="secondary"
          aria-label={"Edit " + r.title} onClick={() => setDraft(r)}>Edit</button>}
        <button role="switch" aria-label={r.title} aria-checked={r.enabled}
          onClick={() => onSave({...r, enabled: !r.enabled})}
          className="switch" />
      </article>)}
    </div>
  </div>;
}
