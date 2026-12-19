// Drawing in the air: strokes are lines of 3D points that stay where they were drawn in the room.
import { project } from './math.js';

export const COLORS = ['#ffffff', '#ff4d6d', '#ffb347', '#ffe66d', '#6dff8a', '#4dd2ff', '#6b7bff', '#d46bff'];

export function createDrawing() {
  const strokes = [];
  let current = null;
  return {
    strokes,
    get busy() { return strokes.length > 0; },
    begin(color, size) { current = { color, size, pts: [] }; strokes.push(current); },
    add(ray, dist) {
      if (!current) return;
      const p = ray.map(v => v * dist), last = current.pts.at(-1);
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < 4) return;   // ignore tiny shakes
      current.pts.push(p);
    },
    end() { if (current && current.pts.length < 2) strokes.pop(); current = null; },
    undo() { current = null; strokes.pop(); },
    clear() { current = null; strokes.length = 0; },
    draw(g, q, eyeOffset, focal, eyeW, eyeH) {
      g.clearRect(0, 0, eyeW, eyeH);
      g.lineCap = g.lineJoin = 'round';
      for (const s of strokes) {
        const flat = s.pts.map(p => ({ p, at: project(p, q, eyeOffset, focal, eyeW, eyeH) }));
        g.strokeStyle = g.shadowColor = s.color;
        g.shadowBlur = 10;
        for (let i = 1; i < flat.length; i++) {
          const a = flat[i - 1], b = flat[i];
          if (!a.at || !b.at) continue;
          const depth = Math.hypot(...b.p);
          g.lineWidth = Math.max(1.5, s.size * focal / depth);     // nearer lines look thicker
          g.beginPath(); g.moveTo(a.at.x, a.at.y); g.lineTo(b.at.x, b.at.y); g.stroke();
        }
      }
      g.shadowBlur = 0;
    },
  };
}
