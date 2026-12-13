// Hand tracking with Google MediaPipe, loaded from the internet the first time you press Start.
const VER = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export async function createHandTracker(video) {
  const { FilesetResolver, HandLandmarker } = await import(/* @vite-ignore */ `${CDN}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const make = delegate => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2,
  });
  let model;
  try { model = await make('GPU'); } catch { model = await make('CPU'); }

  let lastTime = -1, lastRun = 0;
  const pinched = {};
  return function detect(now) {
    // About 20 times a second is enough and keeps the phone cooler.
    if (now - lastRun < 50 || video.currentTime === lastTime || video.readyState < 2) return null;
    lastRun = now; lastTime = video.currentTime;
    const res = model.detectForVideo(video, now);
    return res.landmarks.map((pts, i) => {
      const key = res.handednesses?.[i]?.[0]?.categoryName || String(i);
      return { key, pts, ...pinchState(pts, pinched, key) };
    });
  };
}

export function pinchState(pts, memory, key) {
  const d = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  const ratio = d(4, 8) / (d(0, 9) || 1);         // thumb-to-index gap compared with palm length
  memory[key] = memory[key] ? ratio < 0.5 : ratio < 0.3;
  return { pinch: memory[key], x: (pts[4].x + pts[8].x) / 2, y: (pts[4].y + pts[8].y) / 2 };
}
