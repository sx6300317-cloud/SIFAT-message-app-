// World space: x right, y up, camera looks down -z (same as WebGL). Units are CSS pixels.
export const DEG = Math.PI / 180;

export function qMul(a, b) {
  return [
    a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
    a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
    a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
    a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2],
  ];
}
export const qAxis = (x, y, z, ang) => {
  const s = Math.sin(ang / 2);
  return [x*s, y*s, z*s, Math.cos(ang / 2)];
};
export function qRotate(q, v) {
  const r = qMul(qMul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]);
  return [r[0], r[1], r[2]];
}

// Phone sensor angles (degrees) -> camera orientation.
export function deviceQuaternion(alpha, beta, gamma, screenAngle) {
  // Euler order Y(alpha) * X(beta) * Z(-gamma)
  let q = qMul(qAxis(0, 1, 0, alpha*DEG), qMul(qAxis(1, 0, 0, beta*DEG), qAxis(0, 0, 1, -gamma*DEG)));
  q = qMul(q, qAxis(1, 0, 0, -Math.PI / 2));              // camera looks out of the back of the phone
  return qMul(q, qAxis(0, 0, 1, -screenAngle*DEG));       // landscape correction
}

export const dirFrom = (yaw, pitch) =>
  [-Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw)*Math.cos(pitch)];
export const anglesFrom = d =>
  ({ yaw: Math.atan2(-d[0], -d[2]), pitch: Math.asin(Math.max(-1, Math.min(1, d[1] / Math.hypot(...d)))) });

// A window sits on a sphere around the head, facing the centre.
export function basis(yaw, pitch) {
  const q = qMul(qAxis(0, 1, 0, yaw), qAxis(1, 0, 0, pitch));
  return { right: qRotate(q, [1, 0, 0]), up: qRotate(q, [0, 1, 0]), normal: qRotate(q, [0, 0, 1]) };
}
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];

// Ray from the head against a w x h window. Returns pixel position from its top-left, or null.
export function hitWindow(ray, win) {
  const c = dirFrom(win.yaw, win.pitch).map(v => v * win.dist);
  const { right, up, normal } = basis(win.yaw, win.pitch);
  const den = dot(ray, normal);
  if (den > -1e-6) return null;
  const t = dot(c, normal) / den;
  if (t <= 0) return null;
  const p = [ray[0]*t - c[0], ray[1]*t - c[1], ray[2]*t - c[2]];
  const x = dot(p, right) / win.scale + win.w / 2;
  const y = -dot(p, up) / win.scale + win.h / 2;
  return x >= 0 && y >= 0 && x <= win.w && y <= win.h ? { x, y, t } : null;
}

// Screen point inside one eye (pixels) -> world ray.
export function screenRay(x, y, eyeW, eyeH, focal, q) {
  const v = [(x - eyeW / 2) / focal, -(y - eyeH / 2) / focal, -1];
  const l = Math.hypot(...v);
  return qRotate(q, v.map(n => n / l));
}

export function youtubeId(text) {
  const t = String(text).trim();
  const m = t.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})(?![\w-])/);
  if (m) return m[1];
  return /^[\w-]{11}$/.test(t) && /[\d_-]|[a-z][A-Z]/.test(t) ? t : null;
}
export function webUrl(text) {
  const t = String(text).trim();
  if (/^https?:\/\//i.test(t)) return t.replace(/^http:/i, 'https:');
  if (/^[^\s]+\.[a-z]{2,}(\/\S*)?$/i.test(t)) return 'https://' + t;
  return 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(t);
}

// Where a point in the room appears inside one eye. Null if it is behind the head.
export function project(p, q, eyeOffset, focal, eyeW, eyeH) {
  const c = qRotate([-q[0], -q[1], -q[2], q[3]], p);
  if (c[2] > -1) return null;
  return { x: eyeW / 2 + focal * (c[0] - eyeOffset) / -c[2], y: eyeH / 2 - focal * c[1] / -c[2] };
}
// Screen box around part of a window (x, y, w, h in the window's own pixels).
export function windowCorners(win, x, y, w, h, q, eyeOffset, focal, eyeW, eyeH) {
  const c = dirFrom(win.yaw, win.pitch).map(v => v * win.dist);
  const { right, up } = basis(win.yaw, win.pitch);
  const pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) => {
    const dx = (px - win.w / 2) * win.scale, dy = -(py - win.h / 2) * win.scale;
    return project(c.map((v, i) => v + right[i] * dx + up[i] * dy), q, eyeOffset, focal, eyeW, eyeH);
  });
  return pts.some(p => !p) ? null : pts;         // top left, top right, bottom left, bottom right
}
export function windowBox(...args) {
  const pts = windowCorners(...args);
  if (!pts) return null;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
