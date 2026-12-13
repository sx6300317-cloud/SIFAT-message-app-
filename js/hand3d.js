// A solid glove drawn over the real hand: rounded, shaded fingers, far ones first.
const CHAINS = [[0,1,2,3,4], [0,5,6,7,8], [9,10,11,12], [13,14,15,16], [17,18,19,20]];
const PALM = [0, 1, 5, 9, 13, 17];

export function drawHand(g, p, depth, pinch) {
  const palm = Math.hypot(p[9].x - p[0].x, p[9].y - p[0].y) || 40;
  const r = palm * 0.2;
  g.lineCap = g.lineJoin = 'round';
  const path = (ids, close, dx = 0, dy = 0) => {
    g.beginPath();
    ids.forEach((i, n) => g[n ? 'lineTo' : 'moveTo'](p[i].x + dx, p[i].y + dy));
    if (close) g.closePath();
  };
  const solid = (ids, width, close) => {
    for (const [color, w, shift] of [['#14232e', width + 4, 0], ['#56788f', width, 0], ['#8fb6cc', width * .6, -width * .08], ['#d5f0ff', width * .18, -width * .2]]) {
      path(ids, close, shift, shift);
      g.strokeStyle = color; g.lineWidth = w; g.stroke();
      if (close && color === '#56788f') { g.fillStyle = color; g.fill(); }
      if (close) break;
    }
  };
  path(PALM, true);                                    // palm and wrist
  g.strokeStyle = '#14232e'; g.lineWidth = r * 2.5 + 4; g.stroke();
  g.strokeStyle = g.fillStyle = '#56788f'; g.lineWidth = r * 2.5; g.stroke(); g.fill();
  const far = c => c.reduce((s, i) => s + (depth?.[i] || 0), 0) / c.length;
  for (const chain of [...CHAINS].sort((a, b) => far(b) - far(a))) {
    for (let k = chain[0] === 0 ? 1 : 0; k < chain.length - 1; k++) solid([chain[k], chain[k + 1]], r * (2 - k * .18));
  }
  g.fillStyle = pinch ? '#ffb347' : '#6fe3ff';
  for (const i of [4, 8, 12, 16, 20, 9]) { g.beginPath(); g.arc(p[i].x, p[i].y, r * (i === 9 ? .6 : .32), 0, 7); g.fill(); }
}
