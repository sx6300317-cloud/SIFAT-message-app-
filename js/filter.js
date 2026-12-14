// "One euro" smoothing: steady when the hand is still, quick when it moves.
export function createSmoother(minCutoff = 1.6, beta = 12) {
  let prev = null;
  const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
  return function smooth(value, now) {
    if (!prev || now - prev.t > 300) { prev = { x: value, v: 0, t: now }; return value; }
    const dt = Math.max(.001, (now - prev.t) / 1000);
    const v = prev.v + alpha(1, dt) * ((value - prev.x) / dt - prev.v);
    const x = prev.x + alpha(minCutoff + beta * Math.abs(v), dt) * (value - prev.x);
    prev = { x, v, t: now };
    return x;
  };
}

// Smooths all 21 points of each hand, remembered by the hand's name.
export function createHandSmoother() {
  const hands = new Map();
  return function smooth(key, pts, now) {
    let f = hands.get(key);
    if (!f) hands.set(key, f = pts.map(() => [createSmoother(), createSmoother()]));
    for (const [k, list] of hands) if (k !== key && list.seen < now - 1000) hands.delete(k);
    f.seen = now;
    return pts.map((p, i) => ({ ...p, x: f[i][0](p.x, now), y: f[i][1](p.y, now) }));
  };
}
