import test from 'node:test';
import assert from 'node:assert/strict';
import { handShape, cameraFrame } from '../js/cutout.js';

test('camera picture: smaller zoom shows more, never smaller than the whole picture', () => {
  assert.deepEqual(cameraFrame(1280, 960, 400, 400, 1).h, 400);
  assert.equal(Math.round(cameraFrame(1280, 960, 400, 400, .75).w), 400);
  assert.equal(Math.round(cameraFrame(1280, 960, 400, 400, .4).w), 400);
});
test('hand outline covers every finger', () => {
  const p = Array.from({ length: 21 }, (_, i) => ({ x: i * 10, y: i * 5 }));
  const lines = handShape(p);
  for (const tip of [4, 8, 12, 16, 20]) assert.ok(lines.some(l => l[2] === p[tip].x && l[3] === p[tip].y && l[4] > 0));
});
