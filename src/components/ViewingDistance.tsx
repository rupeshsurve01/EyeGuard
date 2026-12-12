import {
  distanceBands,
  distanceIndicator,
  MAX_DISTANCE_CM,
  type DistanceReading,
} from "../lib/viewingDistance";
import { distanceMessage, type DistanceOptions } from "../lib/distanceReminder";
import { notify } from "../lib/notify";

export default function ViewingDistance({
  reading,
  checks,
  live,
  fov,
  onFov,
  options,
  reminderStatus,
  desktop,
  onOptions,
}: {
  reading: DistanceReading;
  checks: string[];
  live: boolean;
  fov: number | null;
  onFov: (value: number | null) => void;
  options: DistanceOptions;
  reminderStatus: string;
  desktop: boolean;
  onOptions: (value: DistanceOptions) => void;
}) {
  const indicator = distanceIndicator(live ? reading.cm : null);
  return (
    <section className="distance-card" aria-labelledby="distance-title">
      <div className="distance-heading">
        <div>
          <h3 id="distance-title">
            Camera distance <span>Experimental</span>
          </h3>
          <p>
            {live ? reading.message : "Start the camera to estimate distance"}
          </p>
        </div>
        <div
          className="distance-value"
          data-tone={indicator?.tone ?? "neutral"}
        >
          <strong>{indicator ? `~${indicator.cm} cm` : "—"}</strong>
          <span>
            {indicator?.label ?? (live ? "Distance unavailable" : "Camera off")}
          </span>
        </div>
      </div>
      {live && (
        <div className="distance-scale" aria-hidden="true">
          <div className="distance-track">
            {indicator &&
              distanceBands.map((band) => (
                <span
                  key={band.start}
                  data-tone={band.tone}
                  style={{ left: `${(band.start / MAX_DISTANCE_CM) * 100}%` }}
                />
              ))}
          </div>
          {indicator && (
            <i
              className="distance-marker"
              style={{ left: `${indicator.position}%` }}
            />
          )}
          <div className="distance-ticks">
            {[0, 25, 50, 70, 100, MAX_DISTANCE_CM].map((value) => (
              <span
                key={value}
                style={{ left: `${(value / MAX_DISTANCE_CM) * 100}%` }}
              >
                {value}
                {value === MAX_DISTANCE_CM && " cm"}
              </span>
            ))}
          </div>
        </div>
      )}
      <p className="distance-note">
        {fov === null
          ? "Rough estimate · camera lens unknown. Uses an assumed 70° viewing angle and may be substantially off."
          : "Approximate estimate using your camera viewing angle. Accuracy has not been verified."}
      </p>
      <div className="mt-4">
        <label className="inline-flex cursor-pointer items-center gap-2 font-medium">
          <input
            type="checkbox"
            checked={options.enabled}
            onChange={(e) =>
              onOptions({ ...options, enabled: e.target.checked })
            }
          />
          Remind me when I sit too close
        </label>
        {options.enabled && (
          <>
            <p className="mt-2 font-medium">
              {live
                ? reminderStatus
                : "Start the camera for automatic reminders."}
            </p>
            <button
              type="button"
              className="my-2 underline underline-offset-4"
              onClick={() =>
                void notify(
                  { ...distanceMessage, title: "Test distance reminder" },
                  () => true,
                  desktop,
                )
              }
            >
              Test notification
            </button>
            {!desktop && (
              <p className="distance-note">
                Desktop notifications are off. Reminders appear inside EyeGuard.
              </p>
            )}
            <p className="distance-note">
              Below {options.near} cm for 30 seconds or below {options.close} cm
              for 15 seconds. At most one distance reminder every 15 minutes.
            </p>
            <details className="distance-options">
              <summary>Adjust distance limits</summary>
              <div className="flex flex-wrap gap-4">
                {(["near", "close"] as const).map((key) => {
                  const min = key === "near" ? options.close + 1 : 10;
                  const max = key === "near" ? 80 : options.near - 1;
                  return (
                    <label key={key}>
                      {key === "near" ? "30-second limit" : "15-second limit"}
                      <select
                        value={options[key]}
                        onChange={(e) =>
                          onOptions({
                            ...options,
                            [key]: Number(e.target.value),
                          })
                        }
                      >
                        {Array.from({ length: max - min + 1 }, (_, i) => (
                          <option key={i + min} value={i + min}>
                            {i + min} cm
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
              <p>
                Limits use the estimate before rounding. Brief tracking gaps
                pause timing. Gaps longer than two seconds reset it.
              </p>
            </details>
          </>
        )}
      </div>
      {live && (
        <details className="distance-options">
          <summary>Why does the reading disappear?</summary>
          <p>
            Checks that interrupted readings in the last five seconds. Brief
            blinks are normal.
          </p>
          {checks.length ? (
            <ul className="list-disc pl-5">
              {checks.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : (
            <p>No recent tracking interruptions.</p>
          )}
        </details>
      )}
      <details className="distance-options">
        <summary>About this estimate</summary>
        <p>
          The colour guide uses the displayed distance. Its 50–70 cm target
          assumes your camera is beside the screen. Changing reminder limits
          only affects alerts.
        </p>
        <p>
          EyeGuard uses iris size for the starting estimate, then tracks the
          spacing between your outer eye corners. For screen distance, place the
          camera beside your screen. A phone elsewhere measures distance to the
          phone.
        </p>
        <p>
          Face forward with both eyes clearly visible. The last reading stays
          briefly during a blink. Turning away or losing tracking hides it.
          Glasses, lighting, zoom and camera cropping can affect the result.
        </p>
        <p>
          At close range, keep your whole face and both eyes in frame. If the
          camera cannot focus or track your face, move back slightly. Smaller
          display steps below 25 cm do not mean higher accuracy.
        </p>
        <label htmlFor="distance-fov">
          Camera horizontal viewing angle (optional)
        </label>
        <select
          id="distance-fov"
          value={fov === null ? "" : String(fov)}
          onChange={(e) =>
            onFov(e.target.value === "" ? null : Number(e.target.value))
          }
        >
          <option value="">Unknown — use rough estimate</option>
          {Array.from({ length: 81 }, (_, i) => i + 30).map((degrees) => (
            <option key={degrees} value={degrees}>
              {degrees}° horizontal
            </option>
          ))}
        </select>
        <p>
          Changing this angle recalculates distance even if you sit still. Only
          change it if you know the horizontal angle for your current video
          mode. A diagonal angle is different. This setting is saved for this
          camera.
        </p>
      </details>
    </section>
  );
}
