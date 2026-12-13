import { DEG, qMul, qAxis, qRotate, deviceQuaternion, dirFrom, anglesFrom, screenRay, youtubeId, webUrl } from './math.js';
import { windows, initWindows, createWindow, btn, openWindow, focusWindow, pick, setHover, transformWindows } from './windows.js';
import { createHandTracker } from './hands.js';
import { createModelView } from './model.js';
import { createTapDetector, TIPS } from './typing.js';
import { WORLDS, loadPhoto, createWorld } from './world.js';

const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('xr.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('xr.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const settings = { fov: 68, sep: 40, opacity: 0.92, key: '', ...store.get('settings', {}) };

const stage = $('#stage');
const eyesEl = [...document.querySelectorAll('.eye')];
const videos = [...document.querySelectorAll('video')];
const cameras = [...document.querySelectorAll('.camera')];
initWindows(cameras);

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
const home = createWindow({ id: 'home', title: 'Home', w: 960, h: 138, pitch: -25*DEG, scale: .8, closable: false });
const yt = createWindow({ id: 'yt', title: 'YouTube', w: 800, h: 590, pitch: 10*DEG, scale: .85 });
const wiki = createWindow({ id: 'wiki', title: 'Search', w: 760, h: 600, pitch: 10*DEG, scale: .85 });
const web = createWindow({ id: 'web', title: 'Web', w: 820, h: 620, pitch: 10*DEG, scale: .85 });
const kb = createWindow({ id: 'kb', title: 'Keyboard', w: 820, h: 376, pitch: -11*DEG, scale: .9 });
const set = createWindow({ id: 'set', title: 'Settings', w: 640, h: 430, pitch: 4*DEG });
const model3d = createWindow({ id: 'm3d', title: '3D model', w: 800, h: 130, pitch: -11*DEG, scale: .8 });
const holo = { open: false, yaw: 0, pitch: 0, dist: 800, scale: 1, rx: 0.2, ry: 0, spin: true };

const row = (...items) => { const d = document.createElement('div'); d.className = 'row'; d.append(...items); return d; };
const box = cls => { const d = document.createElement('div'); d.className = cls; return d; };
const text = (s, cls = 'note') => { const d = box(cls); d.textContent = s; return d; };

for (const b of home.bodies) b.append(row(
  btn('▶ YouTube', 'open', 'yt'), btn('🔍 Search', 'open', 'wiki'), btn('🌐 Web', 'open', 'web'),
  btn('◈ 3D', 'open', 'm3d'), btn('⌨', 'open', 'kb'), btn('👁 Peek', 'peek'), btn('⟳ Center', 'recenter'), btn('⚙', 'open', 'set')));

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
    const d = await (await fetch(`${WIKI}&prop=extracts|pageimages&explaintext=1&pithumbsize=600&titles=${encodeURIComponent(title)}`)).json();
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
const sliders = [['fov', 'View width', 5, 50, 100], ['sep', 'Eye depth', 5, 0, 90], ['opacity', 'Window solidness', .08, .35, 1]];
for (const b of set.bodies) {
  for (const [k, label] of sliders) b.append(row(text(label, 'label'), btn('−', 'adjust', k + ':-1'), btn('+', 'adjust', k + ':1')));
  b.append(row(fieldEl('key'), btn('Paste', 'paste', 'key'), btn('Save', 'go', 'key')),
    text('Controller test: press any button and its name shows at the bottom of the view.'));
}

/* 3D */
for (const b of model3d.bodies) b.append(row(btn('Load .glb file', 'm3d-file'), btn('Spin', 'm3d-spin'), btn('Bring here', 'm3d-here'), btn('Reset', 'm3d-reset'), btn('🌍 World', 'world')));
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

/* ---------- actions ---------- */
function save() { store.set('settings', settings); applySettings(); }
const byId = id => windows.find(w => w.id === id);
function closeWindow(win) {
  win.open = false;
  // Stop sound and loading when a window is closed.
  if (win === yt) { ytVideo = ''; yt.bodies.forEach(b => b.querySelector('.video-box').replaceChildren()); ytFrames.length = 0; }
  if (win === web) webAddress = '';
  if (win === web) web.bodies.forEach(b => b.querySelector('.web-view').replaceChildren());
  if (win === model3d) { holo.open = false; $('#pick').hidden = true; }
}
function act(name, arg, win) {
  if (win) focusWindow(win);
  switch (name) {
    case 'open': {
      const target = byId(arg);
      if (target.open && arg === 'kb') return closeWindow(target);
      openWindow(target, q);
      const field = { yt: 'yt', wiki: 'wiki', web: 'web' }[arg];
      if (field) { focused = field; openWindow(kb, q); drawFields(); }
      if (arg === 'm3d') { holo.open = true; holo.yaw = target.yaw; holo.pitch = 0; needModel(); $('#pick').hidden = false; }
      return;
    }
    case 'close': return closeWindow(win);
    case 'bigger': win.scale = Math.min(3, win.scale * 1.15); return;
    case 'smaller': win.scale = Math.max(.3, win.scale / 1.15); return;
    case 'field': focused = arg; openWindow(kb, q); return drawFields();
    case 'paste': focused = arg; return paste();
    case 'go': closeWindow(kb); return fields[arg].go(fields[arg].value);
    case 'key': {
      if (arg === '⇧') { shift = !shift; document.querySelectorAll('.key').forEach(k => { if (k.dataset.arg.length === 1) k.textContent = shift ? k.dataset.arg.toUpperCase() : k.dataset.arg; }); return; }
      if (arg === 'Enter') { type('Enter'); return closeWindow(kb); }
      return type(arg === 'space' ? ' ' : arg === '⌫' ? 'Backspace' : shift ? arg.toUpperCase() : arg);
    }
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
function startStretch(target) {
  const pair = [...drags.values()].filter(d => d.target === target);
  if (pair.length === 2) pair.forEach(d => Object.assign(d, { span: Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) || 1, base: target.scale }));
}
// `size` is how big the hand looks to the camera: smaller means farther away.
function press(id, x, y, size = 0) {
  const ray = rayAt(x, y), hit = pick(ray), a = anglesFrom(ray);
  if (carry) { carry = null; return; }
  const grab = target => drags.set(id, { target, x, y, size, size0: size, dist0: target.dist, dyaw: target.yaw - a.yaw, dpitch: target.pitch - a.pitch });
  const held = [...drags.values()][0];
  if (held) { grab(held.target); return startStretch(held.target); }   // second hand: stretch
  if (hit) {
    focusWindow(hit.win);
    if (hit.el) return act(hit.el.dataset.act, hit.el.dataset.arg, hit.win);
    grab(hit.win);
  } else if (hitHolo(ray)) grab(holo);
}
function move(id, x, y, size = 0) {
  const d = drags.get(id);
  if (!d) return;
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
  if (d.size && d.size0) d.target.dist = Math.max(350, Math.min(3000, d.dist0 * (d.size0 / d.size) ** 1.5));
}
function release(id) {
  const gone = drags.get(id);
  if (!gone) return;
  drags.delete(id);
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
  if (hit?.onBar) { focusWindow(hit.win); carry = hit.win; toast('Turn your head to move it. Press again to drop.'); }
  else if (hit) focusWindow(hit.win);
  else if (hitHolo(ray)) carry = holo;
}
function back() {
  if (carry) { carry = null; return; }
  const top = windows.filter(w => w.open && w !== home).sort((a, b) => b.z - a.z)[0];
  if (top) closeWindow(top);
}

/* Keyboard keys (real Bluetooth keyboard, or a controller that sends keys) */
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey) return;
  const nav = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
  if (nav) { cursor.x += nav[0]; cursor.y += nav[1]; clampCursor(); }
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
function videoToEye(p) {   // video pixels -> eye pixels, matching object-fit: cover
  const v = videos[0], vw = v.videoWidth || 4, vh = v.videoHeight || 3;
  const s = Math.max(eyeW / vw, eyeH / vh);
  return { x: p.x * vw * s + (eyeW - vw * s) / 2, y: p.y * vh * s + (eyeH - vh * s) / 2 };
}
const taps = createTapDetector();
const smooth = new Map(), lastTap = new Map();
let fingerHits = [];
const keyUnder = p => { const h = pick(rayAt(p.x, p.y)); return h?.win === kb && h.el?.dataset.act === 'key' ? h : null; };
export function applyHands(hands, now = performance.now()) {
  lastHands = hands;
  const seen = new Set();
  const aspect = (videos[0].videoWidth || 4) / (videos[0].videoHeight || 3);

  // Finger typing on the on-screen keyboard.
  fingerHits = [];
  if (kb.open) {
    for (const t of taps(hands, now, aspect)) {
      const hit = keyUnder(videoToEye(t));
      if (hit) { lastTap.set(t.hand, now); act('key', hit.el.dataset.arg, kb); }
    }
    for (const h of hands) for (const i of TIPS) if (h.pts[i]) { const k = keyUnder(videoToEye(h.pts[i])); if (k) fingerHits.push(k); }
  }

  for (const h of hands) {
    const id = 'hand-' + h.key;
    seen.add(id);
    const raw = videoToEye(h), old = smooth.get(id);
    // Small shakes are smoothed away, fast movements follow at once.
    const k = old ? Math.min(1, 0.35 + Math.hypot(raw.x - old.x, raw.y - old.y) / 40) : 1;
    const p = old ? { x: old.x + (raw.x - old.x) * k, y: old.y + (raw.y - old.y) * k } : raw;
    smooth.set(id, p);
    let size = h.size || 0;
    if (h.pts[17]) {
      const d = (a, b) => Math.hypot((h.pts[a].x - h.pts[b].x) * aspect, h.pts[a].y - h.pts[b].y);
      size = Math.max(d(0, 9), d(5, 17) * 1.3);
    }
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
  for (const c of overlays) {
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    for (const h of hands) {
      g.fillStyle = 'rgba(120,230,255,.8)';
      h.pts.forEach((pt, i) => { const p = videoToEye(pt); g.beginPath(); g.arc(p.x, p.y, kb.open && TIPS.includes(i) ? 6 : 2.5, 0, 7); g.fill(); });
      const p = videoToEye(h);
      g.strokeStyle = h.pinch ? '#ffb347' : '#fff'; g.lineWidth = 3;
      g.beginPath(); g.arc(p.x, p.y, h.pinch ? 7 : 12, 0, 7); g.stroke();
    }
  }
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
  for (const c of overlays) { c.width = eyeW; c.height = eyeH; }
}
addEventListener('resize', layout);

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

let tick = 0, holoShown = false;
function frame(now) {
  const base = sensorQ ? qMul(recenterQ, sensorQ) : [0, 0, 0, 1];
  q = qMul(qAxis(0, 1, 0, look.yaw), qMul(base, qAxis(1, 0, 0, look.pitch)));
  pollPad();
  if (detect) {
    try { const hands = detect(now); if (hands) applyHands(hands, now); }
    catch { detect = null; toast('Hand tracking stopped. Controller still works.'); }
  }
  const p = aim();
  if (carry) Object.assign(carry, anglesFrom(rayAt(eyeW / 2, eyeH / 2)));
  if (tick++ % 3 === 0) {
    const at = lastHands.length ? videoToEye(lastHands[0]) : p;
    setHover(fingerHits.length ? fingerHits : [pick(rayAt(at.x, at.y))]);
  }
  cameras.forEach(el => el.style.perspective = focal + 'px');
  transformWindows([0, 1].map(i => eyeView(stereo ? (i ? 1 : -1) * settings.sep / 2 : 0)), qRotate(q, [0, 0, -1]));
  document.querySelectorAll('.reticle').forEach(r => r.style.transform = `translate(${p.x}px,${p.y}px)`);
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
  drawFields();
  requestAnimationFrame(frame);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30 } } });
    for (const v of videos) { v.srcObject = stream; v.play().catch(() => {}); }
  } catch { return toast('Camera is blocked. Allow camera access, and open the page with https.', 8000); }
  toast('Loading hand tracking…', 15000);
  try { detect = await createHandTracker(videos[0]); toast('Hands ready. Pinch thumb and finger to click or grab.'); }
  catch { toast('Hand tracking could not load. Check your internet. Controller still works.', 8000); }
}
start();
