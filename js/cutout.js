// Shows your real hand in front of the windows: the hand's shape is cut out of the camera
// picture and drawn again on top.
const CHAINS = [[0,1,2,3,4], [0,5,6,7,8], [5,9,10,11,12], [9,13,14,15,16], [13,17,18,19,20], [0,17]];
const PALM = [0, 1, 5, 9, 13, 17];

// The shape as thick lines [x1, y1, x2, y2, radius], in the same units as the points.
export function handShape(p) {
  const palm = Math.hypot(p[9].x - p[0].x, p[9].y - p[0].y) || 40;
  const lines = [];
  for (const chain of CHAINS) {
    for (let k = 0; k < chain.length - 1; k++) {
      const radius = palm * (chain[0] === 0 && k === 0 ? .3 : Math.max(.15, .24 - k * .025));
      lines.push([p[chain[k]].x, p[chain[k]].y, p[chain[k + 1]].x, p[chain[k + 1]].y, radius]);
    }
  }
  // A short stub of wrist, so the hand does not look cut off.
  const wx = p[0].x + (p[0].x - p[9].x) * .4, wy = p[0].y + (p[0].y - p[9].y) * .4;
  lines.push([p[0].x, p[0].y, wx, wy, palm * .36]);
  return lines;
}

// `hands` are point lists in eye pixels. `frame` is where the camera picture sits in the eye.
export function drawRealHands(g, video, frame, hands) {
  if (!hands.length || video.readyState < 2) return;
  g.save();
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = g.strokeStyle = '#000';
  for (const p of hands) {
    for (const [x1, y1, x2, y2, r] of handShape(p)) {
      g.lineWidth = r * 2;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    g.beginPath();
    PALM.forEach((i, n) => g[n ? 'lineTo' : 'moveTo'](p[i].x, p[i].y));
    g.closePath(); g.fill();
  }
  g.globalCompositeOperation = 'source-in';        // keep the camera only where the shape is
  g.drawImage(video, frame.x, frame.y, frame.w, frame.h);
  g.restore();
}

// Where the camera picture goes. `zoom` 1 fills the view; smaller shows more of the room.
export function cameraFrame(vw, vh, eyeW, eyeH, zoom) {
  const fill = Math.max(eyeW / vw, eyeH / vh), whole = Math.min(eyeW / vw, eyeH / vh);
  const s = Math.max(whole, fill * zoom);
  return { x: (eyeW - vw * s) / 2, y: (eyeH - vh * s) / 2, w: vw * s, h: vh * s };
}
