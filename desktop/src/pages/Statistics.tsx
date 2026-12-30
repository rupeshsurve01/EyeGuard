import { usePrivacy } from "../components/Privacy";
import BlinkTrends from "../components/BlinkTrends";
import { useEffect, useState } from "react";
import {
  CLOSE_CM, closePercent, distanceTotal, duration, formatPercent, historyStore,
  localDay, rate, shiftDay, type Day, type DistanceTotals,
} from "../lib/blinkHistory";

function closeTime(distance?: DistanceTotals) {
  return distance?.ms ? duration(distance.closeMs) : "—";
}

function DistanceSummary({ distance }: { distance?: DistanceTotals }) {
  const percent = closePercent(distance);
  return (
    <section aria-labelledby="distance-summary" className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <h2 id="distance-summary" className="text-lg font-semibold">Camera distance today</h2>
      {percent === null || !distance ? (
        <p className="mt-2 text-sm text-slate-400">
          No distance readings saved for today.
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
            <p><strong className="text-2xl font-semibold">{closeTime(distance)}</strong> below {CLOSE_CM} cm</p>
            <p className="text-sm text-slate-300">
              {formatPercent(percent)} of {duration(distance.ms)} measured
            </p>
          </div>
          <div aria-hidden="true" className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full bg-[#d97d39]" style={{ width: percent + "%" }} />
          </div>
        </>
      )}
      <p className="mt-3 text-xs leading-5 text-slate-400">
        Only active time with a clear camera estimate counts. The {CLOSE_CM} cm cutoff stays the same when you change reminder limits.
      </p>
    </section>
  );
}

const label = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });
const button = "rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800 disabled:opacity-40";

function average(day: Day) {
  return rate(day)?.toFixed(1) ?? "—";
}

export default function Statistics() {
  const { choices } = usePrivacy();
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
  const weekDistance = distanceTotal(days);
  const total = days.reduce((sum, day) => ({
    ms: sum.ms + day.ms, blinks: sum.blinks + day.blinks,
  }), { ms: 0, blinks: 0 });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-300">Today · {label.format(now)}</p>
        <h1 className="mt-1 text-3xl font-bold">Blink and distance history</h1>
        <p className="mt-2 text-sm text-slate-400">{choices.retention === 0
          ? "Saving is off. You can enable daily history in Settings."
          : "Daily totals include periods of reliable tracking while saving is on."}</p>
      </div>
      {historyStore.storageError && <p role="alert" className="text-amber-300">
        BlinkSentry could not read or save some history. Totals may be incomplete.
      </p>}
      <div className="grid gap-3 lg:grid-cols-3">
        {[
          ["Detected blinks", today.ms || today.blinks ? today.blinks.toLocaleString() : "—"],
          ["Blink tracking time", duration(today.ms)],
          ["Average blinks/min", average(today)],
        ].map(([name, value]) => (
          <div key={name} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <p className="text-sm text-slate-400">{name}</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <DistanceSummary distance={today.distance} />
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
        {!total.ms && !weekDistance.ms && <p className="mt-5 rounded-lg bg-slate-800 p-3 text-sm text-slate-300">
          {offset || !choices.retention ? "No tracking recorded during these dates."
            : choices.camera ? "Start the camera to begin recording daily totals."
            : "Enable camera features in Settings to begin tracking."}
        </p>}
        <div className="overflow-x-auto">
          <table className="mt-5 w-full min-w-[655px] text-right text-sm tabular-nums">
            <thead className="text-slate-400"><tr>
              <th className="py-3 text-left">Day</th><th>Blinks</th><th>Blink tracking</th><th>Blinks/min</th>
              <th>Distance tracking</th><th>Below {CLOSE_CM} cm</th>
            </tr></thead>
            <tbody>
              {days.map(day => (
                <tr key={localDay(day.date)} className="border-t border-slate-800">
                  <th scope="row" className="py-4 text-left font-medium">
                    {localDay(day.date) === localDay(now) ? "Today" : weekday.format(day.date)}
                  </th>
                  <td className="w-[20%]">
                    <div className="flex items-center gap-2">
                      <div aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                        <div className="h-full rounded-full bg-teal-400" style={{ width: 100 * day.blinks / peak + "%" }} />
                      </div>
                      <span className="min-w-10">{day.ms || day.blinks ? day.blinks.toLocaleString() : "—"}</span>
                    </div>
                  </td>
                  <td>{day.ms ? duration(day.ms) : "—"}</td><td>{average(day)}</td>
                  <td>{day.distance ? duration(day.distance.ms) : "—"}</td>
                  <td>{closeTime(day.distance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-700 font-semibold text-teal-200"><tr>
              <th className="pt-4 text-left">7 days</th>
              <td className="pt-4">{total.ms ? total.blinks.toLocaleString() : "—"}</td>
              <td className="pt-4">{duration(total.ms)}</td><td className="pt-4">{average(total)}</td>
              <td className="pt-4">{weekDistance.ms ? duration(weekDistance.ms) : "—"}</td>
              <td className="pt-4">{closeTime(weekDistance)}</td>
            </tr></tfoot>
          </table>
        </div>
        <p className="mt-5 text-xs leading-5 text-slate-400">
          Blink and distance tracking can cover different amounts of time. A dash means no usable data.
          Distance uses the estimate before rounding. Idle time and calibration are excluded.
        </p>
      </section>
      <p className="text-sm text-slate-400">Saved history stays on this PC. You can change retention or delete daily summaries in Settings.</p>
    </div>
  );
}
