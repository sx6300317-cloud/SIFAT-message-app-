// Replaces the room with a 360 degree photograph that stays still while you look around.
// Photos: Poly Haven (polyhaven.com), public domain (CC0).
export const WORLDS = [
  { id: 'lilienstein', name: 'Mountain meadow' },
  { id: 'lakeside', name: 'Lake shore' },
  { id: 'meadow_2', name: 'Forest clearing' },
];
const REMOTE = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/';

const VERT = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
const FRAG = `precision highp float;
uniform sampler2D photo; uniform mat3 head; uniform vec2 res, span;
void main(){
  vec2 s = (gl_FragCoord.xy / res - .5) * span;
  vec3 d = normalize(head * vec3(s, -1.));
  gl_FragColor = texture2D(photo, vec2(atan(d.x, -d.z) / 6.2831853 + .5, acos(clamp(d.y, -1., 1.)) / 3.1415927));
}`;

function load(src) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ok(img);
    img.onerror = fail;
    img.src = src;
  });
}
// The APK carries small copies; the website downloads the originals.
export const loadPhoto = id => load(`worlds/${id}.jpg`).catch(() => load(`${REMOTE}${id}.jpg`));

export function createWorld(canvases) {
  const views = canvases.map(canvas => {
    const gl = canvas.getContext('webgl', { antialias: false });
    if (!gl) throw new Error('WebGL is not available');
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const u = n => gl.getUniformLocation(prog, n);
    return { canvas, gl, head: u('head'), res: u('res'), span: u('span'), tex: gl.createTexture() };
  });
  let drawn = '';

  return {
    setPhoto(img) {
      for (const { gl, tex } of views) {
        const w = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
        const c = document.createElement('canvas');   // power-of-two size, small enough for phones
        c.width = w; c.height = w / 2;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      drawn = '';
    },
    // `axes` are the head's right, up and back directions. Redraws only when something moved.
    render(axes, eyeW, eyeH, focal, eyes) {
      const m = axes.flat();
      const key = m.map(v => v.toFixed(4)).join() + [eyeW, eyeH, focal, eyes];
      if (key === drawn) return;
      drawn = key;
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      for (const v of views.slice(0, eyes)) {
        const w = Math.round(eyeW * ratio), h = Math.round(eyeH * ratio);
        if (v.canvas.width !== w || v.canvas.height !== h) { v.canvas.width = w; v.canvas.height = h; }
        v.gl.viewport(0, 0, w, h);
        v.gl.uniformMatrix3fv(v.head, false, m);
        v.gl.uniform2f(v.res, w, h);
        v.gl.uniform2f(v.span, eyeW / focal, eyeH / focal);
        v.gl.drawArrays(v.gl.TRIANGLES, 0, 3);
      }
    },
  };
}
