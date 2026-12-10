import type { DistanceReading } from "../lib/viewingDistance";

export default function ViewingDistance({
  reading,
  checks,
  live,
  fov,
  onFov,
}: {
  reading: DistanceReading;
  checks: string[];
  live: boolean;
  fov: number | null;
  onFov: (value: number | null) => void;
}) {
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
        <strong>
          {live && reading.cm !== null ? `~${reading.cm} cm` : "—"}
        </strong>
      </div>
      <p className="distance-note">
        {fov === null
          ? "Rough estimate · camera lens unknown. Uses an assumed 70° viewing angle and may be substantially off."
          : "Approximate estimate using your camera viewing angle. Accuracy has not been verified."}
      </p>
      {live && <details className="distance-options">
        <summary>Why does the reading disappear?</summary>
        <p>Checks that interrupted readings in the last five seconds. Brief blinks are normal.</p>
        {checks.length ? <ul className="list-disc pl-5">
          {checks.map(message => <li key={message}>{message}</li>)}
        </ul> : <p>No recent tracking interruptions.</p>}
      </details>}
      <details className="distance-options">
        <summary>About this estimate</summary>
        <p>
          EyeGuard uses iris size for the starting estimate, then tracks the spacing between your outer eye corners. For screen
          distance, place the camera beside your screen. A phone elsewhere
          measures distance to the phone.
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
          Changing this angle recalculates distance even if you sit still. Only change it if you know the horizontal angle for your current
          video mode. A diagonal angle is different. This setting is saved for
          this camera.
        </p>
      </details>
    </section>
  );
}

Distance stability during changes in eye opening

With both outer eye corners visible, EyeGuard learns a reference from at least
five accepted frames spanning half a second. It takes the median of iris-based
distance times eye-corner spacing, then divides that reference by current
spacing to follow movement. This reduces drift from changes in apparent iris
size. When corners are cropped, usable irises can still give a labelled
iris-only estimate. The reference stays in memory and resets on camera or
lens-setting changes, prolonged tracking loss or frame interruption.
Initial iris measurements and the assumed camera angle still affect accuracy.

### Optional distance reminders

Enable reminders under Camera distance. The adjustable defaults are below
40 cm for 30 tracked seconds or below 25 cm for 15 tracked seconds. Both
share a 15-minute cooldown saved locally after dispatch. Test notification
bypasses the cooldown without starting it. Brief tracking gaps pause timing.
Gaps over two seconds, stopped frames, idle time and calibration reset it.
The camera estimate is approximate
and the limits are preferences. Desktop reminders use the existing gentle
overlay. With desktop delivery disabled, reminders appear inside EyeGuard.
