import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawing } from '../js/draw.js';

test('a stroke keeps its points and short ones are dropped', () => {
  const d = createDrawing();
  d.begin('#fff', 6); d.add([0, 0, -1], 600); d.end();
  assert.equal(d.strokes.length, 0);
  d.begin('#fff', 6); d.add([0, 0, -1], 600); d.add([.1, 0, -1], 600); d.end();
  assert.equal(d.strokes.length, 1);
  d.undo(); assert.equal(d.strokes.length, 0);
});
test('tiny shakes are ignored', () => {
  const d = createDrawing();
  d.begin('#fff', 6); d.add([0, 0, -1], 600); d.add([0.001, 0, -1], 600);
  assert.equal(d.strokes[0].pts.length, 1);
});
