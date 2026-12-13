import test from 'node:test';
import assert from 'node:assert/strict';
import { createTapDetector } from '../js/typing.js';
import { matchHands, pinchState } from '../js/hands.js';

// A hand with fingers pointing up; `drop` bends chosen fingers downward.
function hand(drop = {}, shift = 0, key = 'h0') {
  const pts = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6 + shift }));
  pts[0] = { x: 0.5, y: 0.8 + shift };
  for (const [tip, mcp, x] of [[8, 5, .45], [12, 9, .5], [16, 13, .55], [20, 17, .6]]) {
    pts[mcp] = { x, y: 0.6 + shift };
    pts[tip] = { x, y: 0.4 + shift + (drop[tip] || 0) };
  }
  pts[4] = { x: 0.25, y: 0.6 + shift };
  return { key, pts, pinch: false };
}
const run = frames => { const taps = createTapDetector(); return frames.flatMap((f, i) => taps([f], i * 40)); };

test('one finger flick types once, at the place it started', () => {
  const out = run([hand(), hand(), hand({ 12: .03 }), hand({ 12: .08 }), hand({ 12: .09 }), hand({ 12: .02 }), hand()]);
  assert.equal(out.length, 1);
  assert.equal(out[0].tip, 12);
  assert.ok(Math.abs(out[0].y - 0.4) < 1e-9);
});
test('flicking again types again', () => {
  assert.equal(run([hand(), hand({ 8: .08 }), hand(), hand(), hand(), hand(), hand(), hand(), hand(), hand({ 8: .08 })]).length, 2);
});
test('moving the whole hand or closing a fist types nothing', () => {
  assert.equal(run([hand(), hand({}, .05), hand({}, .15)]).length, 0);
  assert.equal(run([hand(), hand({ 8: .1, 12: .1, 16: .1, 20: .1 })]).length, 0);
});
test('each hand keeps its name when the order changes', () => {
  let n = 0;
  const key = () => 'k' + n++;
  const left = hand().pts, right = left.map(p => ({ x: p.x + .4, y: p.y }));
  const first = matchHands([], [left, right], key);
  assert.deepEqual(matchHands(first, [right, left], key).map(h => h.key), ['k1', 'k0']);
});
test('pinch', () => {
  const h = hand();
  assert.equal(pinchState(h.pts, {}, 'a').pinch, false);
  h.pts[4] = h.pts[8];
  assert.equal(pinchState(h.pts, {}, 'a').pinch, true);
});
