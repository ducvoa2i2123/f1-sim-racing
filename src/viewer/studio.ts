import * as THREE from 'three';

/** A dark photo studio with long strip lights. Used only for reflections on the metal. */
export function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(20, 10, 20),
    new THREE.MeshBasicMaterial({ color: 0x07080b, side: THREE.BackSide }),
  );
  scene.add(room);
  const light = (w: number, h: number, power: number, at: [number, number, number], tint = 0xffffff) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  light(16, 0.7, 16, [3.2, 4.6, 0]);
  light(16, 0.35, 6, [-2.5, 4.8, 0]);
  // A dim card behind the camera, so flat faces are not pure black.
  light(9, 2.2, 0.5, [9.5, 3, 2]);
  light(14, 0.5, 5, [9, 1.4, 0]);
  light(1, 5, 4, [6, 1.5, 7], 0xfff6ec);
  light(1, 5, 3.5, [6, 1.5, -7.5]);
  light(14, 0.6, 1.4, [5, -4, 0]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.015);
  pmrem.dispose();
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
  return target.texture;
}

/** Large, soft, evenly matched lights on both sides, so paint of any colour shows its shape. */
export function showroomEnvironment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(30, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying float h; void main() { h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float h; void main() { gl_FragColor = vec4(vec3(mix(0.1, 0.5, smoothstep(-0.05, 0.9, h)) + 0.35 * exp(-abs(h - 0.08) * 9.0)), 1.0); }',
    }),
  );
  scene.add(sky);
  for (const s of [-1, 1]) {
    for (const [w, h, power, x, y] of [[18, 2.2, 5, 5, 9], [18, 0.7, 6, 11, 3.4]]) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(power), side: THREE.DoubleSide }),
      );
      m.position.set(x * s, y, 0);
      m.lookAt(0, 0, 0);
      scene.add(m);
    }
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.01).texture;
  pmrem.dispose();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    o.material.dispose();
  });
  return texture;
}

/** Floor, shadow and main light for the painted car. The light turns with the viewer, so the near side is always lit. */
export function showroom() {
  const group = new THREE.Group();
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.012;
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -3.4, right: 3.4, top: 3.4, bottom: -3.4, near: 2, far: 16 });
  sun.target.position.set(0, 0.3, 0);

  const fade = (stops: [number, string][]) => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(256, 256, 0, 256, 256, 256);
    for (const [at, colour] of stops) r.addColorStop(at, colour);
    g.fillStyle = r;
    g.fillRect(0, 0, 512, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const flat = (w: number, d: number, y: number, material: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), material);
    m.position.y = y;
    group.add(m);
    return m;
  };
  const floor = flat(13, 15, -0.012, new THREE.MeshBasicMaterial({
    map: fade([[0, 'rgba(116,121,132,1)'], [0.4, 'rgba(74,78,88,.85)'], [0.75, 'rgba(38,41,48,.4)'], [1, 'rgba(23,25,30,0)']]), transparent: true, depthWrite: false,
  }));
  floor.renderOrder = -3;
  const contact = flat(2.5, 6.4, -0.008, new THREE.MeshBasicMaterial({
    map: fade([[0, 'rgba(0,0,0,.92)'], [0.55, 'rgba(0,0,0,.72)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false,
  }));
  contact.renderOrder = -2;
  const cast = flat(12, 14, -0.004, new THREE.ShadowMaterial({ opacity: 0.38, depthWrite: false }));
  cast.receiveShadow = true;
  cast.renderOrder = -1;
  group.add(sun, sun.target);
  group.visible = false;
  return {
    group,
    floor,
    follow(camera: THREE.Camera) {
      const a = Math.atan2(camera.position.x, camera.position.z) - 0.55;
      sun.position.set(Math.sin(a) * 4, 7, Math.cos(a) * 4);
    },
  };
}
