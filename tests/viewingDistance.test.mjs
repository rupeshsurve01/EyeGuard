import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
const source = readFileSync(
  new URL("../src/lib/viewingDistance.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ES2020,
  },
});
const {
  estimateDistance,
  DistanceSmoother,
  DistanceChecks,
  distanceIndicator,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);
test("distance guide covers the whole display range with exact boundary labels", () => {
  for (const [values, label] of [
    [[5, 20, 24], "Very close"],
    [[25, 35, 39], "Too close"],
    [[40, 45, 49], "Slightly close"],
    [[50, 60, 70], "Recommended range"],
    [[71, 85, 100], "Generally acceptable"],
    [[101, 150], "Beyond the guide"],
  ]) {
    for (const cm of values) {
      const indicator = distanceIndicator(cm);
      assert.equal(indicator.label, label);
      assert.equal(indicator.position, (cm / 150) * 100);
    }
  }
});

test("no marker for missing or unusable distances", () => {
  for (const cm of [null, undefined, NaN, Infinity, 0, 4, 151])
    assert.equal(distanceIndicator(cm), null);
});

function input(cm = 60, width = 1280, height = 720) {
  const diameter =
    ((width / (2 * Math.tan((70 * Math.PI) / 360))) * 1.17) / cm / width;
  const face = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  for (const [a, b, x] of [
    [469, 471, 0.4],
    [474, 476, 0.6],
  ]) {
    face[a] = { x: x - diameter / 2, y: 0.4 };
    face[b] = { x: x + diameter / 2, y: 0.4 };
  }
  return {
    face,
    width,
    height,
    fov: 70,
    usable: true,
    left: 0.05,
    right: 0.05,
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  };
}
test("distance follows projection and stays consistent across resolutions", () => {
  for (const cm of [30, 60])
    for (const width of [640, 1280])
      assert.ok(
        Math.abs(estimateDistance(input(cm, width, (width * 9) / 16)).cm - cm) <
          1e-8,
      );
});
test("rejects occlusion, bad light, turns, malformed landmarks and lens settings", () => {
  const base = input();
  const turned = [...base.matrix];
  turned[8] = 0.7;
  turned[10] = 0.7;
  for (const patch of [
    { usable: false },
    { face: undefined },
    { matrix: undefined },
    { matrix: turned },
    { left: 0.8 },
    { left: NaN },
    { fov: 0 },
    { width: 0 },
    { face: [] },
    { fov: NaN },
  ])
    assert.equal(estimateDistance({ ...base, ...patch }).cm, null);
  base.face[469].x = NaN;
  assert.equal(estimateDistance(base).cm, null);
});
test("requires enough iris detail and agreement between both eyes", () => {
  assert.equal(estimateDistance(input(90, 640, 360)).cm, null);
  assert.ok(Math.abs(estimateDistance(input(90)).cm - 90) < 1e-8);
  const base = input();
  base.face[469] = { ...base.face[471] };
  assert.equal(estimateDistance(base).cm, null);
  const unequal = input();
  unequal.face[469].x -= 0.05;
  assert.equal(estimateDistance(unequal).cm, null);
});
test("smoothing removes spikes and discards old readings on loss or long gaps", () => {
  const s = new DistanceSmoother();
  const r = (cm) => ({ cm, message: "estimate" });
  assert.equal(s.update(r(60), 0).cm, null);
  s.update(r(61), 100);
  assert.equal(s.update(r(100), 200).cm, 60);
  assert.equal(s.update(r(null), 250).cm, null);
  assert.equal(s.update(r(40), 300).cm, null);
  s.update(r(40), 400);
  assert.equal(s.update(r(40), 500).cm, 40);
  assert.equal(s.update(r(70), 2000).cm, null);
});

test("short blinks retain the last estimate for at most 400 ms without extending its age", () => {
  const s = new DistanceSmoother();
  const r = { cm: 60, message: "estimate" };
  for (const t of [0, 100, 200]) s.update(r, t);
  const blink = { cm: null, message: "Waiting for open eyes", reason: "blink" };
  assert.equal(s.update(blink, 250).cm, 60);
  assert.equal(s.update(blink, 600).cm, 60);
  assert.equal(s.update(blink, 601).cm, null);
  assert.equal(s.update(r, 700).cm, null);
});
test("darkness and face loss immediately hide even a recently held reading", () => {
  const s = new DistanceSmoother();
  for (const t of [0, 100, 200]) s.update({ cm: 60, message: "estimate" }, t);
  s.update({ cm: null, message: "blink", reason: "blink" }, 250);
  assert.equal(s.update({ cm: null, message: "No face" }, 260).cm, null);
  assert.equal(
    s.update({ cm: null, message: "blink", reason: "blink" }, 270).cm,
    null,
  );
});
test("rounding boundary does not flicker but real movement updates within the filter window", () => {
  const s = new DistanceSmoother();
  for (let t = 0; t <= 1000; t += 50)
    s.update({ cm: 57.4, message: "estimate" }, t);
  for (let t = 1050; t <= 2000; t += 50)
    assert.equal(
      s.update({ cm: t % 100 === 0 ? 57.4 : 57.6, message: "estimate" }, t).cm,
      55,
    );
  let reading;
  for (let t = 2050; t <= 2800; t += 50)
    reading = s.update({ cm: 40, message: "estimate" }, t);
  assert.equal(reading.cm, 40);
});
test("high frame rate still requires a short observation period and invalid inputs reset", () => {
  const s = new DistanceSmoother();
  for (const t of [0, 16, 32, 48])
    assert.equal(s.update({ cm: 60, message: "estimate" }, t).cm, null);
  assert.equal(s.update({ cm: 60, message: "estimate" }, 220).cm, 60);
  assert.equal(s.update({ cm: NaN, message: "estimate" }, 230).cm, null);
  assert.equal(s.update({ cm: 60, message: "estimate" }, 240).cm, null);
  assert.equal(s.update({ cm: 60, message: "estimate" }, 200).cm, null);
});

test("valid close estimates below 20 cm survive calculation and smoothing", () => {
  for (const cm of [5, 8, 10, 12, 14, 16, 18, 20, 24]) {
    const reading = estimateDistance(input(cm));
    assert.ok(
      reading.cm !== null && Math.abs(reading.cm - cm) < 1e-8,
      `expected close estimate at ${cm} cm`,
    );
    const s = new DistanceSmoother();
    s.update(reading, 0);
    s.update(reading, 100);
    assert.equal(s.update(reading, 200).cm, cm);
  }
});
test("too-close, cropped and missing eyes give an explanation without inventing a reading", () => {
  const below = estimateDistance(input(3));
  assert.equal(below.cm, null);
  assert.match(below.message, /Below the estimate range/);
  const cropped = input(10);
  cropped.face[469].x = -0.1;
  const reading = estimateDistance(cropped);
  assert.equal(reading.cm, null);
  assert.match(reading.message, /cropped/);
  assert.equal(estimateDistance({ ...input(10), face: undefined }).cm, null);
});
test("close-range precision tracks movement and restores normal display steps farther away", () => {
  const s = new DistanceSmoother();
  let now = 0;
  for (const cm of [30, 24, 20, 17, 14, 10, 16, 25, 40]) {
    let reading;
    const end = now + 1000;
    for (; now <= end; now += 50)
      reading = s.update({ cm, message: "estimate" }, now);
    assert.equal(reading.cm, cm);
  }
});

test("looking down at the screen still estimates distance while sideways and extreme tilt remain rejected", () => {
  for (const degrees of [25, 30, 40]) {
    const a = (degrees * Math.PI) / 180,
      c = Math.cos(a),
      s = Math.sin(a);
    const pose = [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
    const reading = estimateDistance({ ...input(12), matrix: pose });
    assert.ok(reading.cm !== null && Math.abs(reading.cm - 12) < 1e-8);
    const yaw = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
    assert.equal(estimateDistance({ ...input(12), matrix: yaw }).cm, null);
  }
  const a = Math.PI / 3,
    c = Math.cos(a),
    s = Math.sin(a);
  assert.equal(
    estimateDistance({
      ...input(12),
      matrix: [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1],
    }).cm,
    null,
  );
});
test("a short blink during initial stabilisation does not repeatedly restart the estimate", () => {
  const s = new DistanceSmoother();
  const good = { cm: 12, message: "estimate" };
  s.update(good, 0);
  s.update(good, 100);
  assert.equal(
    s.update({ cm: null, message: "blink", reason: "blink" }, 150).cm,
    null,
  );
  assert.equal(s.update(good, 250).cm, 12);
});
test("recent checks retain transient explanations and expire without storing image data", () => {
  const checks = new DistanceChecks();
  checks.update({ cm: null, message: "Face lost" }, 0);
  checks.update({ cm: null, message: "Turn toward camera" }, 100);
  checks.update({ cm: null, message: "Turn toward camera" }, 200);
  assert.deepEqual(checks.update({ cm: 12, message: "estimate" }, 300), [
    "Turn toward camera",
    "Face lost",
  ]);
  assert.deepEqual(checks.update({ cm: 12, message: "estimate" }, 5300), []);
});
test("dark frames are distinguished from missing face and missing eye scores", () => {
  assert.match(
    estimateDistance({ ...input(12), usable: false, tooDark: true }).message,
    /Too dark/,
  );
  assert.match(
    estimateDistance({ ...input(12), face: undefined }).message,
    /Face tracking lost/,
  );
  assert.match(
    estimateDistance({ ...input(12), left: null }).message,
    /eye tracking/,
  );
});

test("changing apparent iris width while sitting still does not imitate head movement", () => {
  const filter = new DistanceSmoother();
  let now = 0;
  function observe(irisCm, span, frames = 12) {
    const data = input(irisCm);
    data.face[33] = { x: 0.5 - span / 2, y: 0.4 };
    data.face[263] = { x: 0.5 + span / 2, y: 0.4 };
    let result;
    for (let i = 0; i < frames; i++) {
      result = filter.update(estimateDistance(data), now);
      now += 100;
    }
    return result.cm;
  }
  assert.equal(observe(60, 0.25), 60);
  assert.equal(observe(45, 0.25), 60);
  assert.equal(observe(80, 0.25), 60);
  assert.equal(observe(40, 0.375), 40);
  assert.equal(observe(60, 0.25), 60);
  filter.reset();
  assert.equal(observe(50, 0.25), 50);
});

test("brief tracking loss hides distance but preserves scale, prolonged loss relearns it", () => {
  const filter = new DistanceSmoother();
  const read = (cm, t) =>
    filter.update({ cm, cornerSpan: 200, message: "test" }, t).cm;
  for (let t = 0; t <= 1000; t += 100) read(60, t);
  assert.equal(read(null, 1100), null);
  for (let t = 1200; t <= 2100; t += 100) read(40, t);
  assert.equal(read(40, 2200), 60);
  for (let t = 2300; t <= 5000; t += 100) read(null, t);
  for (let t = 5100; t <= 6100; t += 100) read(40, t);
  assert.equal(read(40, 6200), 40);
});

test("cropped outer corners retain a clearly labelled iris-only estimate", () => {
  const data = input(15);
  data.face[33].x = -0.1;
  const reading = estimateDistance(data);
  assert.match(reading.message, /Iris-only/);
  assert.ok(Math.abs(reading.cm - 15) < 0.01);
});
