// Small pieces of view logic that can be tested on their own.

// Where the camera picture goes. The camera sees `camFov` degrees top to bottom; the screen shows
// `focal` pixels per unit of view, so the picture is drawn exactly that size: not zoomed in.
export function cameraFrame(vw, vh, eyeW, eyeH, focal, camFov) {
  const h = 2 * focal * Math.tan(camFov * Math.PI / 360), w = h * vw / vh;
  return { x: (eyeW - w) / 2, y: (eyeH - h) / 2, w, h };
}

// "Look at it to click it": keep the centre dot on one thing and it clicks by itself.
export function createDwell() {
  let target = null, since = 0, firedAt = null;
  const apart = (a, b) => Math.hypot(Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw)), a.pitch - b.pitch);
  // `id` names what is under the dot (or null). Returns { progress 0..1, fire }.
  return function step(id, look, now, hold = 1500) {
    // After a click, the head has to move before anything else can be clicked.
    if (firedAt) {
      if (apart(look, firedAt) < .07) return { progress: 0, fire: false };
      firedAt = null;
      target = null;
    }
    if (id !== target) { target = id; since = now; }
    if (id === null) return { progress: 0, fire: false };
    const progress = Math.min(1, (now - since) / hold);
    if (progress < 1) return { progress, fire: false };
    firedAt = { ...look };
    return { progress: 0, fire: true };
  };
}
