// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { youtubeId, webUrl, hitWindow, dirFrom, screenRay, deviceQuaternion, qRotate } from '../js/math.js';

test('YouTube links', () => {
  for (const u of ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3', 'https://youtube.com/shorts/dQw4w9WgXcQ'])
    assert.equal(youtubeId(u), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('programming'), null);
});
test('web addresses and searches', () => {
  assert.equal(webUrl('wikipedia.org'), 'https://wikipedia.org');
  assert.match(webUrl('iron man'), /google\.com\/search\?igu=1&q=iron%20man$/);
});
test('pointing at a window centre hits its middle', () => {
  const win = { yaw: .5, pitch: -.3, dist: 720, w: 800, h: 500, scale: 1.4 };
  const h = hitWindow(dirFrom(.5, -.3), win);
  assert.ok(Math.abs(h.x - 400) < 1e-6 && Math.abs(h.y - 250) < 1e-6);
  assert.equal(hitWindow(dirFrom(2, 0), win), null);
});
test('screen centre looks forward', () => {
  assert.deepEqual(screenRay(200, 150, 400, 300, 300, [0, 0, 0, 1]).map(Math.round), [0, 0, -1]);
});
test('phone held upright in landscape looks level', () => {
  const f = qRotate(deviceQuaternion(0, 0, -90, 90), [0, 0, -1]);
  assert.ok(Math.abs(f[1]) < 1e-6);
});
