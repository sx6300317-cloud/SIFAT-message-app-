import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraFrame, createDwell } from '../js/view.js';
import { createSmoother } from '../js/filter.js';

test('camera picture is drawn at the size the camera really sees', () => {
  const f = 500, small = cameraFrame(1280, 720, 800, 600, f, 40), big = cameraFrame(1280, 720, 800, 600, f, 60);
  assert.ok(Math.abs(small.h - 2 * f * Math.tan(20 * Math.PI / 180)) < 1e-6);
  assert.ok(big.h > small.h && Math.abs(small.w / small.h - 16 / 9) < 1e-6);
});
test('looking at one thing clicks it once', () => {
  const dwell = createDwell(), look = { yaw: 0, pitch: 0 };
  const fired = [];
  for (let t = 0; t <= 6000; t += 100) if (dwell('a', look, t).fire) fired.push(t);
  assert.deepEqual(fired, [1500]);
});
test('after a click the head must move before the next one', () => {
  const dwell = createDwell(), look = { yaw: 0, pitch: 0 };
  dwell('a', look, 0); assert.ok(dwell('a', look, 1500).fire);
  dwell('b', look, 1600); assert.ok(!dwell('b', look, 5000).fire);       // a new button appeared under the dot
  const moved = { yaw: .2, pitch: 0 };
  dwell('b', moved, 5100); assert.ok(dwell('b', moved, 6600).fire);
});
test('smoothing calms shaking and still follows a move', () => {
  const s = createSmoother();
  let out = s(.5, 0);
  for (let i = 1; i < 30; i++) out = s(.5 + (i % 2 ? .004 : -.004), i * 33);
  assert.ok(Math.abs(out - .5) < .003);
  for (let i = 30; i < 36; i++) out = s(.8, i * 33);
  assert.ok(Math.abs(out - .8) < .03);
});
