import { useState } from "react";
import { CLOSE_CM, closePercent, duration, formatPercent, localDay, rate, type Day } from "../lib/blinkHistory";

const distanceMetric = `Time below ${CLOSE_CM} cm (%)` as const;
const metrics = ["Blinks/min", "Total blinks", "Minutes tracked", distanceMetric] as const;
type Metric = typeof metrics[number];

function value(day: Day, metric: Metric) {
  if (metric === distanceMetric) return closePercent(day.distance);
  if (metric === "Blinks/min") return rate(day);
  if (!day.ms && !day.blinks) return null;
  return metric === "Total blinks" ? day.blinks : day.ms / 60000;
}

export default function BlinkTrends({ days }: { days: (Day & { date: Date })[] }) {
  const [metric, setMetric] = useState<Metric>("Blinks/min");
  const [selected, select] = useState(0);
  const values = days.map(day => value(day, metric));
  const showDistance = metric === distanceMetric;
  const peak = showDistance ? 100 : Math.max(1, ...values.map(n => n ?? 0));
  const day = days[selected];
  const format = (n: number | null) => n === null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: 1 });

  return (
    <div className="mt-5 rounded-xl bg-slate-950/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Seven-day trend</h3>
        <select aria-label="Chart measurement" value={metric}
          onChange={e => setMetric(e.target.value as Metric)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm">
          {metrics.map(m => <option key={m}>{m}</option>)}
        </select>
      </div>
      <div className="mt-4 grid grid-cols-7 gap-1">
        {days.map((d, i) => {
          const n = values[i];
          const date = d.date.toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
          return (
            <button key={localDay(d.date)} type="button" aria-pressed={selected === i}
              aria-label={date + ", " + (n === null ? "Insufficient data" : format(n) + " " + metric)}
              onClick={() => select(i)}
              className={"rounded-lg px-1 py-2 text-xs tabular-nums hover:bg-slate-800 focus-visible:outline-teal-300 " +
                (selected === i ? "bg-teal-400/10 text-teal-200" : "text-slate-300")}>
              <span>{showDistance && n !== null ? formatPercent(n) : format(n)}</span>
              <span className="mt-2 flex h-32 items-end justify-center border-b border-slate-700">
                {n !== null && n > 0 && <span className={"w-1/2 max-w-12 rounded-t " + (showDistance ? "bg-[var(--chart-orange)]" : "bg-teal-400")}
                  style={{ height: Math.max(1, n / peak * 100) + "%" }} />}
              </span>
              <span className="mt-2 block">{date}</span>
            </button>
          );
        }).reverse()}
      </div>
      {showDistance ? <p className="mt-4 text-sm text-slate-200">
        {day.date.toLocaleDateString()} · {day.distance
          ? `${duration(day.distance.closeMs)} below ${CLOSE_CM} cm out of ${duration(day.distance.ms)} measured`
          : "No distance readings"}
      </p> : <p className="mt-4 text-sm text-slate-200">
        {day.date.toLocaleDateString()} · {day.ms || day.blinks
          ? day.blinks.toLocaleString() + " blinks in " + format(day.ms / 60000) + " tracked minutes"
          : "No tracking recorded"}
        {rate(day) !== null && " · " + format(rate(day)) + " blinks/min"}
      </p>}
      <p className="mt-1 text-xs text-slate-400">Select a day for details. A dash means insufficient data. Rates need one tracked minute.</p>
    </div>
  );
}
