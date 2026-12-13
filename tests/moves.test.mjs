import test from 'node:test';
import assert from 'node:assert/strict';
import { poseOf, createMoves } from '../js/moves.js';

function pts(up) {
  const p = Array.from({ length: 21 }, () => ({ x: .5, y: .6 }));
  p[0] = { x: .5, y: .9 };
  [[8, 6], [12, 10], [16, 14], [20, 18]].forEach(([tip, mid], i) => {
    p[mid] = { x: .5, y: .6 };
    p[tip] = { x: .5, y: up.includes(i) ? .4 : .75 };
  });
  return p;
}
test('poses', () => {
  assert.equal(poseOf(pts([])), 'fist');
  assert.equal(poseOf(pts([0])), 'point');
  assert.equal(poseOf(pts([0, 1])), 'two');
  assert.equal(poseOf(pts([0, 1, 2, 3])), 'open');
});

const run = frames => { const step = createMoves(); return frames.map((hands, i) => step(hands.map(h => ({ ...h })), i * 60)); };
const h = (pose, size, x = 100, key = 'a') => ({ key, pose, size, x, y: 100, reach: 80 });

test('pointing holds a blue orb; pushing throws it once', () => {
  const out = run([...Array(5).fill([h('point', .2)]), [h('point', .14)], [h('point', .13)]]);
  assert.equal(out[4].orbs[0].color, 'blue');
  assert.deepEqual(out.flatMap(o => o.events.map(e => e.type + e.color)), ['throwblue']);
});
test('a punch needs a forward push', () => {
  assert.equal(run(Array(6).fill([h('fist', .2)])).flatMap(o => o.events).length, 0);
  assert.equal(run([...Array(5).fill([h('fist', .2)]), [h('fist', .14)]]).flatMap(o => o.events)[0].type, 'punch');
});
test('two open hands charge and fire a beam', () => {
  const both = s => [h('open', s, 100), h('open', s, 160, 'b')];
  const out = run([...Array(20).fill(both(.2)), both(.14)]);
  assert.ok(out[19].charge.level > .5);
  assert.equal(out[20].events[0].type, 'beam');
});
