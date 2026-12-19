import { DEG, qMul, qAxis, qRotate, deviceQuaternion, dirFrom, anglesFrom, screenRay, youtubeId, webUrl, windowBox, project } from './math.js';
import { windows, initWindows, createWindow, btn, openWindow, focusWindow, pick, setHover, transformWindows, rank } from './windows.js';
import { createHandTracker } from './hands.js';
import { createModelView } from './model.js';
import { createTapDetector, TIPS } from './typing.js';
import { WORLDS, loadPhoto, createWorld } from './world.js';
import { cameraFrame, createDwell } from './view.js';
import { winner, computerMove, shuffledPairs } from './games.js';
import { poseOf, createMoves } from './moves.js';
import { createDrawing, COLORS } from './draw.js';
import { createEffects, createSound } from './effects.js';

const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('xr.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('xr.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const settings = { fov: 56, sep: 64, cam: 48, dwell: true, opacity: 0.55, key: '', ...store.get('settings2', {}) };

const stage = $('#stage');
const bridge = window.SifatBrowser || null;
const native = bridge && {          // every call says which of the two browser windows it is for
  open: (s, u) => bridge.open(s, u), close: s => bridge.close(s), place: (s, j) => bridge.place(s, j),
  touch: (s, p, u, v) => bridge.touch(s, p, u, v), type: (s, k) => bridge.type(s, k),
  command: (s, n) => bridge.command(s, n), url: s => bridge.url(s),
};
let activePage = null;              // the browser window that typing goes to     // the real browser inside the Android app
const eyesEl = [...document.querySelectorAll('.eye')];
const videos = [...document.querySelectorAll('video')];
const cameras = [...document.querySelectorAll('.camera')];
// Flat windows always face you squarely: placed by their centre and distance only.
function flatSpot(win, eyeOffset) {
  const centre = dirFrom(win.yaw, win.pitch).map(v => v * win.dist);
  const at = project(centre, q, eyeOffset, focal, eyeW, eyeH);
  if (!at) return null;
  const depth = -qRotate([-q[0], -q[1], -q[2], q[3]], centre)[2];
  return { ...at, k: focal * win.scale / depth };
}
initWindows(cameras, {
  hit(win, ray) {
    const at = flatSpot(win, 0), p = project(ray.map(v => v * 1000), q, 0, focal, eyeW, eyeH);
    if (!at || !p) return null;
    const x = (p.x - at.x) / at.k + win.w / 2, y = (p.y - at.y) / at.k + win.h / 2;
    return x >= 0 && y >= 0 && x <= win.w && y <= win.h ? { x, y, t: win.dist } : null;
  },
  css(win, eye) {
    const at = flatSpot(win, eyeOffset(eye));
    return at ? `translate(${(at.x - win.w / 2).toFixed(2)}px,${(at.y - win.h / 2).toFixed(2)}px) scale(${at.k.toFixed(5)})` : 'translate(-9999px,0)';
  },
});

let stereo = false, eyeW = 0, eyeH = 0, focal = 300, boxes = [];
let q = [0, 0, 0, 1], sensorQ = null, recenterQ = [0, 0, 0, 1], look = { yaw: 0, pitch: 0 };
let cursor = { x: 0, y: 0 };          // offset from the centre of the view (controller stick)
let focused = null;                   // text field that receives typing
let carry = null;                     // window following your gaze
let hidden = false;

/* ---------- text fields ---------- */
const fields = {
  yt: { value: '', hint: 'Paste a YouTube link' + (settings.key ? ' or type a search' : ''), go: playInput },
  wiki: { value: '', hint: 'Search Wikipedia', go: v => wikiSearch(v) },
  web: { value: '', hint: 'Google search or web address', go: v => loadWeb(webUrl(v)) },
  site: { value: '', hint: 'Add a website as an app: type its address, press Enter', go: v => {
    const url = webUrl(v); if (!url.startsWith('https://') || /google\.com\/search/.test(url)) return toast('Type a web address, like moviebox.example.com');
    const host = new URL(url).host.replace(/^www\./, '');
    if (!myApps.some(m => m.p === 'web:' + url)) { myApps = [...myApps, { p: 'web:' + url, l: host.split('.')[0], i: '' }]; store.set('apps', myApps); }
    fields.site.value = ''; drawPhone(); drawDock(); toast('Added ' + host);
  } },
  key: { value: settings.key, hint: 'YouTube API key (optional)', go: v => { settings.key = v.trim(); save(); toast('Key saved'); } },
};
const fieldEl = name => { const b = btn('', 'field', name, 'field'); b.dataset.field = name; return b; };
function drawFields() {
  for (const el of document.querySelectorAll('[data-field]')) {
    const f = fields[el.dataset.field], on = focused === el.dataset.field;
    const shown = el.dataset.field === 'key' && !on && f.value ? '••••••••' : f.value;
    el.textContent = (shown || (on ? '' : f.hint)) + (on ? '▏' : '');
    el.classList.toggle('on', on);
    el.classList.toggle('empty', !f.value);
  }
}
function type(ch) {
  if (focused === 'page') return activePage && native.type(activePage.slot, ch);
  if (!focused) return;
  const f = fields[focused];
  if (ch === 'Backspace') f.value = f.value.slice(0, -1);
  else if (ch === 'Enter') { f.go(f.value); }
  else if (ch.length === 1) f.value += ch;
  drawFields();
}
async function paste() {
  try {
    // Inside the Android app the browser clipboard is blocked, so the app hands the text over.
    const t = location.hostname === 'com.sifat.xr'
      ? await (await fetch('/__clipboard')).text()
      : await navigator.clipboard.readText();
    if (focused && t) { fields[focused].value = t.trim(); drawFields(); }
  } catch { toast('Paste was blocked by the browser'); }
}

/* ---------- windows ---------- */
const home = createWindow({ id: 'home', title: 'Apps', w: 760, h: 640, pitch: -2*DEG, scale: 1.3, dist: 1400 });
const dock = createWindow({ id: 'dock', title: '', w: 1040, h: 96, pitch: -17*DEG, scale: .95, dist: 1100, bar: false });
const yt = createWindow({ id: 'yt', title: 'YouTube', w: 800, h: 590, pitch: 8*DEG, scale: 1.3, dist: 1400 });
const wiki = createWindow({ id: 'wiki', title: 'Search', w: 760, h: 600, pitch: 8*DEG, scale: 1.3, dist: 1400 });
const web = createWindow({ id: 'web', title: 'Web', w: 820, h: 620, pitch: 8*DEG, scale: 1.3, dist: 1400 });
const chrome = createWindow({ id: 'chrome', title: 'Browser', w: 924, h: 728, pitch: 0, scale: 1.15, dist: 1400 });
chrome.flat = true; chrome.slot = 0;
const chrome2 = createWindow({ id: 'chrome2', title: 'Browser 2', w: 924, h: 728, pitch: 0, scale: 1.15, dist: 1400 });
chrome2.flat = true; chrome2.slot = 1;
const browsers = [chrome, chrome2];
const games = createWindow({ id: 'games', title: 'Games', w: 560, h: 640, pitch: 6*DEG, scale: 1.25, dist: 1400 });
const pw = createWindow({ id: 'powers', title: 'Animation', w: 620, h: 420, yaw: 34*DEG, pitch: 4*DEG, scale: 1, dist: 1400 });
const kb = createWindow({ id: 'kb', title: 'Keyboard', w: 820, h: 376, pitch: -15*DEG, scale: .93, dist: 900 });
const set = createWindow({ id: 'set', title: 'Settings', w: 640, h: 580, pitch: 4*DEG, scale: 1.35, dist: 1400 });
const model3d = createWindow({ id: 'm3d', title: '3D model', w: 1000, h: 130, pitch: -11*DEG, scale: 1.02, dist: 1100 });
const holo = { open: false, yaw: 0, pitch: 0, dist: 800, scale: 1, rx: 0.2, ry: 0, spin: true };

const row = (...items) => { const d = document.createElement('div'); d.className = 'row'; d.append(...items); return d; };
const box = cls => { const d = document.createElement('div'); d.className = cls; return d; };
const text = (s, cls = 'note') => { const d = box(cls); d.textContent = s; return d; };

const TILES = [
  ['▶', 'YouTube', '#e62117', native ? 'browse' : 'open', native ? 'https://m.youtube.com' : 'yt'],
  ['♪', 'TikTok', '#101018', native ? 'browse' : 'open', native ? 'https://www.tiktok.com' : 'web'],
  ['f', 'Facebook', '#1877f2', native ? 'browse' : 'open', native ? 'https://m.facebook.com' : 'web'],
  ['G', 'Google', '#ffffff', native ? 'browse' : 'open', native ? 'https://www.google.com' : 'web'],
  ['🎮', 'Games', '#2a2f45', 'open', 'games'],
  ['◈', '3D', '#2a2f45', 'open', 'm3d'],
  ['✨', 'Animation', '#6a2fd0', 'animation'],
  ['🌍', 'World', '#157a5a', 'world'],
  ['🔍', 'Search', '#2a2f45', 'open', 'wiki'],
  ['📱', 'My apps', '#3a3f5c', 'open', 'phone'],
  ['✏️', 'Draw', '#d4306f', 'open', 'paint'],
  ['⚙', 'Settings', '#2a2f45', 'open', 'set'],
];
for (const b of home.bodies) {
  const grid = box('tiles');
  for (const [icon, name, color, action, arg] of TILES) {
    const t = btn('', action, arg, 'tile');
    const i = box('tile-icon'); i.textContent = icon; i.style.background = color; i.style.color = color === '#ffffff' ? '#4285f4' : '#fff';
    const n = box('tile-name'); n.textContent = name;
    t.append(i, n); grid.append(t);
  }
  b.append(grid);
}
/* ---------- apps from the phone ---------- */
const phone = createWindow({ id: 'phone', title: 'My apps', w: 760, h: 640, pitch: -2*DEG, scale: 1.3, dist: 1400 });
const SITES = {
  'com.google.android.youtube': 'https://m.youtube.com', 'com.zhiliaoapp.musically': 'https://www.tiktok.com', 'com.ss.android.ugc.trill': 'https://www.tiktok.com',
  'com.facebook.katana': 'https://m.facebook.com', 'com.instagram.android': 'https://www.instagram.com', 'com.netflix.mediaclient': 'https://www.netflix.com/browse',
  'com.twitter.android': 'https://x.com', 'com.reddit.frontpage': 'https://www.reddit.com', 'com.spotify.music': 'https://open.spotify.com',
  'com.pinterest': 'https://www.pinterest.com', 'com.google.android.apps.maps': 'https://www.google.com/maps', 'com.google.android.gm': 'https://mail.google.com',
  'com.android.chrome': 'https://www.google.com', 'com.mi.globalbrowser': 'https://www.google.com', 'com.android.browser': 'https://www.google.com',
  'com.mi.globalbrowser.mini': 'https://www.google.com', 'com.sec.android.app.sbrowser': 'https://www.google.com', 'org.mozilla.firefox': 'https://www.google.com',
  'com.android.vending': 'https://play.google.com/store', 'com.google.android.apps.photos': 'https://photos.google.com', 'com.google.android.apps.docs': 'https://drive.google.com',
  'com.whatsapp': 'https://web.whatsapp.com', 'com.google.android.apps.messaging': 'https://messages.google.com/web', 'com.google.android.calendar': 'https://calendar.google.com',
  'com.google.android.apps.translate': 'https://translate.google.com', 'com.google.android.keep': 'https://keep.google.com', 'com.discord': 'https://discord.com/app',
  'com.linkedin.android': 'https://www.linkedin.com', 'com.amazon.mShop.android.shopping': 'https://www.amazon.com', 'com.snapchat.android': 'https://web.snapchat.com', 'com.google.android.googlequicksearchbox': 'https://www.google.com', 'org.telegram.messenger': 'https://web.telegram.org',
};
const BUILTIN = Object.fromEntries(['com.android.calculator2', 'com.miui.calculator', 'com.google.android.calculator', 'com.sec.android.app.popupcalculator',
  'com.oneplus.calculator', 'com.coloros.calculator', 'com.vivo.calculator'].map(p => [p, 'calc']));
const calc = createWindow({ id: 'calc', title: 'Calculator', w: 420, h: 640, pitch: 0, scale: 1.2, dist: 1400 });
{
  let expr = '';
  const screen = text('0', 'calc-screen');
  const keys = '7 8 9 ÷ 4 5 6 × 1 2 3 − 0 . = +'.split(' ');
  for (const b of calc.bodies) {
    const grid = box('calc-keys');
    for (const k of ['C', '⌫', '(', ')', ...keys]) grid.append(btn(k, 'calc-key', k, 'calc-btn'));
    b.append(text('0', 'calc-screen'), grid);
  }
  calc.press = k => {
    if (k === 'C') expr = ''; else if (k === '⌫') expr = expr.slice(0, -1);
    else if (k === '=') { try { const v = Function('"use strict";return (' + expr.replace(/÷/g, '/').replace(/×/g, '*').replace(/−/g, '-') + ')')(); expr = Number.isFinite(v) ? String(+v.toFixed(10)) : 'Error'; } catch { expr = 'Error'; } }
    else expr = (expr === 'Error' ? '' : expr) + k;
    for (const el of calc.els) el.querySelector('.calc-screen').textContent = expr || '0';
  };
}
let myApps = store.get('apps', []), allApps = null, picking = false, pickPage = 0;
const iconOf = a => a.i ? `url(data:image/png;base64,${a.i})` : '';
const pickList = () => [...myApps.filter(a => a.p.startsWith('web:')), ...(allApps || [])];
function drawPhone() {
  for (const b of phone.bodies) {
    b.replaceChildren();
    const grid = box('tiles');
    const add = (icon, name, bg, act, arg, img) => {
      const t = btn('', act, arg, 'tile'), i = box('tile-icon'), n = box('tile-name');
      i.textContent = img ? '' : (icon || name[0].toUpperCase()); i.style.background = img || bg; i.style.backgroundSize = 'cover'; n.textContent = name;
      t.append(i, n); grid.append(t);
    };
    if (!picking) {
      myApps.forEach(a => add('', a.l, '#2a2f45', 'app-launch', a.p, iconOf(a)));
      add('＋', 'Add app', '#157a5a', 'app-pick');
      b.append(grid, fieldEl('site'), text(myApps.length ? 'Tap an app to open it. This leaves the VR view; come back with your phone\'s recent apps button.' : 'Add apps from your phone with ＋.'));
    } else {
      const page = pickList().slice(pickPage * 12, pickPage * 12 + 12);
      page.forEach(a => add('', (myApps.some(m => m.p === a.p) ? '✓ ' : '') + a.l, '#2a2f45', 'app-toggle', a.p, iconOf(a)));
      b.append(grid, row(btn('◀', 'app-page', '-1'), btn('Done', 'app-pick'), btn('▶', 'app-page', '1')),
        text(allApps ? 'Tap an app to add or remove it from your home.' : 'Phone apps are only available in the Android app.'));
    }
  }
  if (typeof drawFields === 'function') drawFields();
}
drawPhone(); drawFields();
const paint = createWindow({ id: 'paint', title: 'Draw in the air', w: 640, h: 190, pitch: -22*DEG, scale: 1, dist: 1100 });
let inkColor = COLORS[5], inkSize = 5;
for (const b of paint.bodies) {
  const colors = box('swatches');
  COLORS.forEach(c => { const s = btn('', 'ink-color', c, 'swatch'); s.style.background = c; colors.append(s); });
  b.append(colors, row(btn('Thin', 'ink-size', '3'), btn('Medium', 'ink-size', '6'), btn('Thick', 'ink-size', '12'),
    btn('↶ Undo', 'ink-undo'), btn('🗑 Clear', 'ink-clear')),
    text('Pinch in the air to draw. It stays where you drew it. Move your hand nearer or farther to draw in depth.'));
}
// The main line: a long bar you can slide left and right, with apps and tools on it.
let dockPage = 0;
const DOCK_PER_PAGE = 6;
const dockItems = () => [
  ['⌂ Apps', 'open', 'home'], ['📱 My apps', 'open', 'phone'],
  ['▶ YouTube', native ? 'browse' : 'open', native ? 'https://m.youtube.com' : 'yt'],
  ['♪ TikTok', native ? 'browse' : 'open', native ? 'https://www.tiktok.com' : 'web'],
  ['f Facebook', native ? 'browse' : 'open', native ? 'https://m.facebook.com' : 'web'],
  ['G Google', native ? 'browse' : 'open', native ? 'https://www.google.com' : 'web'],
  ['🎮 Games', 'open', 'games'], ['◈ 3D', 'open', 'm3d'], ['✨ Animation', 'animation'], ['✏️ Draw', 'open', 'paint'],
  ...myApps.map(a => ['★ ' + a.l, 'app-launch', a.p]),
  ['⌨ Keys', 'open', 'kb'], ['👁 Peek', 'peek'], ['⟳ Center', 'recenter'], ['⚙ Settings', 'open', 'set'],
];
function drawDock() {
  const items = dockItems(), pages = Math.ceil(items.length / DOCK_PER_PAGE);
  dockPage = Math.max(0, Math.min(pages - 1, dockPage));
  for (const b of dock.bodies) {
    b.replaceChildren(row(btn('◀', 'dock-page', '-1'),
      ...items.slice(dockPage * DOCK_PER_PAGE, (dockPage + 1) * DOCK_PER_PAGE).map(([label, action, arg]) => btn(label, action, arg)),
      btn('▶', 'dock-page', '1')));
  }
}
drawDock();

// Reels (TikTok, Shorts) want a tall window; ordinary videos and sites want a wide one.
function setShape(win, tall) {
  win.tall = tall;
  win.w = tall ? 540 : 924; win.h = tall ? 1010 : 728; win.scale = tall ? .82 : 1.15;
  for (const el of win.els) { el.style.width = win.w + 'px'; el.style.height = win.h + 'px'; el.classList.toggle('tall', tall); }
  if (win.big || (typeof theater !== 'undefined' && theater && theater.win === win)) fitTheater(win);
}
const isReels = u => /tiktok\.com|youtube\.com\/shorts|facebook\.com|instagram\.com|x\.com|reddit\.com|pinterest\.com/.test(u);   // scrolling feeds are tall
setInterval(() => {
  if (!native) return;
  for (const win of browsers) {
    if (!win.open) continue;
    const kind = isReels(native.url(win.slot) || '');
    if (kind !== win.lastKind) { win.lastKind = kind; setShape(win, kind); }
  }
}, 700);
// A window that loads or reloads comes to where you are looking; one that was there steps left.
function bringAhead(win) {
  openWindow(win, q); win.pitch = 0;
  const other = browsers.find(b => b !== win && b.open);
  if (other && Math.abs(Math.atan2(Math.sin(win.yaw - other.yaw), Math.cos(win.yaw - other.yaw))) < 0.6) other.yaw = win.yaw - 0.85;
  if (home.open) home.yaw = Math.min(...browsers.filter(b => b.open).map(b => b.yaw)) - 0.8;
}

/* Browser window: the page itself is drawn by Android on top of the empty area. */
for (const b of browsers.flatMap(w => w.bodies)) {
  b.append(row(btn('◀', 'page-cmd', 'back'), btn('⟳', 'page-cmd', 'reload'), btn('⌂ Apps', 'open', 'home'),
    btn('▯ Shape', 'page-shape'), btn('⏮ Prev', 'page-cmd', 'prev'), btn('⏭ Next', 'page-cmd', 'next'), btn('▲', 'page-cmd', 'up'), btn('▼', 'page-cmd', 'down'), btn('⏯ Auto', 'page-cmd', 'keep'), btn('⌨', 'page-type')),
    box('page-area'));
}

// Theater button next to the close mark of every video window.
for (const win of [...browsers, yt]) for (const el of win.els) el.querySelector('.bar').insertBefore(btn('🎭 Theater', 'theater'), el.querySelector('.bar [data-act="smaller"]'));

/* ---------- theater: one big screen in a dark room ---------- */
const cinebar = createWindow({ id: 'cinebar', title: '', w: 330, h: 74, pitch: -38*DEG, scale: 1, dist: 1100, bar: false });
for (const b of cinebar.bodies) b.append(row(btn('⌂ Home', 'theater-exit'), btn('👁', 'peek')));
const vbar = createWindow({ id: 'vbar', title: '', w: 560, h: 74, pitch: -24*DEG, scale: 1, dist: 1000, bar: false });
for (const b of vbar.bodies) b.append(row(btn('⤡ Back', 'full-restore'), btn('⏮', 'full-cmd', 'prev'), btn('⏭', 'full-cmd', 'next'), btn('🎭', 'full-theater'), btn('⟳', 'full-cmd', 'reload')));
let fullWin = null, vbarUntil = 0;
function showVbar() { vbar.open = true; vbar.yaw = fullWin ? fullWin.yaw : 0; vbarUntil = performance.now() + 4500; }
let theater = null;
function enterTheater(win) {
  if (theater) return;
  const saved = windows.filter(w => w.open && w !== win);
  saved.forEach(w => { w.open = false; });
  theater = { win, saved, was: { yaw: win.yaw, pitch: win.pitch, dist: win.dist, scale: win.scale, rest: win.rest } };
  win.yaw = anglesFrom(screenRay(eyeW / 2, eyeH / 2, eyeW, eyeH, focal, q)).yaw; win.pitch = 0;
  win.dist = win.rest = 2600;
  fitTheater(win);
  win.open = true; cinebar.open = true; cinebar.yaw = win.yaw;
  stage.classList.add('theater');
  dotSeen = { at: performance.now(), f: null };
  toast('Theater. Look down for the Home bar.');
}
// The screen fills most of the view (a tall reels window fills the height instead).
function fitTheater(win) {
  const hasPage = !!win.els[0].querySelector('.page-area');
  const area = hasPage ? pageArea(win) : { x: 0, y: 0, w: win.w, h: win.h };
  const byWidth = 0.9 * eyeW * win.dist / (focal * area.w), byHeight = 0.9 * eyeH * win.dist / (focal * area.h);
  win.scale = Math.min(byWidth, byHeight) / (stereo ? 1.15 : 1);
  win.pitch = Math.atan((area.y + area.h / 2 - win.h / 2) * win.scale / win.dist);    // the screen itself sits straight ahead
}
function leaveTheater() {
  if (!theater) return;
  const { win, saved, was } = theater;
  Object.assign(win, was);
  saved.forEach(w => { w.open = true; });
  cinebar.open = false; theater = null; hidden = false;
  stage.classList.remove('theater', 'peek');
}
// In the theater the dot is hidden. It shows when you tilt your head down, and goes away after 3 seconds of staying still.
let dotSeen = { at: 0, f: null };
function dotVisible(now) {
  if (!theater) return true;
  const f = qRotate(q, [0, 0, -1]);
  if (dotSeen.f && Math.hypot(f[0] - dotSeen.f[0], f[1] - dotSeen.f[1], f[2] - dotSeen.f[2]) > 0.012) dotSeen.at = now;   // head moved
  dotSeen.f = f;
  return f[1] < -0.42 && now - dotSeen.at < 3000;
}

/* ---------- games ---------- */
for (const b of games.bodies) b.append(row(btn('✕ O', 'game', 'ttt'), btn('🃏 Memory', 'game', 'mem'), btn('🫧 Bubbles', 'game', 'bubbles')),
  box('game-board'), text('Pick a game.', 'note game-note'));
let game = '', ttt = [], cards = [], shown = [], matched = new Set(), score = 0, waiting = 0;
const bubbles = Array.from({ length: 6 }, (_, i) => {
  const win = createWindow({ id: 'bubble' + i, title: '', w: 160, h: 160, bar: false });
  win.toy = true;
  for (const b of win.bodies) b.append(btn('🫧', 'bubble', i, 'bubble-btn'));
  return win;
});
function placeBubble(win) {          // somewhere in front, near or far
  const ahead = anglesFrom(qRotate(q, [0, 0, -1]));
  Object.assign(win, { yaw: ahead.yaw + (Math.random() - .5) * 1.1, pitch: (Math.random() - .35) * .7, dist: 430 + Math.random() * 420 });
}
const say = msg => games.bodies.forEach(b => b.querySelector('.game-note').textContent = msg);
function board(cols, labels, act) {
  for (const b of games.bodies) {
    const grid = b.querySelector('.game-board');
    grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    grid.replaceChildren(...labels.map((l, i) => btn(l, act, i, 'cell')));
  }
}
const clearBubbles = () => bubbles.forEach(w => w.open = false);
function startGame(name) {
  game = name; clearTimeout(waiting); waiting = 0; clearBubbles();
  if (name === 'ttt') { ttt = Array(9).fill(''); board(3, ttt, 'ttt'); say('You are X. Pinch a square.'); }
  if (name === 'mem') { cards = shuffledPairs(['🍎', '🚀', '🐟', '⭐', '🎈', '🌙']); shown = []; matched = new Set(); board(3, cards.map(() => '?'), 'mem'); say('Find the pairs.'); }
  if (name === 'bubbles') {
    score = 0; board(1, [], 'bubble'); say('Touch the bubbles with a finger. Score: 0');
    for (const w of bubbles) { openWindow(w); placeBubble(w); }
  }
}
function playSquare(i) {
  if (ttt[i] || winner(ttt)) return;
  ttt[i] = 'X';
  if (!winner(ttt)) ttt[computerMove(ttt)] = 'O';
  board(3, ttt, 'ttt');
  const end = winner(ttt);
  say(end === 'X' ? 'You win! Press ✕ O to play again.' : end === 'O' ? 'Computer wins. Press ✕ O to try again.' : end ? 'Draw. Press ✕ O to play again.' : 'Your turn.');
}
function flip(i) {
  if (waiting || shown.includes(i) || matched.has(i)) return;
  shown.push(i);
  const draw = () => board(3, cards.map((c, n) => shown.includes(n) || matched.has(n) ? c : '?'), 'mem');
  draw();
  if (shown.length < 2) return;
  const [x, y] = shown;
  if (cards[x] === cards[y]) { matched.add(x).add(y); shown = []; say(matched.size === cards.length ? 'All pairs found!' : 'A pair!'); }
  else waiting = setTimeout(() => { waiting = 0; shown = []; draw(); }, 900);
}
function popBubble(i) {
  if (!bubbles[i].open) return;
  score++; placeBubble(bubbles[i]); say('Touch the bubbles with a finger. Score: ' + score);
}

/* YouTube: two players (one per eye); the right one is muted and kept in step with the left. */
const YT_ORIGIN = 'https://www.youtube-nocookie.com';
const ytFrames = [], ytTime = [0, 0];
let ytPlaying = false, ytMuted = false, ytVideo = '';
for (const [i, b] of yt.bodies.entries()) {
  const screen = box('video-box');
  screen.append(text('Choose a video. Paste a YouTube link below, then press Go.'));
  b.append(screen, row(fieldEl('yt'), btn('Paste', 'paste', 'yt'), btn('Go', 'go', 'yt')),
    row(btn('⏯', 'yt-toggle'), btn('⏪ 10s', 'yt-seek', -10), btn('10s ⏩', 'yt-seek', 10), btn('🔇', 'yt-mute'), btn('List', 'yt-list')),
    box('scroll results hidden'));
}
const ytCmd = (i, func, args = []) =>
  ytFrames[i]?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), YT_ORIGIN);
function play(id, start = 0) {
  ytVideo = id;
  ytFrames.length = 0; ytTime.fill(start); ytPlaying = true; ytMuted = false;
  yt.bodies.forEach((b, i) => {
    const f = document.createElement('iframe');
    f.allow = 'autoplay; encrypted-media; fullscreen';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    if (stereo || i === 0) {
      f.src = `${YT_ORIGIN}/embed/${id}?autoplay=1&playsinline=1&enablejsapi=1&rel=0&origin=${encodeURIComponent(location.origin)}&start=${Math.floor(start)}${i ? '&mute=1' : ''}`;
      f.onload = () => f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: i }), YT_ORIGIN);
      ytFrames[i] = f;
    }
    b.querySelector('.video-box').replaceChildren(f);
    b.querySelector('.results').classList.add('hidden');
  });
}
addEventListener('message', e => {
  if (e.origin !== YT_ORIGIN) return;
  const i = ytFrames.findIndex(f => f?.contentWindow === e.source);
  if (i < 0) return;
  let d; try { d = JSON.parse(e.data); } catch { return; }
  if (typeof d.info?.currentTime !== 'number') return;
  ytTime[i] = d.info.currentTime;
  if (i === 0 && ytFrames[1] && Math.abs(ytTime[0] - ytTime[1]) > 0.6) { ytCmd(1, 'seekTo', [ytTime[0], true]); ytTime[1] = ytTime[0]; }
});
async function playInput(v) {
  const id = youtubeId(v);
  if (id) return play(id);
  if (!settings.key) return toast('To search by words, add a free YouTube API key in Settings. Or paste a video link.');
  try {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=12&q=${encodeURIComponent(v)}&key=${encodeURIComponent(settings.key)}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error?.message || r.status);
    for (const b of yt.bodies) {
      const list = b.querySelector('.results');
      list.replaceChildren(...data.items.map(it => {
        const item = btn('', 'yt-play', it.id.videoId, 'item');
        const img = new Image(); img.src = it.snippet.thumbnails.default.url;
        const s = document.createElement('span'); s.textContent = it.snippet.title.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
        item.append(img, s);
        return item;
      }));
      list.scrollTop = 0;
      list.classList.remove('hidden');
    }
  } catch (err) { toast('YouTube search failed: ' + err.message); }
}

/* Search: Wikipedia text drawn by us, so hand and controller can use all of it in both eyes. */
for (const b of wiki.bodies) b.append(
  row(fieldEl('wiki'), btn('Go', 'go', 'wiki')), box('scroll article'), row(btn('▲', 'scroll', -1), btn('▼', 'scroll', 1)));
const WIKI = 'https://en.wikipedia.org/w/api.php?format=json&origin=*&action=query';
const fill = make => wiki.bodies.forEach(b => { const a = b.querySelector('.article'); a.replaceChildren(...make()); a.scrollTop = 0; });
async function wikiSearch(term) {
  if (!term.trim()) return;
  fill(() => [text('Searching…')]);
  try {
    const d = await (await fetch(`${WIKI}&list=search&srlimit=12&srsearch=${encodeURIComponent(term)}`)).json();
    const hits = d.query.search;
    fill(() => hits.length ? hits.map(h => btn(h.title, 'wiki-open', h.title, 'item')) : [text('Nothing found.')]);
  } catch { fill(() => [text('Could not reach Wikipedia. Check your internet.')]); }
}
async function wikiOpen(title) {
  fill(() => [text('Loading…')]);
  try {
    const d = await (await fetch(`${WIKI}&prop=extracts|pageimages&explaintext=1&pithumbsize=1200&titles=${encodeURIComponent(title)}`)).json();
    const page = Object.values(d.query.pages)[0];
    fill(() => {
      const out = [text(page.title, 'title')];
      if (page.thumbnail) { const img = new Image(); img.src = page.thumbnail.source; out.push(img); }
      out.push(text(page.extract || 'No text.', 'prose'));
      return out;
    });
  } catch { fill(() => [text('Could not load the page.')]); }
}

/* Web: real pages in a frame. Only works for sites that allow being shown inside another page. */
for (const b of web.bodies) {
  const view = box('web-view');
  view.append(text('Type a search or address, then Go. Some sites refuse to open inside another app.'));
  b.append(row(fieldEl('web'), btn('Go', 'go', 'web')), view,
    row(btn('▲', 'web-scroll', -1), btn('▼', 'web-scroll', 1), btn('Open in Chrome', 'web-out')));
}
let webAddress = '', webY = 0;
function loadWeb(url) {
  webAddress = url; webY = 0;
  web.bodies.forEach((b, i) => {
    const view = b.querySelector('.web-view');
    if (!stereo && i) return view.replaceChildren();
    const f = document.createElement('iframe');
    f.sandbox = 'allow-scripts allow-same-origin allow-forms allow-popups';
    f.src = url;
    view.replaceChildren(f);
  });
}
function webScroll(dir) {
  // We cannot scroll another site's page, so the frame is very tall and we slide it.
  webY = Math.max(0, Math.min(2600, webY + dir * 300));
  document.querySelectorAll('.web-view iframe').forEach(f => f.style.transform = `translateY(${-webY}px)`);
}

/* Keyboard */
let shift = false;
const rows = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm.-_', ['⇧', 'space', '⌫', '/', ':', 'Enter']];
for (const b of kb.bodies) for (const r of rows) b.append(row(...[...r].map(k => btn(k, 'key', k, 'key' + (k === 'space' ? ' wide' : '')))));

/* Settings */
const sliders = [['cam', 'Room size (+ = farther away)', 4, 25, 110], ['fov', 'View width', 5, 50, 100], ['sep', 'Eye depth', 5, 0, 90], ['opacity', 'Window solidness', .08, .2, 1]];
for (const b of set.bodies) {
  for (const [k, label] of sliders) b.append(row(text(label, 'label'), btn('−', 'adjust', k + ':-1'), btn('+', 'adjust', k + ':1')));
  b.append(row(fieldEl('key'), btn('Paste', 'paste', 'key'), btn('Save', 'go', 'key')),
    row(text('Look to click', 'label'), btn('On / Off', 'dwell-toggle')),
    text('Controller test: press any button and its name shows at the bottom of the view.'));
}

/* 3D */
for (const b of model3d.bodies) b.append(row(btn('✨ Animation', 'open', 'powers'), btn('Load .glb file', 'm3d-file'), btn('Spin', 'm3d-spin'), btn('Bring here', 'm3d-here'), btn('Reset', 'm3d-reset'), btn('🌍 World', 'world')));
let modelView = null, modelLoading = null;
function needModel() {
  modelLoading ||= createModelView($('#gl')).then(v => modelView = v)
    .catch(() => { modelLoading = null; toast('Could not load the 3D engine. Check your internet.'); });
  return modelLoading;
}
$('#file').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  try { await needModel(); await modelView.load(url); toast('Loaded ' + file.name); }
  catch { toast('Could not open that file. Use a .glb model.'); }
  finally { URL.revokeObjectURL(url); e.target.value = ''; }
});

/* ---------- another world around you ---------- */
let world = null, worldAt = -1, worldBusy = false;
async function nextWorld() {
  if (worldBusy) return;
  const next = worldAt + 1;
  if (next >= WORLDS.length) {
    worldAt = -1; stage.classList.remove('in-world');
    return toast('Back in your room.');
  }
  worldBusy = true;
  const first = worldAt < 0;
  if (first) stage.classList.add('scanning');     // a visual effect; the room is not measured
  toast(first ? 'Opening another world…' : 'Loading…', 20000);
  try {
    world ||= createWorld([...document.querySelectorAll('.world')]);
    const [photo] = await Promise.all([loadPhoto(WORLDS[next].id), new Promise(r => setTimeout(r, first ? 2500 : 0))]);
    world.setPhoto(photo);
    worldAt = next;
    stage.classList.add('in-world');
    toast(WORLDS[next].name + '. Press 🌍 again for the next one. Do not walk while you are in it.', 6000);
  } catch { toast('Could not load that world. Check your internet.'); }
  finally { worldBusy = false; stage.classList.remove('scanning'); }
}

/* ---------- powers: the hands cast energy ---------- */
const sound = createSound(), effects = createEffects(sound);
const ink = createDrawing(), inks = [...document.querySelectorAll('.ink')];
let inkDrawn = false;
function drawInk() {
  if (!ink.busy && !inkDrawn) return;
  inks.forEach((c, i) => {
    if (c.width !== eyeW || c.height !== eyeH) { c.width = eyeW; c.height = eyeH; }
    ink.draw(c.getContext('2d'), q, eyeOffset(i), focal, eyeW, eyeH);
  });
  inkDrawn = ink.busy;
}
let frameNo = 0;
const inkHands = new Map();
let moves = createMoves(), fxDrawn = false;
const fxCanvases = [...document.querySelectorAll('.fx')];
for (const b of pw.bodies) b.append(
  text('☝ One finger: blue orb\n✌ Two fingers: red orb\nPush the hand forward to throw it.\n✊ Fist, punch forward: smash the wall\n🤲 Two open hands close together: charge, then push', 'note moves-help'),
  row(btn('Blue', 'cast', 'blue'), btn('Red', 'cast', 'red'), btn('Beam', 'cast', 'beam'), btn('Smash', 'cast', 'punch')),
  text('Show your hand to the camera.', 'title move-label'));
const moveLabel = s => pw.bodies.forEach(b => { const el = b.querySelector('.move-label'); if (el.textContent !== s) el.textContent = s; });
const pointAt = (x, y, dist) => rayAt(x, y).map(v => v * dist);
function cast(type, x, y, from, level, now) {
  const dir = rayAt(x, y);
  if (type === 'punch') effects.punch(dir, now);
  else if (type === 'beam') effects.beam(dir, from, level, now);
  else effects.throwOrb(dir, from, type, now);
}
// hands: {key, x, y, size, pose, reach} in eye pixels
function usePowers(list, now) {
  const step = moves(list, now);
  const near = 430;
  effects.setHeld(
    step.orbs.map(o => ({ color: o.color, pos: pointAt(o.x, o.y, near) })),
    step.charge && { level: step.charge.level, pos: pointAt(step.charge.x, step.charge.y, near) });
  for (const e of step.events) cast(e.type === 'throw' ? e.color : e.type, e.x, e.y, pointAt(e.x, e.y, near), e.level, now);
  if (step.label) moveLabel(step.label);
}
function drawEffects(now) {
  if (!effects.busy && !fxDrawn) return;
  effects.update(now);
  fxCanvases.forEach((c, i) => {
    if (c.width !== eyeW || c.height !== eyeH) { c.width = eyeW; c.height = eyeH; }
    effects.draw(c.getContext('2d'), now, q, eyeOffset(i), focal, eyeW, eyeH);
  });
  fxDrawn = effects.busy;
}

/* ---------- actions ---------- */
function save() { store.set('settings2', settings); applySettings(); }
const byId = id => windows.find(w => w.id === id);
function closeWindow(win) {
  win.open = false;
  // Stop sound and loading when a window is closed.
  if (win === yt) { ytVideo = ''; yt.bodies.forEach(b => b.querySelector('.video-box').replaceChildren()); ytFrames.length = 0; }
  if (win === web) webAddress = '';
  if (win === web) web.bodies.forEach(b => b.querySelector('.web-view').replaceChildren());
  if (win === model3d) { holo.open = false; $('#pick').hidden = true; if (pw.open) closeWindow(pw); }
  if (win === games) { game = ''; clearBubbles(); }
  if (win === paint) { for (const id of inkHands.keys()) ink.end(); inkHands.clear(); }
  if (win === pw) { effects.clear(); moves = createMoves(); holo.open = model3d.open; }
  if (win.slot != null) { native?.close(win.slot); win.url = ''; if (focused === 'page' && activePage === win) focused = null; }
  if (win === kb && focused === 'page') focused = null;
}
function act(name, arg, win) {
  if (win) focusWindow(win);
  switch (name) {
    case 'open': {
      const target = byId(arg);
      if (target.open && arg === 'kb') return closeWindow(target);
      const others = windows.filter(w => w.open && w !== target && !w.toy && ['yt', 'wiki', 'web', 'chrome', 'chrome2', 'games', 'm3d'].includes(w.id)).length;
      openWindow(arg === 'home' ? target : target, arg === 'home' ? null : q);
      if (arg === 'home') { const f = browsers.find(b => b.open) || windows.find(w => w.open && w !== home && w !== dock && !w.toy); target.yaw = f ? f.yaw - 0.8 : 0; }
      if (others && ['yt', 'wiki', 'web', 'chrome', 'games'].includes(arg)) {
        target.yaw += (others % 2 ? -1 : 1) * Math.ceil(others / 2) * 0.62;     // next to it, about 35 degrees apart
      }
      if (arg === 'kb') kbPlaced = false;
      if (home.open && !['home', 'kb', 'set', 'paint', 'phone'].includes(arg)) home.yaw = target.yaw - 0.8;
      if (arg === 'powers') { target.yaw -= 32*DEG; holo.open = false; }  // beside the view; the model steps aside
      const field = { yt: 'yt', wiki: 'wiki', web: 'web' }[arg];
      if (field) { focused = field; openWindow(kb, q); kbPlaced = false; drawFields(); }
      if (arg === 'm3d') { holo.open = true; holo.yaw = target.yaw; holo.pitch = 0; needModel(); $('#pick').hidden = false; }
      return;
    }
    case 'close': return closeWindow(win);
    case 'browse': {
      const host = new URL(arg).host.replace(/^(m|www)\./, '');
      // The same site opens in its own window again; a different site takes a free window, so two can be open together.
      const win2 = browsers.find(b => b.open && b.url && b.url.includes(host)) || browsers.find(b => !b.open)
        || browsers.reduce((a, b) => (a.z < b.z ? a : b));
      win2.url = arg; win2.lastKind = null; activePage = win2;
      bringAhead(win2);
      return native.open(win2.slot, arg);
    }
    case 'animation': act('open', 'm3d'); act('open', 'powers'); return;
    case 'page-cmd': if (arg === 'reload') bringAhead(win); activePage = win; return native.command(win.slot, arg);
    case 'page-shape': return setShape(win, !win.tall);
    case 'page-type': focused = 'page'; activePage = win; openWindow(kb, q); kbPlaced = false; return drawFields();
    case 'game': return startGame(arg);
    case 'ttt': return playSquare(+arg);
    case 'mem': return flip(+arg);
    case 'bubble': return popBubble(+arg);
    case 'cast': {       // buttons, for trying a move with the controller
      const p = { x: eyeW / 2, y: eyeH * .42 };
      return cast(arg, p.x, p.y, pointAt(p.x, eyeH * .7, 430), 1, performance.now());
    }
    case 'bigger': win.scale = Math.min(3, win.scale * 1.15); return;
    case 'smaller': win.scale = Math.max(.3, win.scale / 1.15); return;
    case 'field': focused = arg; openWindow(kb, q); kbPlaced = false; return drawFields();
    case 'paste': focused = arg; return paste();
    case 'go': closeWindow(kb); return fields[arg].go(fields[arg].value);
    case 'key': {
      if (arg === '⇧') { shift = !shift; document.querySelectorAll('.key').forEach(k => { if (k.dataset.arg.length === 1) k.textContent = shift ? k.dataset.arg.toUpperCase() : k.dataset.arg; }); return; }
      if (arg === 'Enter') { const page = focused === 'page'; type('Enter'); return page ? undefined : closeWindow(kb); }
      return type(arg === 'space' ? ' ' : arg === '⌫' ? 'Backspace' : shift ? arg.toUpperCase() : arg);
    }
    case 'app-pick': picking = !picking; pickPage = 0;
      if (picking && !allApps) { try { allApps = native ? JSON.parse(bridge.apps()) : []; } catch { allApps = []; } if (!allApps.length) allApps = null; }
      return drawPhone();
    case 'app-page': pickPage = Math.max(0, Math.min(Math.ceil(pickList().length / 12) - 1, pickPage + +arg)); return drawPhone();
    case 'app-toggle': {
      const a = pickList().find(x => x.p === arg);
      if (a) { myApps = myApps.some(m => m.p === arg) ? myApps.filter(m => m.p !== arg) : [...myApps, a]; try { store.set('apps', myApps); } catch { toast('Too many apps to save'); } }
      drawDock(); return drawPhone();
    }
    case 'app-launch': {
      // Apps that have a website open as a window here. Android cannot put any other app inside this one.
      if (arg.startsWith('web:')) return act('browse', arg.slice(4), win);
      if (BUILTIN[arg]) return act('open', BUILTIN[arg], win);
      const site = SITES[arg];
      if (site) return act('browse', site, win);
      return bridge ? bridge.launch(arg) : toast('Phone apps work in the Android app only.');
    }
    case 'calc-key': return calc.press(arg);
    case 'maximize': {
      // Full screen: just the picture, big, with the room behind it. Tap the video to bring the controls up.
      if (win.big) { Object.assign(win, win.big); win.big = null; win.els.forEach(e => e.classList.remove('full')); stage.classList.remove('fullon'); vbar.open = false; fullWin = null; return; }
      if (fullWin) act('maximize', undefined, fullWin);
      win.big = { scale: win.scale, dist: win.dist, yaw: win.yaw, pitch: win.pitch, rest: win.rest };
      win.dist = win.rest = 1700;
      win.yaw = anglesFrom(screenRay(eyeW / 2, eyeH / 2, eyeW, eyeH, focal, q)).yaw;
      win.els.forEach(e => e.classList.add('full')); stage.classList.add('fullon');
      fullWin = win; fitTheater(win); showVbar(); return;
    }
    case 'dock-page': dockPage += +arg; return drawDock();
    case 'full-restore': return fullWin && act('maximize', undefined, fullWin);
    case 'full-theater': return fullWin && act('theater', undefined, fullWin);
    case 'full-cmd': if (fullWin?.slot != null) { showVbar(); return native.command(fullWin.slot, arg); } return;
    case 'theater': return enterTheater(win);
    case 'theater-exit': return leaveTheater();
    case 'ink-color': inkColor = arg; return;
    case 'ink-size': inkSize = +arg; return;
    case 'ink-undo': return ink.undo();
    case 'ink-clear': return ink.clear();
    case 'dwell-toggle': settings.dwell = !settings.dwell; save(); return toast('Look to click: ' + (settings.dwell ? 'on' : 'off'));
    case 'peek': hidden = !hidden; stage.classList.toggle('peek', hidden); return;
    case 'world': return nextWorld();
    case 'recenter': return recenter();
    case 'adjust': {
      const [k, d] = arg.split(':');
      const [, , step, min, max] = sliders.find(s => s[0] === k);
      settings[k] = +Math.max(min, Math.min(max, settings[k] + step * +d)).toFixed(2);
      return save();
    }
    case 'scroll': return document.querySelectorAll('.article').forEach(a => a.scrollTop += 260 * +arg);
    case 'wiki-open': return wikiOpen(arg);
    case 'web-scroll': return webScroll(+arg);
    case 'web-out': if (webAddress) window.open(webAddress.replace('igu=1&', ''), '_blank', 'noopener'); return;
    case 'yt-toggle': ytPlaying = !ytPlaying; ytFrames.forEach((_, i) => ytCmd(i, ytPlaying ? 'playVideo' : 'pauseVideo')); return;
    case 'yt-seek': { const t = Math.max(0, ytTime[0] + +arg); ytFrames.forEach((_, i) => ytCmd(i, 'seekTo', [t, true])); ytTime.fill(t); return; }
    case 'yt-mute': ytMuted = !ytMuted; return ytCmd(0, ytMuted ? 'mute' : 'unMute');
    case 'yt-play': return play(arg);
    case 'yt-list': return yt.bodies.forEach(b => b.querySelector('.results').classList.toggle('hidden'));
    case 'm3d-file': return toast('Tap the 📁 Model button at the top of the phone screen to choose a file.', 6000);
    case 'm3d-spin': holo.spin = !holo.spin; return;
    case 'm3d-here': { const a = anglesFrom(qRotate(q, [0, 0, -1])); Object.assign(holo, { yaw: a.yaw, pitch: a.pitch }); return; }
    case 'm3d-reset': Object.assign(holo, { scale: 1, rx: .2, ry: 0, dist: 800 }); return;
  }
}

/* ---------- pointing: hands, controller, touch all use this ---------- */
const rayAt = (x, y) => screenRay(x, y, eyeW, eyeH, focal, q);
function hitHolo(ray) {
  if (!holo.open) return false;
  const d = dirFrom(holo.yaw, holo.pitch);
  return Math.acos(Math.min(1, ray[0]*d[0] + ray[1]*d[1] + ray[2]*d[2])) < Math.atan(170 * holo.scale / holo.dist);
}

const drags = new Map();   // one entry per active pinch / press
// Where on the web page a hit on the browser window lands (0..1), or null outside the page.
function pageArea(win) {
  const el = win.els[0].querySelector('.page-area');
  let x = 0, y = 0;
  for (let n = el; n && n !== win.els[0]; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
function onPage(hit) {
  if (!native || hit?.win?.slot == null || hit.el) return null;
  const a = pageArea(hit.win), u = (hit.x - a.x) / a.w, v = (hit.y - a.y) / a.h;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { u, v, win: hit.win } : null;
}
function startStretch(target) {
  const pair = [...drags.values()].filter(d => d.target === target);
  if (pair.length === 2) pair.forEach(d => Object.assign(d, { span: Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) || 1, base: target.scale }));
}
// `size` is how big the hand looks to the camera: smaller means farther away.
function press(id, x, y, size = 0) {
  const ray = rayAt(x, y), hit = pick(ray), a = anglesFrom(ray);
  if (carry) { carry = null; return; }
  const grab = target => drags.set(id, { target, x, y, size, size0: size, dist0: target.dist, dyaw: target.yaw - a.yaw, dpitch: target.pitch - a.pitch });
  const held = [...drags.values()].find(d => !d.page);
  if (held) { grab(held.target); return startStretch(held.target); }   // second hand: stretch
  if (hit) {
    focusWindow(hit.win);
    if (hit.el) return act(hit.el.dataset.act, hit.el.dataset.arg, hit.win);
    const at = onPage(hit);
    if (at) { activePage = at.win; if (at.win.big) showVbar(); drags.set(id, { page: true, v0: at.v, ...at }); return native.touch(at.win.slot, 'down', at.u, at.v); }
    if (![...browsers, home, dock].includes(hit.win) || hit.onBar) grab(hit.win);
  } else if (hitHolo(ray)) grab(holo);
}
function move(id, x, y, size = 0) {
  const d = drags.get(id);
  if (!d) return;
  if (d.page) {
    const at = onPage(pick(rayAt(x, y)));
    if (at && at.win === d.win) { Object.assign(d, at); native.touch(d.win.slot, 'move', at.u, Math.max(0, Math.min(1, d.v0 + (at.v - d.v0) * 2.2))); }
    return;
  }
  d.x = x; d.y = y;
  if (size) d.size = d.size ? d.size + (size - d.size) * 0.35 : size;   // smooth out shaking
  const pair = [...drags.values()].filter(o => o.target === d.target);
  if (pair.length === 2 && d.span) {           // two hands: stretch to resize
    const span = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
    d.target.scale = Math.max(.3, Math.min(4, d.base * span / d.span));
    return;
  }
  const a = anglesFrom(rayAt(x, y));
  d.target.yaw = a.yaw + d.dyaw;
  d.target.pitch = Math.max(-1.3, Math.min(1.3, a.pitch + d.dpitch));
  if (d.size && d.size0) d.target.dist = Math.max(350, Math.min(3000, d.dist0 * Math.max(.7, Math.min(1.4, d.size0 / d.size))));
}
function release(id) {
  const gone = drags.get(id);
  if (!gone) return;
  drags.delete(id);
  if (gone.page) return native.touch(gone.win.slot, 'up', gone.u, Math.max(0, Math.min(1, gone.v0 + (gone.v - gone.v0) * 2.2)));
  for (const d of drags.values()) {          // the other hand carries on without a jump
    if (d.target !== gone.target) continue;
    const at = anglesFrom(rayAt(d.x, d.y));
    Object.assign(d, { dyaw: d.target.yaw - at.yaw, dpitch: d.target.pitch - at.pitch, span: 0, size0: d.size, dist0: d.target.dist });
  }
}

// Controller / head aiming point.
const aim = () => ({ x: eyeW / 2 + cursor.x, y: eyeH / 2 + cursor.y });
function select() {
  if (carry) { carry = null; return; }
  const p = aim(), ray = rayAt(p.x, p.y), hit = pick(ray);
  if (hit?.el) return act(hit.el.dataset.act, hit.el.dataset.arg, hit.win);
  const at = onPage(hit);
  if (at) { activePage = at.win; native.touch(at.win.slot, 'down', at.u, at.v); return native.touch(at.win.slot, 'up', at.u, at.v); }
  if (hit?.onBar) { focusWindow(hit.win); carry = hit.win; toast('Turn your head to move it. Press again to drop.'); }
  else if (hit) focusWindow(hit.win);
  else if (hitHolo(ray)) carry = holo;
}
function back() {
  if (carry) { carry = null; return; }
  const top = windows.filter(w => w.open && !w.toy && w !== home && w !== dock).sort((a, b) => b.z - a.z)[0];
  if (top) closeWindow(top);
}

/* Keyboard keys (real Bluetooth keyboard, or a controller that sends keys) */
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey) return;
  const nav = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
  if (nav) { cursor.x += nav[0]; cursor.y += nav[1]; clampCursor(); }
  else if (focused === 'page' && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter')) type(e.key);
  else if (focused && (e.key.length === 1 || e.key === 'Backspace')) type(e.key);
  else if (e.key === 'Enter') {
    if (focused && fields[focused].value) { type('Enter'); focused = null; closeWindow(kb); drawFields(); }
    else select();
  }
  else if (e.key === 'Escape') { if (focused) { focused = null; drawFields(); } else back(); }
  else if (e.key === ' ') select();
  else return;
  e.preventDefault();
  if (!nav) toast('Key: ' + e.key, 600);
});
function clampCursor() {
  cursor.x = Math.max(-eyeW / 2 + 8, Math.min(eyeW / 2 - 8, cursor.x));
  cursor.y = Math.max(-eyeH / 2 + 8, Math.min(eyeH / 2 - 8, cursor.y));
}

/* Gamepad-mode controller */
let padWas = [];
function pollPad() {
  const pad = [...(navigator.getGamepads?.() || [])].find(Boolean);
  if (!pad) return;
  const [ax = 0, ay = 0] = pad.axes;
  if (Math.abs(ax) > .25) cursor.x += ax * 6;
  if (Math.abs(ay) > .25) cursor.y += ay * 6;
  clampCursor();
  pad.buttons.forEach((b, i) => {
    if (b.pressed && !padWas[i]) {
      toast('Controller button ' + i, 900);
      if (i === 0 || i === 7) select();
      else if (i === 1) back();
      else if (i === 2) act('open', 'kb');
      else if (i === 3) recenter();
    }
    padWas[i] = b.pressed;
  });
}

/* Touch / mouse */
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('button, #pick')) return;
  if (e.pointerType === 'mouse' && stereo) return e.button === 2 ? back() : select();  // controller in mouse mode
  const { x, y } = inEye(e);
  press('ptr', x, y);
  if (!drags.has('ptr') && !pick(rayAt(x, y))) lookDrag = { x: e.clientX, y: e.clientY };
});
let lookDrag = null;
function inEye(e) {          // screen touch -> position inside whichever eye it landed on
  const right = eyesEl[1].getBoundingClientRect();
  const eye = stereo && e.clientX >= right.left ? right : eyesEl[0].getBoundingClientRect();
  return { x: e.clientX - eye.left, y: e.clientY - eye.top };
}
stage.addEventListener('pointermove', e => {
  if (lookDrag) {
    look.yaw += (e.clientX - lookDrag.x) / focal; look.pitch += (e.clientY - lookDrag.y) / focal;
    lookDrag = { x: e.clientX, y: e.clientY };
  } else { const p = inEye(e); move('ptr', p.x, p.y); }
});
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { release('ptr'); lookDrag = null; });
stage.addEventListener('contextmenu', e => e.preventDefault());

/* Hands */
let detect = null, lastHands = [];
const wasPinched = new Set();
const overlays = [...document.querySelectorAll('.hands')];
const picture = () => cameraFrame(videos[0].videoWidth || 16, videos[0].videoHeight || 9, eyeW, eyeH, focal, settings.cam);
function videoToEye(p) {   // position in the camera picture (0..1) -> eye pixels
  const f = picture();
  return { x: f.x + p.x * f.w, y: f.y + p.y * f.h };
}
function drawHands(hands) {
  const sharp = window.devicePixelRatio || 1;
  for (const c of overlays) {
    const g = c.getContext('2d');
    g.setTransform(sharp, 0, 0, sharp, 0, 0);
    g.clearRect(0, 0, eyeW, eyeH);
    for (const h of hands) {
      const P = h.pts.map(videoToEye);
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2; g.lineCap = 'round';
      for (const chain of [[0,1,2,3,4], [0,5,6,7,8], [5,9,10,11,12], [9,13,14,15,16], [13,17,18,19,20], [0,17]]) {
        g.beginPath(); chain.filter(i => P[i]).forEach((i, n) => g[n ? 'lineTo' : 'moveTo'](P[i].x, P[i].y)); g.stroke();
      }
      g.fillStyle = '#35d96a';
      P.forEach((p, i) => { g.beginPath(); g.arc(p.x, p.y, TIPS.includes(i) || i === 4 ? 5 : 3.5, 0, 7); g.fill(); });
      const p = videoToEye(h);
      g.strokeStyle = h.pinch ? '#ffb347' : '#fff'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(p.x, p.y, h.pinch ? 6 : 10, 0, 7); g.stroke();
    }
  }
}
const taps = createTapDetector();
const smooth = new Map(), lastTap = new Map();
let fingerHits = [];
let kbPlaced = false, handsSeen = 0;
// Put the keyboard just under the hands, once, then leave it still so it can be typed on.
function placeKeyboard(hands, now) {
  if (now - handsSeen > 2000) kbPlaced = false;
  if (hands.length) handsSeen = now;
  if (kbPlaced || !kb.open || !hands.length || hands.some(h => h.pinch)) return;
  const pts = hands.map(videoToEye);
  const x = pts.reduce((s, p) => s + p.x, 0) / pts.length, y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const a = anglesFrom(rayAt(x, Math.min(eyeH * .78, y + eyeH * .1)));
  Object.assign(kb, { yaw: a.yaw, pitch: Math.max(-.7, Math.min(.15, a.pitch)), dist: kb.rest });
  focusWindow(kb);
  kbPlaced = true;
}
const keyUnder = p => { const h = pick(rayAt(p.x, p.y)); return h?.win === kb && h.el?.dataset.act === 'key' ? h : null; };
export function applyHands(hands, now = performance.now()) {
  lastHands = hands;
  const seen = new Set();
  const aspect = (videos[0].videoWidth || 4) / (videos[0].videoHeight || 3);

  placeKeyboard(hands, now);
  if (game === 'bubbles') for (const h of hands) for (const i of TIPS) {
    if (!h.pts[i]) continue;
    const at = videoToEye(h.pts[i]), hit = pick(rayAt(at.x, at.y));
    if (hit?.win.toy) popBubble(+hit.win.id.slice(6));
  }

  // Finger typing on the on-screen keyboard.
  fingerHits = [];
  if (kb.open) {
    for (const t of taps(hands, now, aspect)) {
      const hit = keyUnder(videoToEye(t));
      if (hit) { lastTap.set(t.hand, now); act('key', hit.el.dataset.arg, kb); }
    }
    for (const h of hands) for (const i of TIPS) if (h.pts[i]) { const k = keyUnder(videoToEye(h.pts[i])); if (k) fingerHits.push(k); }
  }

  if (pw.open) {
    usePowers(hands.map(h => {
      const p = videoToEye(h), base = h.pts[9] ? videoToEye(h.pts[9]) : p, wrist = h.pts[0] ? videoToEye(h.pts[0]) : p;
      h.pose = h.pose || poseOf(h.pts, aspect);
      return { key: h.key, x: p.x, y: p.y, pose: h.pose, reach: Math.hypot(base.x - wrist.x, base.y - wrist.y) * 1.4 || undefined,
        size: h.pts[9] ? Math.hypot((h.pts[9].x - h.pts[0].x) * aspect, h.pts[9].y - h.pts[0].y) : h.size };
    }), now);
  }
  for (const h of hands) {
    const id = 'hand-' + h.key;
    seen.add(id);
    const raw = videoToEye(h), old = smooth.get(id);
    // Small shakes are smoothed away, fast movements follow at once.
    const k = old ? Math.min(1, 0.7 + Math.hypot(raw.x - old.x, raw.y - old.y) / 30) : 1;   // the tracker already smooths
    const p = old ? { x: old.x + (raw.x - old.x) * k, y: old.y + (raw.y - old.y) * k } : raw;
    smooth.set(id, p);
    let size = h.size || 0;
    if (h.pts[17]) {
      const d = (a, b) => Math.hypot((h.pts[a].x - h.pts[b].x) * aspect, h.pts[a].y - h.pts[b].y);
      size = Math.max(d(0, 9), d(5, 17) * 1.3);
    }
    // Draw window open: a pinch on empty space draws a line in the air.
    if (paint.open) {
      const ray = rayAt(p.x, p.y), ref = inkHands.get(id);
      if (h.pinch && (ref || (!wasPinched.has(id) && !pick(ray)))) {
        const dist = ref ? Math.max(350, Math.min(1600, 650 * Math.max(.6, Math.min(1.8, ref / (size || ref))))) : 650;
        if (!ref) { inkHands.set(id, size || 1); ink.begin(inkColor, inkSize); }
        ink.add(ray, dist);
        continue;
      }
      if (ref) { ink.end(); inkHands.delete(id); }
    }
    // While casting, a fist or an orb pose must not grab windows.
    const casting = pw.open && h.pose && h.pose !== 'none' && h.pose !== 'open' && !pick(rayAt(p.x, p.y))?.el;
    if (casting) { wasPinched.delete(id); release(id); continue; }
    if (h.pinch && !wasPinched.has(id)) {
      wasPinched.add(id);
      // A finger that just typed must not also count as a click.
      if (!(now - (lastTap.get(h.key) ?? -1e9) < 350 && keyUnder(p))) press(id, p.x, p.y, size);
    }
    else if (h.pinch) move(id, p.x, p.y, size);
    else { wasPinched.delete(id); release(id); }
  }
  for (const id of [...wasPinched]) if (!seen.has(id)) { wasPinched.delete(id); release(id); }
  for (const id of smooth.keys()) if (!seen.has(id)) smooth.delete(id);
  drawHands(hands);
}

/* ---------- look at something for a moment to click it ---------- */
const dwell = createDwell();
const reticles = [...document.querySelectorAll('.reticle')];
function lookToClick(now) {
  const p = aim(), ray = rayAt(p.x, p.y), hit = pick(ray);
  let id = null, hold = 1500, depth = null;
  if (hit) depth = hit.win.dist;
  const dotOn = dotVisible(now);
  if (stereo && settings.dwell && dotOn && !drags.size && !carry && !hidden) {
    if (hit?.el) id = hit.win.id + ':' + [...hit.win.els[0].querySelectorAll('[data-act]')].indexOf(hit.el);
    else {
      // Never on the page itself: a stray tap would pause or skip the video. Pinch there.
    }
  }
  const { progress, fire } = dwell(id, anglesFrom(ray), now, hold);
  reticles.forEach((r, i) => {
    // Draw the dot at the same depth as what it is on, so it is not seen double.
    const shift = stereo && depth ? (i ? -1 : 1) * focal * settings.sep / 2 / depth : 0;
    r.style.transform = `translate(${p.x + shift}px,${p.y}px)`;
    r.style.setProperty('--p', progress.toFixed(2));
    r.style.opacity = dotOn ? '' : '0';
  });
  if (fire) select();
}

/* ---------- head, layout, loop ---------- */
addEventListener('deviceorientation', e => {
  if (e.alpha == null) return;
  const first = !sensorQ;
  sensorQ = deviceQuaternion(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? window.orientation ?? 0);
  if (first) recenter();
});
function recenter() {
  look = { yaw: 0, pitch: 0 }; cursor = { x: 0, y: 0 };
  if (!sensorQ) return;
  const f = qRotate(sensorQ, [0, 0, -1]);
  recenterQ = qAxis(0, 1, 0, -Math.atan2(-f[0], -f[2]));
}
function applySettings() {
  layout();
  document.documentElement.style.setProperty('--solid', settings.opacity);
}
function layout() {
  stage.classList.toggle('mono', !stereo);
  eyeW = eyesEl[0].clientWidth;
  eyeH = eyesEl[0].clientHeight;
  boxes = eyesEl.slice(0, stereo ? 2 : 1).map(el => ({ x: el.offsetLeft, y: el.offsetTop }));
  focal = eyeH / 2 / Math.tan(settings.fov * DEG / 2);
  const sharp = window.devicePixelRatio || 1;
  for (const c of overlays) { c.width = Math.round(eyeW * sharp); c.height = Math.round(eyeH * sharp); }
  const f = picture();
  for (const v of videos) Object.assign(v.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px' });
}
addEventListener('resize', layout);
for (const v of videos) for (const n of ['loadedmetadata', 'resize']) v.addEventListener(n, layout);

let toastTimer;
function toast(msg, ms = 3500) {
  document.querySelectorAll('.toast').forEach(t => { t.textContent = msg; t.classList.add('show'); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => document.querySelectorAll('.toast').forEach(t => t.classList.remove('show')), ms);
}

function eyeView(eyeOffset) {
  // View matrix = inverse of the head orientation, then shift for this eye.
  const c = [-q[0], -q[1], -q[2], q[3]];
  const x = qRotate(c, [1, 0, 0]), y = qRotate(c, [0, 1, 0]), z = qRotate(c, [0, 0, 1]);
  const m = [x[0], -x[1], x[2], 0, y[0], -y[1], y[2], 0, z[0], -z[1], z[2], 0, -eyeOffset, 0, 0, 1];
  return `translate(${eyeW / 2}px,${eyeH / 2}px) translate(-50%,-50%) translateZ(${focal}px) matrix3d(${m.map(v => v.toFixed(6)).join(',')})`;
}

let tick = 0, holoShown = false, placed = '';
const eyeOffset = i => stereo ? (i ? 1 : -1) * settings.sep / 2 : 0;
const placedBy = ['', ''];
function placeBrowser() {
  const W = stage.clientWidth, H = stage.clientHeight;
  const at0 = lastHands.length && lastHands[0].pinch ? videoToEye(lastHands[0]) : aim();
  const overAny = onPage(pick(rayAt(at0.x, at0.y)));
  for (const win of browsers) {
    let msg = { visible: false, eyes: [] };
    if (win.open && !hidden) {
      const area = pageArea(win);
      const eyes = boxes.map((o, i) => {
        const frac = b => [(b.x + o.x) / W, (b.y + o.y) / H, b.w / W, b.h / H].map(v => +v.toFixed(4));
        const at = flatSpot(win, eyeOffset(i));
        const box = at && { x: at.x + (area.x - win.w / 2) * at.k, y: at.y + (area.y - win.h / 2) * at.k, w: area.w * at.k, h: area.h * at.k };
        // Windows nearer than the browser must stay on top of the page.
        const cover = windows.filter(w => w.open && w !== win && rank(w) > rank(win))
          .map(w => windowBox(w, 0, 0, w.w, w.h, q, eyeOffset(i), focal, eyeW, eyeH)).filter(Boolean).map(frac);
        return box && { box: frac(box), lens: frac({ x: 0, y: 0, w: eyeW, h: eyeH }), cover };
      });
      if (eyes.every(Boolean)) {
        const over = overAny && overAny.win === win ? overAny : null;
        msg = { visible: true, tall: !!win.tall, eyes, alpha: +Math.min(1, .4 + settings.opacity * .8).toFixed(2), dot: over && stereo ? [+over.u.toFixed(3), +over.v.toFixed(3)] : null };
      }
    }
    const next = JSON.stringify(msg);
    // Keep sending while two eyes are shown, so the right eye's copy stays live.
    if (next !== placedBy[win.slot] || (msg.visible && msg.eyes.length === 2)) native.place(win.slot, next);
    placedBy[win.slot] = next;
  }
}
function frame(now) {
  const base = sensorQ ? qMul(recenterQ, sensorQ) : [0, 0, 0, 1];
  q = qMul(qAxis(0, 1, 0, look.yaw), qMul(base, qAxis(1, 0, 0, look.pitch)));
  pollPad();
  if (detect) {
    if (vbar.open && now > vbarUntil) vbar.open = false;
    // While a page is showing, look for hands every other frame so videos keep playing smoothly.
    if (browsers.some(b => b.open) && (frameNo++ & 1)) { /* skip */ } else try { const hands = detect(now); if (hands) applyHands(hands, now); }
    catch { detect = null; toast('Hand tracking stopped. Controller still works.'); }
  }
  const p = aim();
  if (carry) Object.assign(carry, anglesFrom(rayAt(eyeW / 2, eyeH / 2)));
  if (tick++ % 3 === 0) {
    const at = lastHands.length ? videoToEye(lastHands[0]) : null;
    setHover(fingerHits.length ? fingerHits : [pick(rayAt(p.x, p.y)), at && pick(rayAt(at.x, at.y))]);
  }
  cameras.forEach(el => el.style.perspective = focal + 'px');
  transformWindows([0, 1].map(i => eyeView(eyeOffset(i))), qRotate(q, [0, 0, -1]));
  if (native) placeBrowser();
  lookToClick(now);
  drawEffects(now);
  drawInk();
  if (holo.spin && !drags.size) holo.ry += 0.008;
  if (modelView && (holo.open || holoShown)) {   // one last draw after closing clears it
    holoShown = holo.open;
    modelView.render({ state: holo, boxes, width: stage.clientWidth, height: stage.clientHeight, eyeW, eyeH, focal, q, sep: settings.sep, dirFrom });
  }
  if (world && worldAt >= 0) world.render([[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => qRotate(q, v)), eyeW, eyeH, focal, stereo ? 2 : 1);
  requestAnimationFrame(frame);
}

/* ---------- start and mode switch ---------- */
function setMode(vr) {
  stereo = vr;
  $('#mode-vr').classList.toggle('on', vr);
  $('#mode-flat').classList.toggle('on', !vr);
  drags.clear(); carry = null; cursor = { x: 0, y: 0 };
  layout();
  // The second eye needs its own copy of a video or web page.
  if (yt.open && ytVideo) play(ytVideo, ytTime[0]);
  if (web.open && webAddress) loadWeb(webAddress);
}
async function immersive() {   // browsers only allow these after a tap
  try { await DeviceOrientationEvent.requestPermission?.(); } catch { /* iPhone only */ }
  try { await document.documentElement.requestFullscreen?.(); await screen.orientation?.lock?.('landscape'); } catch { /* not allowed on every phone */ }
  try { await navigator.wakeLock?.request('screen'); } catch { /* optional */ }
}
$('#mode-vr').onclick = () => { setMode(true); immersive(); };
$('#mode-flat').onclick = () => { setMode(false); immersive(); };
$('#exit').onclick = () => setMode(false);
$('#gear').onclick = () => act('open', 'set');

async function start() {
  applySettings();
  openWindow(home);
  openWindow(dock);
  drawFields();
  requestAnimationFrame(frame);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    for (const v of videos) { v.srcObject = stream; v.play().catch(() => {}); }
    // Keep the room in focus, on phones that allow asking for it.
    const track = stream.getVideoTracks()[0];
    track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  } catch { return toast('Camera is blocked. Allow camera access, and open the page with https.', 8000); }
  toast('Loading hand tracking…', 15000);
  try { detect = await createHandTracker(videos[0]); toast('Hands ready. Pinch thumb and finger to click or grab.'); }
  catch { toast('Hand tracking could not load. Check your internet. Controller still works.', 8000); }
}
start();
// A maximise button on every window, like the reference.
for (const w of windows) {
  if (['home', 'dock', 'cinebar', 'vbar', 'kb'].includes(w.id) || w.id.startsWith('bubble')) continue;
  for (const el of w.els) { const bar = el.querySelector('.bar'), s = bar?.querySelector('[data-act="smaller"]'); if (s) bar.insertBefore(btn('⤢', 'maximize'), s); }
}
export { act, fields };
