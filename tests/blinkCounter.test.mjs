import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

// Compile the pure counter in memory, without requiring a browser or webcam.
const source = readFileSync(new URL("../src/lib/blinkCounter.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ES2020 } });
const { BlinkCounter, eyeGaps, EYE_POINTS } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

function calibrated() {
  const c = new BlinkCounter();
  c.setThreshold(0.25);
  for (let t = 0; t < 400; t += 33) c.update(0.05, 0.06, t, [0.30, 0.28]);
  return c;
}

test("weak single-frame blink counts when both eyelids narrow and reopen", () => {
  const c = calibrated();
  c.update(0.19, 0.18, 430, [0.15, 0.14]);
  assert.equal(c.total, 0);
  c.update(0.06, 0.05, 447, [0.3, 0.28]);
  assert.equal(c.total, 1);
});

test("adjacent eye score peaks count once", () => {
  const c = calibrated();
  c.update(0.45, 0.12, 430);
  c.update(0.13, 0.44, 463);
  c.update(0.05, 0.05, 496);
  assert.equal(c.total, 1);
});

test("rejects a one-sided narrowing, weak noise and separated peaks", () => {
  const c = calibrated();
  c.update(0.20, 0.19, 430, [0.12, 0.28]);
  c.update(0.05, 0.05, 465, [0.30, 0.28]);
  c.update(0.05, 0.05, 500, [0.12, 0.12]);
  c.update(0.05, 0.05, 535, [0.30, 0.28]);
  c.update(0.4, 0.05, 570);
  c.update(0.05, 0.4, 670);
  c.update(0.05, 0.05, 710);
  assert.equal(c.total, 0);
});

test("tracking loss cancels a geometry-assisted blink", () => {
  const c = calibrated();
  c.update(0.2, 0.2, 430, [0.12, 0.12]);
  c.update(null, null, 463);
  c.update(0.05, 0.05, 496, [0.3, 0.28]);
  assert.equal(c.total, 0);
});

test("eye ratio accounts for rectangular frames and ignores unusable points", () => {
  const face = [];
  const shape = [[0,0],[0.03,0],[0.07,0],[0.1,0],[0.07,0.05],[0.03,0.05]];
  EYE_POINTS.forEach((id,i) => {
    const [x,y] = shape[i%6];
    face[id] = {x,y};
  });
  assert.deepEqual(eyeGaps(face, 1000, 500), [0.25,0.25]);
  assert.equal(eyeGaps(face, 50, 25), undefined);
  assert.equal(eyeGaps([], 1000, 500), undefined);
});

function blink(counter, start) {
  counter.update(0.1, 0.1, start);
  counter.update(0.9, 0.9, start + 50);
  counter.update(0.9, 0.9, start + 100);
  counter.update(0.1, 0.1, start + 150);
}

test("strong bilateral closure lasting one 60 fps frame counts once", () => {
  const c = new BlinkCounter();
  c.update(0.05, 0.05, 0);
  c.update(0.8, 0.9, 17);
  c.update(0.05, 0.05, 34);
  assert.equal(c.total, 1);
});

test("partial narrowing plus a rise in both scores catches a weak fast blink", () => {
  const c = calibrated();
  c.update(0.17, 0.16, 430, [0.22, 0.20], 9010);
  c.update(0.05, 0.05, 447, [0.30, 0.28], 9090);
  assert.equal(c.total, 1);
  assert.match(c.lastDecision, /17 ms/);
  assert.equal(c.lastMinute(69089), 1);
  assert.equal(c.lastMinute(69090), 0);
});

test("partial narrowing without a rise in both scores is ignored", () => {
  const c = calibrated();
  c.update(0.18, 0.07, 430, [0.22, 0.20]);
  c.update(0.05, 0.05, 463, [0.30, 0.28]);
  assert.equal(c.total, 0);
});

test("steady elevated resting scores do not validate a partial dip", () => {
  const c = new BlinkCounter();
  c.setThreshold(0.25);
  for (let t = 0; t < 400; t += 33) c.update(0.14, 0.14, t, [0.3, 0.28]);
  c.update(0.17, 0.16, 430, [0.22, 0.20]);
  c.update(0.14, 0.14, 463, [0.3, 0.28]);
  assert.equal(c.total, 0);
});

test("counts a brief closure sampled at 30 fps", () => {
  const c = new BlinkCounter();
  c.update(0.1, 0.1, 0);
  c.update(0.8, 0.8, 33);
  c.update(0.1, 0.1, 66);
  assert.equal(c.total, 1);
});

test("higher sensitivity catches weaker bilateral closures but ignores winks", () => {
  const c = new BlinkCounter();
  const weak = t => {
    c.update(0.08, 0.09, t);
    c.update(0.42, 0.46, t + 50);
    c.update(0.08, 0.09, t + 100);
  };
  weak(0);
  assert.equal(c.total, 0);
  c.setThreshold(0.4);
  weak(400);
  assert.equal(c.total, 1);
  c.update(0.75, 0.12, 650);
  c.update(0.08, 0.09, 720);
  assert.equal(c.total, 1);
});

test("changing sensitivity clears a pending closure and preserves totals", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  c.update(0.8, 0.8, 350);
  c.setThreshold(0.4);
  c.update(0.1, 0.1, 430);
  assert.equal(c.total, 1);
  assert.equal(c.lastMinute(430), 1);
});

test("counts a complete blink once and supports repeated blinks", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  c.update(0.1, 0.1, 200);
  assert.equal(c.total, 1);
  blink(c, 400);
  assert.equal(c.total, 2);
});
test("requires an open baseline and ignores winks", () => {
  const c = new BlinkCounter();
  c.update(0.9, 0.9, 0);
  c.update(0.1, 0.1, 100);
  c.update(0.9, 0.1, 150);
  c.update(0.1, 0.1, 250);
  assert.equal(c.total, 0);
});
test("discards interrupted sequences and stale frames", () => {
  for (const loss of [null, NaN]) {
    const c = new BlinkCounter();
    c.update(0.1, 0.1, 0);
    c.update(0.9, 0.9, 50);
    c.update(loss, loss, 100);
    c.update(0.1, 0.1, 150);
    assert.equal(c.total, 0);
  }
  const c = new BlinkCounter();
  c.update(0.1, 0.1, 0);
  c.update(0.9, 0.9, 50);
  c.update(0.1, 0.1, 400);
  assert.equal(c.total, 0);
});
test("rejects short noise and prolonged eye closure", () => {
  const c = new BlinkCounter();
  c.update(0.1, 0.1, 0);
  c.update(0.9, 0.9, 50);
  c.update(0.1, 0.1, 60);
  assert.equal(c.total, 0);
  c.update(0.9, 0.9, 100);
  for (let t = 200; t < 900; t += 100) c.update(0.9, 0.9, t);
  c.update(0.1, 0.1, 900);
  assert.equal(c.total, 0);
});
test("hysteresis and cooldown suppress duplicate counts", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  c.update(0.9, 0.9, 170);
  c.update(0.4, 0.4, 200);
  c.update(0.1, 0.1, 220);
  assert.equal(c.total, 1);
});
test("rolling minute expires old blinks without losing the session total", () => {
  const c = new BlinkCounter();
  blink(c, 0);
  blink(c, 1000);
  assert.equal(c.lastMinute(60_150), 1);
  assert.equal(c.lastMinute(61_150), 0);
  assert.equal(c.total, 2);
});

test("shallow fast blinks count on recovery at 15, 30 and 60 fps", () => {
  for (const fps of [15, 30, 60]) {
    for (const frames of [1, 2]) {
      const c = new BlinkCounter();
      for (let i = 0; i <= 15 + frames; i++) {
        const dip = i >= 15 && i < 15 + frames;
        c.update(dip ? 0.22 : 0.06, dip ? 0.24 : 0.07, i * 1000 / fps,
          dip ? [0.216, 0.20] : [0.30, 0.28], 8000 + i);
        assert.equal(c.total, i === 15 + frames ? 1 : 0, `${fps} fps, ${frames} frames, sample ${i}`);
      }
      assert.equal(c.lastMinute(8000 + 15 + frames + 60_000), 0);
    }
  }
});

test("one-frame score just above threshold uses the matching dip as evidence at 60 fps", () => {
  const c = new BlinkCounter();
  for (let i = 0; i <= 18; i++) {
    const score = i === 15 ? 0.59 : 0.05;
    c.update(score, score, i * 17, i === 15 ? [0.21, 0.21] : [0.30, 0.30]);
  }
  assert.equal(c.total, 1);
});

test("a steady partial opening can be the resting position at high or normal sensitivity", () => {
  for (const [sensitivity, rest] of [[0.25, 0.41], [0.55, 0.59]]) {
    const c = new BlinkCounter();
    c.setThreshold(sensitivity);
    for (let i = 0; i < 65; i++) {
      const blink = i === 17 || i === 48;
      const score = blink ? rest + 0.25 : rest;
      c.update(score, score - 0.04, i * 33, blink ? [0.065, 0.06] : [0.15, 0.14]);
      assert.equal(c.total, Number(i > 17) + Number(i > 48));
    }
  }
});

test("a new head angle cancels the pending blink and learns a smaller opening", () => {
  const c = new BlinkCounter();
  for (let i = 0; i < 50; i++) {
    const tilted = i >= 14 && i < 34;
    const blink = i === 13 || i === 26 || i === 47;
    const score = blink ? 0.88 : tilted ? 0.61 : 0.06;
    const gap = blink ? 0.055 : tilted ? 0.14 : 0.30;
    c.update(score, score, i * 33, [gap, gap], i * 33, tilted ? 0.24 : 0);
    assert.equal(c.total, Number(i > 26) + Number(i > 47));
  }
});

test("gradual head tilts alone do not count at normal or high sensitivity", () => {
  for (const sensitivity of [0.25, 0.55]) {
    for (const frames of [1, 6, 12]) {
      const c = new BlinkCounter();
      c.setThreshold(sensitivity);
      for (let i = 0; i < 90; i++) {
        const tilt = Math.min(1, Math.max(0, Math.min(i - 30, 32 + 2 * frames - i) / frames));
        const score = 0.06 + 0.54 * tilt;
        const gap = 0.28 - 0.14 * tilt;
        c.update(score, score, i * 33, [gap, gap], i * 33, tilt * 0.12);
      }
      assert.equal(c.total, 0);
    }
  }
});

test("the fast path rejects winks, head motion, noisy scores and missing frames", () => {
  for (const [left, right, gaps, pitch, end] of [
    [0.22, 0.06, [0.21, 0.21], 0, 66],
    [0.22, 0.22, [0.30, 0.21], 0, 66],
    [0.22, 0.22, [0.21, 0.21], 0.10, 66],
    [0.10, 0.10, [0.21, 0.21], 0, 66],
    [0.22, 0.22, [0.21, 0.21], 0, 205],
    [0.22, 0.22, [0.21, 0.21], 0, 40],
  ]) {
    const c = new BlinkCounter();
    c.update(0.06, 0.06, 0, [0.30, 0.30], 0, 0);
    c.update(left, right, 33, gaps, 33, pitch);
    c.update(0.06, 0.06, end, [0.30, 0.30], end, 0);
    assert.equal(c.total, 0);
  }
});

test("holding a narrow opening does not generate counts or learn a blink as rest", () => {
  const c = new BlinkCounter();
  for (let i = 0; i < 90; i++) {
    const holding = i >= 8 && i < 65;
    const score = holding ? 0.62 : 0.04;
    c.update(score, score, i * 17, holding ? [0.13, 0.13] : [0.28, 0.28]);
  }
  assert.equal(c.total, 0);
});

test("a quick dip with intermediate frames counts once across different resting openings", () => {
  for (const [rest, opening] of [[0.06, 0.30], [0.38, 0.14], [0.78, 0.12], [0.60, 0.078]]) {
    for (const wave of [[0.35, 1, 0.35], [0.25, 0.66, 1, 0.66, 0.25]]) {
      const c = new BlinkCounter();
      const trace = [...Array(24).fill(0), ...wave, ...Array(24).fill(0)];
      trace.forEach((depth, i) => {
        const score = rest + 0.17 * depth;
        const gap = opening * (1 - 0.29 * depth);
        c.update(score, score, i * 17, [gap, gap], i * 17, 0.22);
      });
      assert.equal(c.total, 1, `rest ${rest}, ${wave.length} samples`);
    }
  }
});

test("small openings reject weak fluctuations and almost closed eyes", () => {
  for (const [opening, rise] of [[0.078, 0.13], [0.045, 0.19]]) {
    const c = new BlinkCounter();
    for (let i = 0; i < 40; i++) {
      const dip = i === 25;
      const gap = dip ? opening * 0.70 : opening;
      const score = dip ? 0.60 + rise : 0.60;
      c.update(score, score, i * 33, [gap, gap], i * 33, 0.27);
    }
    assert.equal(c.total, 0);
  }
});

test("a weak dip cannot bridge missing geometry or a slow squint", () => {
  for (const missing of [true, false]) {
    const c = new BlinkCounter();
    const trace = missing ? [0, 0.35, 1, 0.35, 0] : [0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0];
    trace.forEach((depth, i) => {
      const score = 0.06 + depth * 0.17, gap = 0.30 - depth * 0.087;
      c.update(score, score, i * 40, missing && i === 1 ? undefined : [gap, gap]);
    });
    assert.equal(c.total, 0);
  }
});

test("lid gap ignores sideways point offsets even with the eye line rotated", () => {
  const face = [];
  for (const angle of [0, 0.3, -0.4]) {
    const shape = [[0, 0], [30, 0], [70, 0], [100, 0], [82, 5], [42, 5]];
    EYE_POINTS.forEach((index, i) => {
      const [x, y] = shape[i % 6];
      face[index] = {
        x: (200 + x * Math.cos(angle) - y * Math.sin(angle)) / 1280,
        y: (200 + x * Math.sin(angle) + y * Math.cos(angle)) / 720,
      };
    });
    assert.ok(eyeGaps(face, 1280, 720).every(gap => Math.abs(gap - 0.05) < 1e-8));
  }
});

test("a one-frame offset between scores and narrowing can work in either direction", () => {
  for (const offset of [-1, 1]) {
    for (const step of [17, 33]) {
      const c = new BlinkCounter();
      for (let i = 0; i < 35; i++) {
        const score = i === 17 + offset ? 0.25 : 0.05;
        const gap = i === 17 ? 0.18 : 0.29;
        c.update(score, score, i * step, [gap, gap], i * step, 0);
      }
      assert.equal(c.total, 1);
    }
  }
});

test("separate frames cannot combine a wink, missing gap or head movement into a blink", () => {
  for (const reason of ["wink", "lost", "moved", "late"]) {
    const c = new BlinkCounter();
    const step = reason === "late" ? 70 : 33;
    for (let i = 0; i < 30; i++) {
      const score = i === 17 ? 0.25 : 0.05;
      const gap = i === 16 ? 0.18 : 0.29;
      c.update(score, reason === "wink" ? 0.05 : score, i * step,
        reason === "lost" && i === 17 ? undefined : [gap, gap],
        i * step, reason === "moved" && i === 16 ? 0.08 : 0);
    }
    assert.equal(c.total, 0, reason);
  }
});

test("distinct fast blinks count on reopening, but a bounce cannot count later", () => {
  for (const separation of [2, 3, 5]) {
    const c = new BlinkCounter();
    const detected = [];
    for (let i = 0; i < 45; i++) {
      const closed = i === 18 || i === 18 + separation;
      const score = closed ? 0.90 : 0.05, gap = closed ? 0.05 : 0.29;
      const previous = c.total;
      c.update(score, score, i * 33, [gap, gap], 1000 + i * 33, 0);
      if (c.total > previous) detected.push(i);
    }
    assert.deepEqual(detected, separation === 5 ? [19, 24] : [19]);
  }
});

test("a stable raised head allows an early blink and a second blink without a long wait", () => {
  for (const step of [17, 33, 66]) {
    const c = new BlinkCounter();
    const detected = [];
    for (let i = 0; i < 48; i++) {
      const raised = i >= 16 && i < 40;
      const blink = i === 19 || i === 33;
      const score = blink ? 0.98 : raised ? 0.64 : 0.06;
      const gap = blink ? 0.03 : raised ? 0.14 : 0.29;
      const previous = c.total;
      c.update(score, score, i * step, [gap, gap], i * step, raised ? 0.25 : 0);
      if (c.total > previous) detected.push(i);
    }
    assert.deepEqual(detected, [20, 34]);
  }
});

test("high resting scores need a further rise and deep narrowing in both eyes", () => {
  for (const [peak, gap, count] of [[0.98, 0.035, 1], [0.89, 0.035, 0], [0.98, 0.13, 0]]) {
    const c = new BlinkCounter();
    for (let i = 0; i < 40; i++) {
      const score = i === 20 ? peak : 0.89, opening = i === 20 ? gap : 0.14;
      c.update(score, score, i * 33, [opening, opening], i * 33, 0.25);
    }
    assert.equal(c.total, count);
  }
});

// Synthetic samples in milliseconds. Each row is time, bilateral closure
// score, eyelid gap and pitch. No webcam footage is needed for these tests.
function replayEyes(rows, threshold = 0.55) {
  const c = new BlinkCounter();
  c.setThreshold(threshold);
  const events = [];
  for (const [time, score, gap, pitch = 0] of rows) {
    const before = c.total;
    c.update(score, score, time, gap == null ? undefined : [gap, gap], time, pitch);
    if (c.total > before) events.push(time);
  }
  return events;
}

test("a single open sample can separate distinct low-frame-rate blinks", () => {
  for (const interval of [67, 80, 100]) {
    const rows = Array.from({length: 15}, (_, i) =>
      i >= 5 && i % 2 ? [i * interval, 0.71, 0.09] : [i * interval, 0.08, 0.29]);
    assert.deepEqual(replayEyes(rows), [6, 8, 10, 12, 14].map(i => i * interval));
  }
});

test("a stable tilted pose allows partial reopening between strong blinks", () => {
  const rows = Array.from({length: 10}, (_, i) => [i * 50, 0.61, 0.14, 0.23]);
  rows.push([500, 0.94, 0.035, 0.23], [580, 0.71, 0.10, 0.23],
    [660, 0.96, 0.03, 0.23], [740, 0.61, 0.14, 0.23], [820, 0.61, 0.14, 0.23]);
  assert.deepEqual(replayEyes(rows), [580, 740]);
});

test("a sparse, softened blink requires a sharp change, stable pose and recovery", () => {
  const rest = Array.from({length: 7}, (_, i) => [i * 100, 0.07, 0.29, 0.16]);
  const blink = [[700, 0.26, 0.23, 0.17], [833, 0.30, 0.22, 0.16],
    [933, 0.24, 0.24, 0.17], [1033, 0.09, 0.28, 0.16]];
  assert.deepEqual(replayEyes([...rest, ...blink]), [1033]);
  for (const changed of [
    [833, 0.30, 0.22, 0.24], [833, null, null, 0.16], [833, 0.30, null, 0.16],
  ]) {
    assert.deepEqual(replayEyes([...rest, blink[0], changed, ...blink.slice(2)]), []);
  }
  const squint = [1, 2, 3, 2, 1, 0].map((d, i) => [700 + 100 * i, 0.07 + d * 0.08, 0.29 - d * 0.025, 0.16]);
  assert.deepEqual(replayEyes([...rest, ...squint]), []);
});

test("uneven reopening after a tilt counts once and still requires both eyes", () => {
  for (const threshold of [0.25, 0.55]) {
    for (const scenario of ["blink", "wink", "one gap", "still closed", "gap in time"]) {
      const c = new BlinkCounter();
      c.setThreshold(threshold);
      c.update(0.06, 0.04, 0, [0.32, 0.32], 0, 0);
      c.update(0.09, 0.04, 100, [0.31, 0.30], 100, 0.20);
      c.update(0.09, 0.04, 200, [0.31, 0.30], 200, 0.21);
      const start = scenario === "gap in time" ? 390 : 300;
      const wink = scenario === "wink", oneGap = scenario === "one gap";
      c.update(wink ? 0.09 : 0.16, 0.23, start, [0.25, oneGap ? 0.30 : 0.27], start, 0.21);
      c.update(wink ? 0.09 : 0.27, 0.32, start + 110, [0.23, oneGap ? 0.30 : 0.24], start + 110, 0.20);
      assert.equal(c.total, 0);
      const after = scenario === "still closed" ? [0.24, 0.24] : [0.27, 0.26];
      c.update(wink ? 0.09 : 0.20, 0.10, start + 210, after, start + 210, 0.21);
      assert.equal(c.total, Number(scenario === "blink"), scenario);
      if (scenario === "blink") {
        c.update(0.09, 0.04, start + 310, [0.31, 0.30], start + 310, 0.21);
        assert.equal(c.total, 1);
      }
    }
  }
});
