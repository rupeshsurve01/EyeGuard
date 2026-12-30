import {
  distanceBands,
  distanceIndicator,
  MAX_DISTANCE_CM,
  type DistanceReading,
} from "../lib/viewingDistance";
import type { DistanceOptions } from "../lib/distanceReminder";

export default function ViewingDistance({ reading, live }: {
  reading: DistanceReading;
  live: boolean;
}) {
  const indicator = distanceIndicator(live ? reading.cm : null);
  return (
    <section className="distance-card surface" aria-labelledby="distance-title">
      <div className="distance-heading">
        <h2 id="distance-title">Viewing distance</h2>
        {indicator ? (
          <div className="distance-value" data-tone={indicator.tone}>
            <strong>~{indicator.cm} cm</strong>
            <span>{indicator.label}</span>
          </div>
        ) : (
          <div className="distance-value"><strong>— cm</strong><span>{live ? reading.message : "Estimated from camera"}</span></div>
        )}
      </div>
      <div className="distance-scale" aria-hidden="true">
        <div className="distance-track">
          {distanceBands.map(band => (
            <span key={band.start} data-tone={band.tone}
              style={{ left: (band.start / MAX_DISTANCE_CM) * 100 + "%" }} />
          ))}
        </div>
        {indicator && (
          <i className="distance-marker" style={{ left: indicator.position + "%" }} />
        )}
        <div className="distance-ticks">
          {[0, 25, 50, 70, 100, MAX_DISTANCE_CM].map(value => (
            <span key={value} style={{ left: (value / MAX_DISTANCE_CM) * 100 + "%" }}>
              {value}{value === MAX_DISTANCE_CM && " cm"}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

export function DistanceSettings({ options, onOptions, fov, onFov }: {
  options: DistanceOptions;
  onOptions: (options: DistanceOptions) => void;
  fov: number | null;
  onFov: (value: number | null) => void;
}) {
  return (
    <>
      <label>
        Horizontal camera angle
        <select value={fov ?? ""} onChange={e => onFov(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Unknown (assume 70°)</option>
          {Array.from({ length: 81 }, (_, i) => (
            <option key={i} value={i + 30}>{i + 30}°</option>
          ))}
        </select>
        <small>Distance is approximate. Change this only if you know your camera's angle.</small>
      </label>
      {options.enabled && (["near", "close"] as const).map(key => {
        const min = key === "near" ? options.close + 1 : 10;
        const max = key === "near" ? 80 : options.near - 1;
        return (
          <label key={key}>
            {key === "near" ? "After 30 seconds below" : "After 15 seconds below"}
            <select value={options[key]}
              onChange={e => onOptions({ ...options, [key]: Number(e.target.value) })}>
              {Array.from({ length: max - min + 1 }, (_, i) => (
                <option key={i} value={i + min}>{i + min} cm</option>
              ))}
            </select>
          </label>
        );
      })}
    </>
  );
}
