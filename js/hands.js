// Hand tracking with Google MediaPipe, loaded from the internet the first time you press Start.
const VER = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

import { createHandSmoother } from './filter.js';

export async function createHandTracker(video) {
  const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ `${CDN}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const make = delegate => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2,
    // Keep following a hand in weaker light instead of dropping it.
    minHandDetectionConfidence: .4, minHandPresenceConfidence: .4, minTrackingConfidence: .4,
  });
  let model;
  try { model = await make('GPU'); } catch { model = await make('CPU'); }

  let lastTime = -1, lastRun = 0, cost = 0, before = [], nextId = 0;
  const small = document.createElement('canvas'), draw = small.getContext('2d');
  const pinched = {}, smooth = createHandSmoother();
  return function detect(now) {
    // As often as the phone can manage, without starving the rest of the screen.
    if (now - lastRun < Math.max(30, cost * 1.6) || video.currentTime === lastTime || video.readyState < 2) return null;
    lastRun = now; lastTime = video.currentTime;
    const t0 = performance.now();
    small.width = 512;
    small.height = Math.round(512 * (video.videoHeight || 3) / (video.videoWidth || 4));
    draw.drawImage(video, 0, 0, small.width, small.height);
    const res = model.detectForVideo(small, now);
    cost = performance.now() - t0;
    before = matchHands(before, res.landmarks, () => 'h' + nextId++);
    return before.map(({ key, pts }) => {
      const steady = smooth(key, pts, now);
      return { key, pts: steady, ...pinchState(steady, pinched, key) };
    });
  };
}

// Keep each hand's name from one picture to the next by following its wrist.
export function matchHands(before, found, makeKey) {
  const free = [...before];
  return found.map(pts => {
    let best = -1, near = 0.35;
    free.forEach((h, i) => {
      const d = Math.hypot(h.pts[0].x - pts[0].x, h.pts[0].y - pts[0].y);
      if (d < near) { near = d; best = i; }
    });
    const key = best < 0 ? makeKey() : free.splice(best, 1)[0].key;
    return { key, pts };
  });
}

export function pinchState(pts, memory, key) {
  const d = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const ratio = d(4, 8) / (d(0, 9) || 1);         // thumb-to-index gap compared with palm length
  memory[key] = memory[key] ? ratio < 0.5 : ratio < 0.3;
  return { pinch: memory[key], x: (pts[4].x + pts[8].x) / 2, y: (pts[4].y + pts[8].y) / 2 };
}
