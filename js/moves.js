// Reads what the hands are doing and turns it into moves.
const FINGERS = [[8, 6], [12, 10], [16, 14], [20, 18]];     // tip, middle joint

export function poseOf(pts, aspect = 4 / 3) {
  if (!pts || pts.length < 21) return 'none';
  const d = i => Math.hypot((pts[i].x - pts[0].x) * aspect, pts[i].y - pts[0].y);
  const up = FINGERS.map(([tip, mid]) => d(tip) > d(mid) * 1.15);
  const count = up.filter(Boolean).length;
  if (count === 0) return 'fist';
  if (count === 4) return 'open';
  if (count === 1 && up[0]) return 'point';
  if (count === 2 && up[0] && up[1]) return 'two';
  return 'none';
}

// hands: {key, x, y, size, pose}. x, y are screen pixels; size shrinks as the hand moves forward.
export function createMoves() {
  const memory = new Map();
  let charge = null, quiet = 0;

  return function step(hands, now) {
    const out = { orbs: [], charge: null, events: [], label: '' };
    for (const key of memory.keys()) if (!hands.some(h => h.key === key)) memory.delete(key);
    for (const h of hands) {
      const m = memory.get(h.key) || { pose: 'none', next: 'none', since: now, sizes: [] };
      memory.set(h.key, m);
      if (h.pose !== m.next) { m.next = h.pose; m.since = now; }
      if (now - m.since >= 120) m.pose = m.next;            // ignore flickers
      m.sizes.push({ t: now, s: h.size });
      while (now - m.sizes[0].t > 450) m.sizes.shift();
      const biggest = Math.max(...m.sizes.map(v => v.s));
      h.push = h.size < biggest * 0.8;                      // hand moved away from the face
      h.held = m.pose;
    }
    const fire = event => {
      out.events.push(event);
      quiet = now + 900;
      charge = null;
      memory.forEach(m => m.sizes = []);
    };

    // Two open hands held close together charge a beam.
    const [a, b] = hands;
    const reach = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity;
    const together = a && b && a.held === 'open' && b.held === 'open' && reach < (a.reach || 120) + (b.reach || 120);
    if (together && now >= quiet) {
      charge ||= { since: now };
      charge.seen = now;
      const level = Math.min(1, (now - charge.since) / 1200);
      const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, size: (a.size + b.size) / 2 };
      out.charge = { ...at, level };
      out.label = `Charging ${Math.round(level * 100)}%. Push both hands forward!`;
      if (level >= 0.5 && a.push && b.push) { fire({ type: 'beam', ...at, level }); out.charge = null; out.label = 'Power beam!'; }
      return out;
    }
    if (charge && now - charge.seen > 350) charge = null;

    for (const h of hands) {
      if (now < quiet) break;
      const color = h.held === 'point' ? 'blue' : h.held === 'two' ? 'red' : null;
      if (color) {
        out.orbs.push({ key: h.key, color, x: h.x, y: h.y, size: h.size });
        out.label = color === 'blue' ? 'Blue orb (pull)' : 'Red orb (push)';
        if (h.push) { fire({ type: 'throw', color, x: h.x, y: h.y, size: h.size }); out.label = 'Thrown!'; }
      } else if (h.held === 'fist') {
        out.label ||= 'Fist. Punch forward!';
        if (h.push) { fire({ type: 'punch', x: h.x, y: h.y, size: h.size }); out.label = 'Wall smash!'; }
      }
    }
    return out;
  };
}
