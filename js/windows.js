// Floating windows. Each one is drawn twice (left eye, right eye) from one shared state.
import { dirFrom, basis, hitWindow, qRotate } from './math.js';

export const windows = [];
let layers = [], zTop = 1, flat = null;

// `flatView` places windows marked `flat`: { hit(win, ray), css(win, eye) }.
export function initWindows(l, flatView) { layers = l; flat = flatView; }

export const rank = win => (9000 - Math.round(win.dist / 8)) * 1000 + win.z % 1000;

export function createWindow({ id, title, w, h, yaw = 0, pitch = 0, scale = 1, dist = 900, bar = true, closable = true }) {
  const win = { id, title, w, h, yaw, pitch, scale, dist, rest: dist, open: false, z: 0, els: [], bodies: [] };
  for (let eye = 0; eye < 2; eye++) {
    const el = document.createElement('div');
    el.className = 'win';
    el.dataset.id = id;
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    if (bar) {
      const head = document.createElement('div');
      head.className = 'bar';
      const name = document.createElement('span');
      name.textContent = title;
      head.append(name,
        btn('−', 'smaller'), btn('+', 'bigger'), ...(closable ? [btn('✕', 'close')] : []));
      el.append(head);
    }
    const body = document.createElement('div');
    body.className = 'body';
    el.append(body);
    layers[eye].append(el);
    win.els.push(el);
    win.bodies.push(body);
  }
  windows.push(win);
  return win;
}

// Clickable element. `act` is a name; the same name works in both eyes.
export function btn(label, act, arg, cls = '') {
  const b = document.createElement('div');
  b.className = 'btn ' + cls;
  b.textContent = label;
  b.dataset.act = act;
  if (arg !== undefined) b.dataset.arg = arg;
  return b;
}

export function openWindow(win, q) {
  if (q) { // appear in front of where the user is looking
    const f = qRotate(q, [0, 0, -1]);
    win.yaw = Math.atan2(-f[0], -f[2]);
  }
  win.open = true;
  win.dist = win.rest;                  // back to its usual distance
  focusWindow(win);
}
export function focusWindow(win) { win.z = ++zTop; }

export function pick(ray) {
  let best = null;
  for (const win of windows) {
    if (!win.open) continue;
    const h = win.flat ? flat.hit(win, ray) : hitWindow(ray, win);
    if (h && (!best || rank(win) > rank(best.win))) best = { win, ...h };
  }
  if (!best) return null;
  // Find the button under the point using layout offsets (not affected by 3D transforms).
  const root = best.win.els[0];
  for (const el of root.querySelectorAll('[data-act]')) {
    let x = 0, y = 0, n = el, clip = false;
    while (n && n !== root) {
      x += n.offsetLeft; y += n.offsetTop;
      const p = n.offsetParent;
      if (p && p !== root && p.classList.contains('scroll')) {
        y -= p.scrollTop;
        const top = best.y - (offsetIn(p, root).y);
        if (top < 0 || top > p.clientHeight) clip = true;
      }
      n = p;
    }
    if (!clip && best.x >= x && best.x <= x + el.offsetWidth && best.y >= y && best.y <= y + el.offsetHeight) {
      best.el = el;
    }
  }
  best.onBar = !!root.querySelector('.bar') && best.y <= root.querySelector('.bar').offsetHeight;
  return best;
}
function offsetIn(n, root) {
  let x = 0, y = 0;
  while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  return { x, y };
}

// Mark the buttons under the pointer or fingertips, in both eyes.
let hovered = [], hoverKey = '';
export function setHover(hits) {
  const found = hits.filter(h => h?.el).map(h => [h.win, [...h.win.els[0].querySelectorAll('[data-act]')].indexOf(h.el)]);
  const key = found.map(([win, i]) => win.id + i).join();
  if (key === hoverKey) return;
  hoverKey = key;
  hovered.forEach(e => e.classList.remove('hover'));
  hovered = [];
  for (const [win, i] of found) for (const root of win.els) {
    const e = root.querySelectorAll('[data-act]')[i];
    if (e) { e.classList.add('hover'); hovered.push(e); }
  }
}

// `views` holds one CSS transform per eye (where that eye is and where it looks).
export function transformWindows(views, forward) {
  for (const win of windows) {
    const { right: r, up: u, normal: n } = basis(win.yaw, win.pitch);
    const d = dirFrom(win.yaw, win.pitch);
    const p = d.map(v => v * win.dist);
    const s = win.scale;
    const m = [r[0]*s, r[1]*s, r[2]*s, 0, -u[0]*s, -u[1]*s, -u[2]*s, 0, n[0], n[1], n[2], 0, p[0], p[1], p[2], 1];
    const model = `matrix3d(${m.map(v => v.toFixed(5)).join(',')})`;
    const inFront = d[0]*forward[0] + d[1]*forward[1] + d[2]*forward[2] > 0.2;
    win.els.forEach((el, eye) => {
      const next = win.open ? `${inFront}|${rank(win)}|${win.flat ? flat.css(win, eye) : views[eye] + ' ' + model}` : 'closed';
      if (el.drawn === next) return;           // unchanged: skip the work
      el.drawn = next;
      el.style.display = win.open ? 'flex' : 'none';
      if (!win.open) return;
      el.style.visibility = inFront ? '' : 'hidden';
      el.style.transform = win.flat ? flat.css(win, eye) : `${views[eye]} ${model}`;
      el.style.zIndex = rank(win);
    });
  }
}
