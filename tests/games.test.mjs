import test from 'node:test';
import assert from 'node:assert/strict';
import { winner, computerMove, shuffledPairs } from '../js/games.js';
import { project, windowBox } from '../js/math.js';

test('noughts and crosses', () => {
  assert.equal(winner(['X','X','X','','O','','O','','']), 'X');
  assert.equal(computerMove(['X','X','','','O','','','','']), 2);     // blocks
  assert.equal(computerMove(['X','X','','O','O','','X','','']), 5);   // wins
});
test('memory has two of each card', () => {
  assert.deepEqual(shuffledPairs(['a', 'b']).sort(), ['a', 'a', 'b', 'b']);
});
test('screen position of a window', () => {
  assert.deepEqual(project([0, 0, -500], [0, 0, 0, 1], 0, 300, 400, 400), { x: 200, y: 200 });
  const win = { yaw: 0, pitch: 0, dist: 900, w: 900, h: 600, scale: 1 };
  const near = windowBox(win, 0, 0, 900, 600, [0, 0, 0, 1], 0, 300, 400, 400);
  assert.ok(Math.abs(near.w - 300) < 1e-6 && Math.abs(near.x - 50) < 1e-6);
  const far = windowBox({ ...win, dist: 1800 }, 0, 0, 900, 600, [0, 0, 0, 1], 0, 300, 400, 400);
  assert.ok(far.w < near.w);
});
