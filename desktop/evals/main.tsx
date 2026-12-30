import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { addBlink, findSample, newSample } from "./blink/annotations.ts";
import { evaluateBlink, validateSettings, type BlinkResult } from "./blink/evaluateBlink.ts";
import { defaultToleranceMs } from "./config/thresholds.ts";
import { frameTime, openClip, replayPlan, seekPreview, stepFrame } from "./runners/videoRunner.ts";
import { validateDataset, type Dataset, type Sample } from "./schemas/dataset.ts";
import "./style.css";

function download(name: string, data: unknown) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Results({ result, jump }: { result: BlinkResult; jump: (ms: number) => void }) {
  const { score, video, tracking, goals } = result;
  const percent = (value: number | null) => value === null ? "—" : (value * 100).toFixed(1) + "%";
  const ms = (value: number | null) => value === null ? "—" : value.toFixed(1) + " ms";
  const events = [
    ...score.pairs.map(p => ({ actual: p.actualMs, found: p.detectedMs, label: ms(p.offsetMs) })),
    ...score.missedMs.map(actual => ({ actual, found: null, label: "Missed" })),
    ...score.extraMs.map(found => ({ actual: null, found, label: "Extra" })),
  ].sort((a, b) => (a.actual ?? a.found!) - (b.actual ?? b.found!));
  return <section className="panel" aria-label="Blink results">
    <h2>Results · {result.sample.id}</h2>
    {video.irregular && <p className="warning">Uneven or repeated frames. Check the FPS and recording before relying on these scores.</p>}
    {!tracking.tracked && <p className="warning">No usable eye frames. Check lighting and camera position.</p>}
    <div className="stats">
      {(["precision", "recall", "f1"] as const).map(key =>
        <div key={key}>{key === "f1" ? "F1" : key}<strong>{percent(score[key])}</strong>{goals[key]}</div>)}
    </div>
    <p>{score.tp} matched · {score.fn} missed · {score.fp} extra · Count error {score.countError}</p>
    <p>Labelled {score.actualPerMinute.toFixed(2)} / min · Detected {score.detectedPerMinute.toFixed(2)} / min ·
      Absolute rate error {score.absoluteRateError.toFixed(2)} / min</p>
    <p>Mean offset {ms(score.timingMs.bias)} · Mean absolute timing error {ms(score.timingMs.mae)}</p>
    <p>{video.frames} distinct frames from {video.slots} samples · Largest gap {ms(video.maxGapMs)} ·
      {tracking.calls} model calls · {tracking.tracked} usable · {tracking.dark} too dark</p>
    {result.settings.denoise && <p>Low-light noise reduction applied to {tracking.denoisedFrames} frames.</p>}
    <small>Provisional 95% targets. A dash means unmeasured. Positive offsets mean late detection.
      Select a time to inspect the recording.</small>
    {events.length > 0 && <div className="scroll"><table><thead><tr><th>Label (ms)</th><th>Detection (ms)</th><th>Offset</th></tr></thead>
      <tbody>{events.map((event, i) => <tr key={i}>
        {[event.actual, event.found].map((time, j) => <td key={j}>{time === null ? "—" :
          <button className="plain" onClick={() => jump(time)}>{time.toFixed(1)}</button>}</td>)}
        <td>{event.label}</td></tr>)}</tbody></table></div>}
  </section>;
}

function App() {
  const player = useRef<HTMLVideoElement>(null);
  const [file, setFile] = useState<File>();
  const [clip, setClip] = useState<Awaited<ReturnType<typeof openClip>>>();
  const [sample, setSample] = useState<Sample>();
  const [source, setSource] = useState<Dataset>();
  const [threshold, setThreshold] = useState("0.55");
  const [denoise, setDenoise] = useState(false);
  const [tolerance, setTolerance] = useState(String(defaultToleranceMs));
  const [start, setStart] = useState<number>();
  const [time, setTime] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [run, setRun] = useState<AbortController>();
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<BlinkResult>();
  const [loading, setLoading] = useState(false);
  const [seeking, setSeeking] = useState(false);
  const [edge, setEdge] = useState("");
  const navigation = useRef<(number | "previous" | "next")[]>([]);

  useEffect(() => {
    if (!file) return;
    const controller = new AbortController();
    let close: (() => void) | undefined;
    setLoading(true);
    setClip(undefined);
    setSample(undefined);
    setSource(undefined);
    setResult(undefined);
    setTime(0);
    setStart(undefined);
    setMessage("");
    setEdge("");
    setConfirmed(false);
    openClip(player.current!, file, controller.signal).then(opened => {
      close = opened.close;
      setClip(opened);
      setSample(newSample(file.name, opened.durationMs));
    }).catch(e => {
      if (!controller.signal.aborted) setMessage(e.message);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); navigation.current.length = 0; close?.(); };
  }, [file]);

  function currentTime() {
    return Math.max(0, frameTime(player.current!) - clip!.originMs);
  }
  function update(change: Partial<Sample>) {
    setSample({ ...sample!, ...change });
    setConfirmed(false);
    setMessage("");
    setResult(undefined);
  }
  async function jump(destination: number | "previous" | "next") {
    if (!clip || !sample || loading || run) return;
    const queue = navigation.current;
    queue.push(destination);
    if (queue.length > 1) return;
    const video = player.current!;
    const signal = new AbortController().signal;
    video.pause();
    setEdge("");
    setMessage("");
    setSeeking(true);
    try {
      while (queue.length) {
        const request = queue[0];
        if (typeof request === "number") {
          const target = Math.max(0, Math.min(clip.originMs + request + 0.5, clip.durationMs - 0.1));
          await seekPreview(video, target, signal);
        } else {
          const moved = await stepFrame(video, sample.fps, request === "next" ? 1 : -1, signal);
          if (!moved) setEdge(request === "next" ? "Last frame" : "First frame");
        }
        setTime(currentTime());
        queue.shift();
      }
    } catch (e) { setMessage((e as Error).message); }
    finally { queue.length = 0; setSeeking(false); }
  }
  function mark() {
    const video = player.current!;
    video.pause();
    try {
      const now = currentTime();
      setTime(now);
      setMessage("");
      setConfirmed(false);
      setResult(undefined);
      if (start === undefined) setStart(now);
      else {
        update({ blinks: addBlink(sample!.blinks!, start, now) });
        setStart(undefined);
      }
    } catch (e) { setMessage((e as Error).message); }
  }
  async function importLabels(input: File) {
    setLoading(true);
    setMessage("");
    setConfirmed(false);
    setResult(undefined);
    try {
      const { dataset, sample: found } = findSample(JSON.parse(await input.text()), file!.name, clip!.durationMs);
      setSource(dataset);
      setSample(found);
      setStart(undefined);
    } catch (e) { setMessage((e as Error).message); }
    finally { setLoading(false); }
  }
  async function submit(saveOnly: boolean) {
    setMessage("");
    try {
      if (!confirmed || !sample || !clip || !file || start !== undefined) return;
      const dataset = source ?? { schemaVersion: 1, datasetVersion: "pilot-v1", samples: [sample] };
      validateDataset(dataset);
      replayPlan(sample, clip.durationMs);
      if (saveOnly) return download(sample.id + ".labels.json", dataset);
      const settings = { threshold: Number(threshold), toleranceMs: tolerance === "" ? NaN : Number(tolerance), denoise };
      validateSettings(settings);
      player.current!.pause();
      const controller = new AbortController();
      setRun(controller);
      setProgress(0);
      setResult(undefined);
      const output = await evaluateBlink(file, sample, settings, controller.signal, setProgress);
      setResult(output);
    } catch (e) {
      setMessage((e as Error).name === "AbortError" ? "Evaluation stopped." : (e as Error).message);
    } finally { setRun(undefined); }
  }

  const busy = !!run || loading || seeking;
  const canStep = !run && !loading && !!sample?.fps;
  const ready = confirmed && start === undefined && !busy;
  return <>
    <header><b>BlinkSentry</b><span>Local evaluation</span></header>
    <h1>Blink evaluation</h1>
    <p>Compare your own blink labels with the desktop detector. Video stays in this browser.</p>
    <section className="panel">
      <div className="row">
        <label>Recording<input disabled={busy} type="file" accept="video/*" onChange={e => {
          const next = e.target.files?.[0];
          if (next) setFile(next);
          e.target.value = "";
        }} /></label>
        {clip && <label>Saved manifest (optional)<input disabled={busy} type="file" accept=".json" onChange={e => {
          const next = e.target.files?.[0];
          if (next) void importLabels(next);
          e.target.value = "";
        }} /></label>}
      </div>
      <small>{file ? file.name : "Choose a seekable MP4 or WebM. Use an anonymous filename such as normal-01.mp4."}
        {clip && " · " + (clip.durationMs / 1000).toFixed(3) + " s"}</small>
    </section>
    <div className="layout" hidden={!sample}>
      <section className="panel">
        <video ref={player} controls={!run} muted playsInline onSeeking={() => setEdge("")} onPlay={() => setEdge("")} onTimeUpdate={() => {
          if (clip && !seeking && player.current!.readyState >= 2) setTime(currentTime());
        }} />
        {sample && <>
          <div className="row">
            <button disabled={!canStep} onClick={() => jump("previous")}>Previous frame</button>
            <strong aria-live="polite">{time.toFixed(1)} ms</strong>
            <button disabled={!canStep} onClick={() => jump("next")}>Next frame</button>
            <span role="status">{seeking ? "Seeking…" : edge}</span>
          </div>
          {!source && <>
            <p>Pause at the first closing frame. Mark it, then advance until both eyes reopen and mark again.</p>
            <div className="row">
              <button disabled={busy} className="primary" onClick={mark}>{start === undefined ? "Mark closing" : "Mark reopening"}</button>
              {start !== undefined && <button disabled={busy} onClick={() => setStart(undefined)}>Cancel {start.toFixed(1)} ms</button>}
            </div>
          </>}
          <h2>Labelled blinks · {sample.blinks!.length}</h2>
          <div className="scroll">{sample.blinks!.map((b, i) =>
            <div className="row" key={b.startMs}>
              <button className="plain" disabled={busy} onClick={() => jump(b.startMs)}>{b.startMs.toFixed(1)} → {b.endMs.toFixed(1)} ms</button>
              {!source && <button disabled={busy} onClick={() => update({ blinks: sample.blinks!.filter((_, n) => n !== i) })}>Remove</button>}
            </div>)}</div>
        </>}
      </section>
      {sample && <section className="panel">
        <h2>{source ? "Saved labels · " + source.datasetVersion : "Recording details"}</h2>
        <fieldset disabled={busy || !!source}>
          <label>Clip ID<input value={sample.id} onChange={e => update({ id: e.target.value })} /></label>
          <label>Recording FPS<input type="number" step="any" min="1" max="240" value={sample.fps || ""} onChange={e => update({ fps: Number(e.target.value) })} /></label>
          <label>Lighting<select value={sample.lighting} onChange={e => update({ lighting: e.target.value as Sample["lighting"] })}>
            {["normal","low","bright","mixed"].map(l => <option key={l}>{l}</option>)}</select></label>
          <label><input type="checkbox" checked={sample.glasses} onChange={e => update({ glasses: e.target.checked })} /> Glasses</label>
        </fieldset>
        <small>{sample.participantId} · {sample.cameraId} · {sample.split} · Uncalibrated</small>
        {sample.split === "held-out" && <p className="warning">Held-out recording. Use only for a final check with fixed settings.</p>}
        <h2>Scoring settings</h2>
        <fieldset disabled={busy}>
          <label>Threshold<input type="number" min=".25" max=".8" step=".05" value={threshold} onChange={e => {setThreshold(e.target.value); setResult(undefined);}} /></label>
          <label>Tolerance (± ms)<input type="number" min="0" value={tolerance} onChange={e => {setTolerance(e.target.value); setResult(undefined);}} /></label>
        </fieldset>
        <label className="confirm"><input type="checkbox" disabled={busy} checked={denoise}
          onChange={e => { setDenoise(e.target.checked); setResult(undefined); }} /> Reduce low-light noise</label>
        <label className="confirm"><input type="checkbox" disabled={busy || start !== undefined} checked={confirmed}
          onChange={e => setConfirmed(e.target.checked)} /> I verified the FPS and reviewed the full clip. {sample.blinks!.length} blinks labelled.</label>
        <div className="row">
          {!source && <button disabled={!ready} onClick={() => submit(true)}>Save labels</button>}
          {run ? <button onClick={() => run.abort()}>Stop evaluation</button>
            : <button className="primary" disabled={!ready} onClick={() => submit(false)}>Evaluate blinks</button>}
        </div>
        {run && <div role="status"><progress value={progress} max="1" />
          {progress ? "Analysing frames · " + Math.floor(progress * 100) + "%" : "Loading local model…"}</div>}
        <small>Save labels before switching videos or closing this tab. Keep all downloads private.</small>
      </section>}
    </div>
    {loading && <p role="status">Opening recording or labels…</p>}
    {message && <p role="alert" className="warning">{message}</p>}
    {result && <>
      <Results result={result} jump={jump} />
      <button onClick={() => download(result.sample.id + ".results.json", {
        datasetVersion: source?.datasetVersion ?? "pilot-v1", ...result,
      })}>Save results as JSON</button>
    </>}
  </>;
}

createRoot(document.getElementById("root")!).render(<App />);
