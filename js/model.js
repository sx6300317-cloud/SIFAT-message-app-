// The floating 3D hologram (three.js, loaded only when you open it).
const CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0';

export async function createModelView(canvas) {
  const THREE = await import(`${CDN}/+esm`);
  const { GLTFLoader } = await import(`${CDN}/examples/jsm/loaders/GLTFLoader.js/+esm`);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x335577, 2.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(1, 2, 3);
  scene.add(sun);
  const holder = new THREE.Group();
  scene.add(holder);
  const camera = new THREE.PerspectiveCamera(70, 1, 1, 20000);

  let mixer = null, last = 0;
  function show(object, clips = []) {
    holder.clear();
    mixer = null;
    const box = new THREE.Box3().setFromObject(object);
    const size = box.getSize(new THREE.Vector3()).length() || 1;
    object.position.sub(box.getCenter(new THREE.Vector3()));
    const fit = new THREE.Group();
    fit.add(object);
    fit.scale.setScalar(320 / size);
    holder.add(fit);
    if (clips.length) { mixer = new THREE.AnimationMixer(object); clips.forEach(c => mixer.clipAction(c).play()); }
  }
  // Built-in demo object: a wireframe energy core.
  const demo = new THREE.Group();
  const line = c => new THREE.MeshBasicMaterial({ color: c, wireframe: true });
  demo.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), line(0x55e6ff)));
  demo.add(new THREE.Mesh(new THREE.OctahedronGeometry(.45), new THREE.MeshStandardMaterial({ color: 0xffb347 })));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, .03, 8, 64), line(0x55e6ff));
  ring.rotation.x = 1.2;
  demo.add(ring);
  show(demo);

  return {
    load(url) { return new GLTFLoader().loadAsync(url).then(g => show(g.scene, g.animations)); },
    render({ state, boxes, width, height, eyeW, eyeH, focal, q, sep, dirFrom }) {
      const now = performance.now();
      mixer?.update(Math.min(.1, (now - last) / 1000));
      last = now;
      renderer.setSize(width, height, false);
      renderer.setScissorTest(false);
      renderer.clear();
      renderer.setScissorTest(true);
      holder.visible = state.open;
      holder.position.fromArray(dirFrom(state.yaw, state.pitch).map(v => v * state.dist));
      holder.scale.setScalar(state.scale);
      holder.rotation.set(state.rx, state.ry, 0);
      camera.fov = 2 * Math.atan(eyeH / 2 / focal) * 180 / Math.PI;
      camera.aspect = eyeW / eyeH;
      camera.updateProjectionMatrix();
      camera.quaternion.fromArray(q);
      for (let i = 0; i < boxes.length; i++) {
        const off = boxes.length === 2 ? (i ? sep / 2 : -sep / 2) : 0;
        camera.position.set(off, 0, 0).applyQuaternion(camera.quaternion);
        const bottom = height - boxes[i].y - eyeH;     // WebGL counts from the bottom
        renderer.setViewport(boxes[i].x, bottom, eyeW, eyeH);
        renderer.setScissor(boxes[i].x, bottom, eyeW, eyeH);
        renderer.render(scene, camera);
      }
    },
  };
}
