// Finger typing. One camera cannot measure "touching", so a key press is a quick
// downward flick of one finger, measured against its own knuckle.
export const TIPS = [8, 12, 16, 20];
const KNUCKLE = { 8: 5, 12: 9, 16: 13, 20: 17 };

export function createTapDetector() {
  const fingers = new Map();
  return function taps(hands, now, aspect = 4 / 3) {
    const out = [];
    for (const h of hands) {
      if (!h.pts?.length) continue;
      const dist = (a, b) => Math.hypot((h.pts[a].x - h.pts[b].x) * aspect, h.pts[a].y - h.pts[b].y);
      const palm = dist(0, 9) || 1;
      const found = [];
      for (const tip of TIPS) {
        const key = h.key + ':' + tip;
        const f = fingers.get(key) || { log: [], armed: true, peak: 0, last: -1e9 };
        fingers.set(key, f);
        if (f.log.length && now - f.log.at(-1).t > 300) { f.log = []; f.armed = true; }
        const v = (h.pts[tip].y - h.pts[KNUCKLE[tip]].y) / palm;
        f.log.push({ t: now, v, x: h.pts[tip].x, y: h.pts[tip].y, wx: h.pts[0].x, wy: h.pts[0].y });
        while (now - f.log[0].t > 260) f.log.shift();
        if (!f.armed) {                        // wait for the finger to come back up
          f.peak = Math.max(f.peak, v);
          if (f.peak - v > 0.12) { f.armed = true; f.log = f.log.slice(-1); }
          continue;
        }
        const top = f.log.reduce((a, b) => (b.v < a.v ? b : a));
        const drop = v - top.v;
        if (drop < 0.22 || now - f.last < 250) continue;
        f.armed = false; f.peak = v; f.last = now;
        const handMoved = Math.hypot((h.pts[0].x - top.wx) * aspect, h.pts[0].y - top.wy) / palm;
        const pinching = h.pinch || (tip === 8 && dist(4, 8) / palm < 0.6);
        if (handMoved < 0.35 && !pinching) found.push({ hand: h.key, tip, drop, x: top.x, y: top.y });
      }
      // Several fingers at once is a fist or a wave, not typing.
      if (found.length && found.length < 3) out.push(found.sort((a, b) => b.drop - a.drop)[0]);
    }
    return out;
  };
}
