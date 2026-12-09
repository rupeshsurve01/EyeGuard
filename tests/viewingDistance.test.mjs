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
const { estimateDistance, DistanceSmoother } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);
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
