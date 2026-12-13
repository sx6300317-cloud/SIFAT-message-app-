// Energy effects placed in the room in 3D, drawn once for each eye.
import { project } from './math.js';

const WALL = 1700;                       // how far away the imaginary wall is
const COLORS = { blue: '70,170,255', red: '255,70,60', beam: '150,220,255', punch: '255,200,120' };
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const rand = (a, b) => a + Math.random() * (b - a);

export function createEffects(sound = () => {}) {
  let orbs = [], charge = null, shots = [], hits = [];

  function impact(dir, color, power, now) {
    const centre = dir.map(v => v * WALL);
    // Two directions lying flat on the wall.
    const len = Math.hypot(dir[2], dir[0]) || 1;
    const side = [-dir[2] / len, 0, dir[0] / len];
    const up = [side[1] * dir[2] - side[2] * dir[1], side[2] * dir[0] - side[0] * dir[2], side[0] * dir[1] - side[1] * dir[0]];
    const on = (x, y) => add(add(centre, side, x), up, y);
    const cracks = Array.from({ length: 9 }, (_, i) => {
      let angle = i / 9 * 6.283 + rand(-.3, .3), r = 0;
      return Array.from({ length: 6 }, () => {
        const p = on(Math.cos(angle) * r, Math.sin(angle) * r);
        r += rand(40, 90) * power; angle += rand(-.45, .45);
        return p;
      });
    });
    const debris = Array.from({ length: 45 }, () => ({
      p: centre.slice(), size: rand(6, 24) * power,
      v: add(add(dir.map(v => -v * rand(150, 900)), side, rand(-500, 500)), up, rand(-200, 600)),
    }));
    hits.push({ t: now, centre, cracks, debris, color, power, on, last: now });
    sound('boom', power);
  }

  return {
    setHeld(nextOrbs, nextCharge) { orbs = nextOrbs; charge = nextCharge; },
    throwOrb(dir, from, color, now) { shots.push({ type: 'orb', dir, from, color, t: now }); sound('whoosh', 1); },
    beam(dir, from, level, now) { shots.push({ type: 'beam', dir, from, color: 'beam', level, t: now, struck: false }); sound('beam', level); },
    punch(dir, now) { impact(dir, 'punch', 1, now); },
    clear() { orbs = []; charge = null; shots = []; hits = []; },
    get busy() { return !!(orbs.length || charge || shots.length || hits.length); },

    update(now) {
      shots = shots.filter(s => {
        const age = (now - s.t) / 1000;
        if (s.type === 'orb' && age > .6) { impact(s.dir, s.color, 1.1, now); return false; }
        if (s.type === 'beam') {
          if (!s.struck && age > .25) { s.struck = true; impact(s.dir, 'beam', 1.2 + s.level, now); }
          return age < 1.3;
        }
        return true;
      });
      hits = hits.filter(h => now - h.t < 6000);
      for (const h of hits) {
        const dt = Math.min(.05, (now - h.last) / 1000);
        h.last = now;
        for (const d of h.debris) { d.v[1] -= 900 * dt; d.p = add(d.p, d.v, dt); }
      }
    },

    draw(g, now, q, eyeOffset, focal, w, h) {
      g.clearRect(0, 0, w, h);
      const at = p => {
        const s = project(p, q, eyeOffset, focal, w, h);
        return s && { ...s, scale: focal / Math.max(60, Math.hypot(...p)) };
      };
      const glow = (p, radius, color, alpha = 1) => {
        const s = at(p);
        if (!s) return null;
        const r = Math.max(1, radius * s.scale);
        const fill = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
        fill.addColorStop(0, `rgba(255,255,255,${alpha})`);
        fill.addColorStop(.25, `rgba(${COLORS[color]},${alpha * .95})`);
        fill.addColorStop(1, `rgba(${COLORS[color]},0)`);
        g.fillStyle = fill;
        g.beginPath(); g.arc(s.x, s.y, r, 0, 7); g.fill();
        return s;
      };
      // Sparks circling a ball: pulled inwards for blue, thrown outwards for red.
      const sparks = (p, radius, color) => {
        const s = at(p);
        if (!s) return;
        g.strokeStyle = `rgba(${COLORS[color]},.9)`;
        g.lineWidth = 2;
        for (let i = 0; i < 16; i++) {
          let t = (now / 600 + i / 16) % 1;
          if (color === 'blue') t = 1 - t;
          const a = i * 2.4 + now / 300, r1 = radius * s.scale * (.3 + t), r2 = r1 + radius * s.scale * .25;
          g.beginPath();
          g.moveTo(s.x + Math.cos(a) * r1, s.y + Math.sin(a) * r1 * .7);
          g.lineTo(s.x + Math.cos(a + .25) * r2, s.y + Math.sin(a + .25) * r2 * .7);
          g.stroke();
        }
      };

      for (const hit of hits) {
        const age = (now - hit.t) / 1000, fade = Math.max(0, Math.min(1, (6 - age) / 2));
        g.lineJoin = 'round';
        for (const [color, width] of [[`rgba(20,20,25,${fade})`, 6], [`rgba(${COLORS[hit.color]},${fade * Math.max(.25, 1 - age / 2)})`, 2]]) {
          g.strokeStyle = color; g.lineWidth = width;
          for (const crack of hit.cracks) {
            g.beginPath();
            let pen = false;
            for (const p of crack) { const s = at(p); if (s) g[pen ? 'lineTo' : 'moveTo'](s.x, s.y); pen = !!s; }
            g.stroke();
          }
        }
        if (age < 1) {                                       // shock ring along the wall
          g.strokeStyle = `rgba(${COLORS[hit.color]},${1 - age})`;
          g.lineWidth = 6 * (1 - age) + 1;
          g.beginPath();
          for (let i = 0; i <= 32; i++) {
            const a = i / 32 * 6.283, r = age * 700 * hit.power, s = at(hit.on(Math.cos(a) * r, Math.sin(a) * r));
            if (s) g[i ? 'lineTo' : 'moveTo'](s.x, s.y);
          }
          g.stroke();
          glow(hit.centre, 420 * hit.power, hit.color, (1 - age) * .8);
        }
        if (age < 2) for (const d of hit.debris) {
          const s = at(d.p);
          if (!s) continue;
          const size = d.size * s.scale * 2;
          g.fillStyle = `rgba(150,140,130,${1 - age / 2})`;
          g.fillRect(s.x - size / 2, s.y - size / 2, size, size);
        }
      }

      g.globalCompositeOperation = 'lighter';               // light adds up
      for (const o of orbs) {
        const pulse = 1 + .1 * Math.sin(now / 80);
        glow(o.pos, 85 * pulse, o.color);
        sparks(o.pos, 85, o.color);
      }
      if (charge) {
        glow(charge.pos, 40 + 130 * charge.level, 'beam');
        sparks(charge.pos, 60 + 100 * charge.level, 'blue');
      }
      for (const s of shots) {
        const age = (now - s.t) / 1000, end = s.dir.map(v => v * WALL);
        const mix = k => s.from.map((v, i) => v + (end[i] - v) * k);
        if (s.type === 'orb') {
          for (let i = 6; i >= 0; i--) glow(mix(Math.max(0, age / .6 - i * .035)), 130 - i * 14, s.color, 1 - i * .13);
        } else {
          const reach = Math.min(1, age / .25), fade = Math.min(1, (1.3 - age) / .3);
          for (let i = 0; i <= 26; i++) glow(mix(i / 26 * reach), (90 + 90 * s.level) * (1 + .15 * Math.sin(now / 50 + i)), 'beam', fade * .42);
        }
      }
      g.globalCompositeOperation = 'source-over';
    },
  };
}

// Sounds made on the spot, so there are no audio files to download.
export function createSound() {
  let ctx;
  return (kind, power = 1) => {
    try {
      ctx ||= new AudioContext();
      ctx.resume();
      const now = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
      const [from, to, time, type] = { boom: [130, 30, .7, 'square'], whoosh: [300, 900, .4, 'sine'], beam: [180, 520, 1.1, 'sawtooth'] }[kind];
      osc.type = type;
      osc.frequency.setValueAtTime(from, now);
      osc.frequency.exponentialRampToValueAtTime(to, now + time);
      gain.gain.setValueAtTime(.12 * Math.min(2, power), now);
      gain.gain.exponentialRampToValueAtTime(.001, now + time);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + time);
    } catch { /* sound is optional */ }
  };
}
