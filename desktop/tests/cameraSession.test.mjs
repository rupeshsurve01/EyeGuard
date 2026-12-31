import test from "node:test";
import assert from "node:assert/strict";
import { CameraSession, cameraOff } from "../src/lib/cameraSession.ts";

function fakeCamera(deviceId = "laptop") {
  const track = {
    readyState: "live",
    getSettings: () => ({ deviceId }),
    stop() { this.readyState = "ended"; },
  };
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}

function fixture(open = () => fakeCamera()) {
  const calls = [];
  const video = { srcObject: null, play: async () => {} };
  const view = { state: cameraOff, video, calls };
  view.camera = new CameraSession({
    preview: () => video,
    open: async id => { calls.push(id); return open(id); },
    connected: id => { view.connected = id; },
    changed: state => { view.state = state; },
  });
  return view;
}

const settle = () => new Promise(resolve => setImmediate(resolve));

function useClock(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  return ms => t.mock.timers.tick(ms);
}

for (const minutes of [15, 30, 60]) {
  test(`pause for ${minutes} minutes releases the webcam, then opens the same device once`, async t => {
    const tick = useClock(t);
    const f = fixture();
    await f.camera.start("");
    const first = f.video.srcObject;
    const oldRequest = f.state.request;
    const oldMute = first.track.onmute;
    f.camera.pause(minutes);
    assert.equal(first.track.readyState, "ended");
    assert.equal(first.track.onmute, null);
    assert.equal(f.video.srcObject, null);
    assert.equal(f.state.resumeAt, Date.now() + minutes * 60_000);
    f.camera.fail(oldRequest, "stale detector");
    tick(minutes * 60_000 - 1);
    assert.equal(f.state.status, "paused");
    assert.equal(f.calls.length, 1);
    tick(1);
    await settle();
    oldMute();
    assert.equal(f.state.status, "live");
    assert.equal(f.state.resumeAt, undefined);
    assert.deepEqual(f.calls, ["", "laptop"]);
  });
}

test("stop, lock and unlock cannot revive a cancelled timed pause", async t => {
  const tick = useClock(t);
  const f = fixture();
  await f.camera.start("laptop");
  f.camera.pause(15);
  f.camera.setLocked(true);
  tick(500);
  f.camera.setLocked(false);
  assert.equal(f.state.status, "paused");
  f.camera.stop();
  tick(15 * 60_000);
  f.camera.setLocked(false);
  assert.equal(f.state.status, "off");
  assert.equal(f.calls.length, 1);
});

test("a timer expiring while locked waits for unlock and ignores repeated events", async t => {
  const tick = useClock(t);
  const f = fixture(fakeCamera);
  await f.camera.start("usb");
  f.camera.pause(30);
  f.camera.setLocked(true);
  tick(30 * 60_000);
  f.camera.resume();
  assert.equal(f.calls.length, 1);
  assert.equal(f.state.resumeAt, undefined);
  f.camera.setLocked(false);
  f.camera.setLocked(false);
  await settle();
  assert.deepEqual(f.calls, ["usb", "usb"]);
});

test("resume now cancels the timer and rejects attempts to start an idle camera", async t => {
  const tick = useClock(t);
  const f = fixture();
  f.camera.pause(15);
  f.camera.resume();
  assert.equal(f.calls.length, 0);
  await f.camera.start("");
  f.camera.pause(1);
  assert.equal(f.state.status, "live");
  f.camera.pause(60);
  f.camera.resume();
  f.camera.resume();
  await settle();
  tick(60 * 60_000);
  assert.equal(f.calls.length, 2);
  assert.equal(f.state.status, "live");
});

test("busy on timed resume leaves the camera off without repeated requests", async t => {
  const tick = useClock(t);
  const f = fixture(() => {
    if (f.calls.length > 1) throw new DOMException("Busy", "NotReadableError");
    return fakeCamera("usb");
  });
  await f.camera.start("");
  f.camera.pause(15);
  tick(15 * 60_000);
  await settle();
  assert.equal(f.state.status, "off");
  assert.match(f.state.error, /other apps/);
  tick(60 * 60_000);
  f.camera.setLocked(false);
  assert.deepEqual(f.calls, ["", "usb"]);
});

for (const event of ["onmute", "onended"]) {
  test(`${event} releases a live camera until the user retries`, async () => {
    const f = fixture(fakeCamera);
    await f.camera.start("usb");
    const disconnected = f.video.srcObject.track;
    disconnected[event]();
    assert.equal(f.state.status, "interrupted");
    assert.equal(disconnected.readyState, "ended");
    assert.equal(f.video.srcObject, null);
    f.camera.setLocked(true);
    f.camera.setLocked(false);
    assert.equal(f.calls.length, 1);
    f.camera.resume();
    await settle();
    assert.equal(f.state.status, "live");
    assert.deepEqual(f.calls, ["usb", "usb"]);
  });
}

test("sign-in uses only an explicitly approved camera and never starts twice", async () => {
  const f = fixture(fakeCamera);
  f.camera.startAtSignIn("");
  assert.deepEqual(f.calls, []);
  f.camera.startAtSignIn("laptop");
  f.camera.startAtSignIn("phone");
  await settle();
  assert.deepEqual(f.calls, ["laptop"]);
  assert.equal(f.state.status, "live");
});

test("sign-in while locked waits for unlock and respects tray Stop", async () => {
  for (const cancel of [true, false]) {
    const f = fixture(fakeCamera);
    f.camera.setLocked(true);
    f.camera.startAtSignIn("usb");
    assert.deepEqual(f.calls, []);
    assert.equal(f.state.status, "paused");
    if (cancel) f.camera.stop();
    f.camera.setLocked(false);
    f.camera.setLocked(false);
    await settle();
    assert.deepEqual(f.calls, cancel ? [] : ["usb"]);
    assert.equal(f.state.status, cancel ? "off" : "live");
  }
});

test("failed automatic start never falls back to a different camera", async () => {
  const f = fixture(() => { throw new DOMException("Gone", "OverconstrainedError"); });
  f.camera.startAtSignIn("usb");
  await settle();
  assert.equal(f.state.status, "off");
  assert.match(f.state.error, /unavailable/);
  f.camera.setLocked(true);
  f.camera.setLocked(false);
  assert.deepEqual(f.calls, ["usb"]);
});

test("a hidden launch can process a live track before the first preview paint", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "MediaStreamTrackProcessor");
  Object.defineProperty(globalThis, "MediaStreamTrackProcessor", { configurable: true, value: class {} });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "MediaStreamTrackProcessor", previous);
    else delete globalThis.MediaStreamTrackProcessor;
  });
  const f = fixture(fakeCamera);
  const playback = Promise.withResolvers();
  f.video.ownerDocument = { hidden: true };
  f.video.play = () => playback.promise;
  f.camera.startAtSignIn("usb");
  await settle();
  assert.equal(f.state.status, "live");
  const stream = f.video.srcObject;
  f.camera.stop();
  playback.reject(new Error("Playback interrupted"));
  await settle();
  assert.equal(stream.track.readyState, "ended");
  assert.equal(f.state.status, "off");
  assert.equal(f.state.error, "");
});

test("lock releases the camera and unlock resumes the actual device only once", async () => {
  const f = fixture();
  await f.camera.start("");
  const first = f.video.srcObject;
  f.camera.setLocked(true);
  f.camera.setLocked(true);
  assert.equal(first.track.readyState, "ended");
  assert.equal(f.video.srcObject, null);
  assert.equal(f.state.status, "paused");
  await f.camera.start("phone");
  f.camera.setLocked(false);
  f.camera.setLocked(false);
  await settle();
  assert.deepEqual(f.calls, ["", "laptop"]);
  assert.equal(f.state.status, "live");
  assert.notEqual(f.video.srcObject, first);
});

test("unlock never initiates a session or reverses tray Stop", async () => {
  const f = fixture();
  f.camera.setLocked(true);
  f.camera.setLocked(false);
  assert.deepEqual(f.calls, []);
  await f.camera.start("laptop");
  f.camera.setLocked(true);
  f.camera.stop();
  f.camera.setLocked(false);
  assert.deepEqual(f.calls, ["laptop"]);
  assert.equal(f.state.status, "off");
});

for (const action of ["lock", "stop"]) {
  test(action + " cancels pending permission and disposes a late stream", async () => {
    const { promise, resolve } = Promise.withResolvers();
    const f = fixture(() => promise);
    const start = f.camera.start("");
    if (action === "lock") f.camera.setLocked(true);
    else f.camera.stop();
    f.camera.setLocked(false);
    const late = fakeCamera();
    resolve(late);
    await start;
    assert.equal(late.track.readyState, "ended");
    assert.equal(f.video.srcObject, null);
    assert.equal(f.state.status, "off");
    assert.equal(f.calls.length, 1);
  });
}

test("a detector failure releases all tracks, retains its message and allows a manual retry", async () => {
  const f = fixture();
  await f.camera.start("");
  const stream = f.video.srcObject;
  const extra = fakeCamera().track;
  stream.getTracks = () => [stream.track, extra];
  f.camera.fail(f.state.request, "Model unavailable");
  assert.equal(f.state.error, "Model unavailable");
  assert.equal(f.state.status, "off");
  assert.equal(f.video.srcObject, null);
  assert.equal(stream.track.readyState, "ended");
  assert.equal(extra.readyState, "ended");
  f.camera.setLocked(true);
  f.camera.setLocked(false);
  assert.equal(f.calls.length, 1);
  await f.camera.start("");
  assert.equal(f.state.error, "");
  assert.equal(f.state.status, "live");
});

test("late failures and disconnects from the old device cannot stop the new one", async () => {
  const f = fixture(fakeCamera);
  await f.camera.start("laptop");
  const staleRequest = f.state.request;
  const old = f.video.srcObject;
  const disconnected = old.track.onended;
  await f.camera.start("usb");
  disconnected();
  f.camera.fail(staleRequest, "Old model failed");
  assert.equal(old.track.readyState, "ended");
  assert.equal(f.connected, "usb");
  assert.equal(f.state.status, "live");
  assert.equal(f.video.srcObject.track.readyState, "live");
});

test("disconnect during playback startup cannot produce a false live state", async () => {
  const f = fixture();
  const { promise, resolve } = Promise.withResolvers();
  f.video.play = () => promise;
  const start = f.camera.start("");
  await settle();
  f.video.srcObject.track.onended();
  resolve();
  await start;
  assert.equal(f.state.status, "off");
  assert.match(f.state.error, /disconnected/);
  assert.equal(f.video.srcObject, null);
});

test("busy camera on unlock stays off until manual retry", async () => {
  const f = fixture(() => {
    if (f.calls.length === 2) throw new DOMException("Busy", "NotReadableError");
    return fakeCamera();
  });
  await f.camera.start("");
  f.camera.setLocked(true);
  f.camera.setLocked(false);
  await settle();
  assert.equal(f.state.status, "off");
  assert.match(f.state.error, /other apps/);
  f.camera.setLocked(false);
  assert.equal(f.calls.length, 2);
  await f.camera.start("laptop");
  assert.equal(f.state.status, "live");
});
