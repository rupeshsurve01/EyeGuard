import BlinkTrends from "../components/BlinkTrends";
import { useEffect, useState } from "react";
import { historyStore, localDay, rate, shiftDay, type Day } from "../lib/blinkHistory";

function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return seconds + "s";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m " + seconds % 60 + "s";
  return Math.floor(minutes / 60) + "h " + minutes % 60 + "m";
}

const label = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });
const button = "rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-40";

function average(day: Day) {
  return rate(day)?.toFixed(1) ?? "—";
}

export default function Statistics() {
  const [now, setNow] = useState(() => new Date());
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const today = historyStore.get(localDay(now));
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDay(now, -offset * 7 - i);
    return { date, ...historyStore.get(localDay(date)) };
  });
  const peak = Math.max(1, ...days.map(day => day.blinks));
  const total = days.reduce((sum, day) => ({
    ms: sum.ms + day.ms, blinks: sum.blinks + day.blinks,
  }), { ms: 0, blinks: 0 });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-300">Today · {label.format(now)}</p>
        <h1 className="mt-1 text-3xl font-bold">Blink history</h1>
        <p className="mt-2 text-sm text-slate-400">Daily totals include all camera sessions with reliable tracking.</p>
      </div>
      {historyStore.storageError && <p role="alert" className="text-amber-300">
        EyeGuard could not read or save some history. Totals may be incomplete.
      </p>}
      <div className="grid gap-3 lg:grid-cols-3">
        {[
          ["Detected blinks", today.ms || today.blinks ? today.blinks.toLocaleString() : "—"],
          ["Tracked time", duration(today.ms)],
          ["Average blinks/min", average(today)],
        ].map(([name, value]) => (
          <div key={name} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <p className="text-sm text-slate-400">{name}</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Daily activity</h2>
            <p className="text-sm text-slate-400">{label.format(days[6].date)} – {label.format(days[0].date)}</p>
          </div>
          <div className="flex gap-2">
            <button className={button} onClick={() => setOffset(n => n + 1)}>Earlier</button>
            <button className={button} disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 1))}>Later</button>
            {offset > 0 && <button className={button} onClick={() => setOffset(0)}>Today</button>}
          </div>
        </div>
        <BlinkTrends days={days} />
        {!total.ms && <p className="mt-5 rounded-lg bg-slate-800 p-3 text-sm text-slate-300">
          {offset ? "No tracking recorded during these dates." : "Start the camera in the sidebar. Your first tracked session will appear here automatically."}
        </p>}
        <div className="overflow-x-auto">
          <table className="mt-5 w-full min-w-[390px] text-right text-sm tabular-nums">
            <thead className="text-slate-400"><tr>
              <th className="py-3 text-left">Day</th><th>Blinks</th><th>Tracked</th><th>Blinks/min</th>
            </tr></thead>
            <tbody>
              {days.map(day => (
                <tr key={localDay(day.date)} className="border-t border-slate-800">
                  <th scope="row" className="py-4 text-left font-medium">
                    {localDay(day.date) === localDay(now) ? "Today" : weekday.format(day.date)}
                  </th>
                  <td className="w-[35%]">
                    <div className="flex items-center gap-2">
                      <div aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                        <div className="h-full rounded-full bg-teal-400" style={{ width: 100 * day.blinks / peak + "%" }} />
                      </div>
                      <span className="min-w-10">{day.ms || day.blinks ? day.blinks.toLocaleString() : "—"}</span>
                    </div>
                  </td>
                  <td>{day.ms ? duration(day.ms) : "—"}</td><td>{average(day)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-700 font-semibold text-teal-200"><tr>
              <th className="pt-4 text-left">7 days</th>
              <td className="pt-4">{total.ms ? total.blinks.toLocaleString() : "—"}</td>
              <td className="pt-4">{duration(total.ms)}</td><td className="pt-4">{average(total)}</td>
            </tr></tfoot>
          </table>
        </div>
        <p className="mt-5 text-xs leading-5 text-slate-400">
          Rates appear after one tracked minute and use total blinks divided by tracked minutes.
          Idle time, calibration and unreliable frames are excluded. The live session counter can therefore be higher.
        </p>
      </section>
      <p className="text-sm text-slate-400">History stays on this device. EyeGuard saves daily counts and tracked time only. No images or video are saved.</p>
    </div>
  );
}
