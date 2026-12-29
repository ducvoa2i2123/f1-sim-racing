import * as THREE from 'three';
import type { Person } from './land';
import { dice } from './shapes';
import { picture } from './textures';

const FIGURES = 12;

/** Standing people, drawn once each: a marshal in orange, then visitors, two of them in áo dài. */
const figures = () => picture(FIGURES * 128, 256, (g) => {
  const random = dice(61);
  const shirts = ['#ff6a13', '#d6241c', '#ece9e2', '#2b5a93', '#d6241c', '#f2f0ea', '#e9b41f', '#26262b', '#f4f3ee', '#d6241c', '#5d93b8', '#7d2f4a'];
  const legs = ['#ff6a13', '#23304a', '#2a2b30', '#c8b48c', '#1c1d21', '#f4f3ee', '#33435f', '#54524e', '#f4f3ee', '#23304a', '#2a2b30', '#c9c3b4'];
  for (let k = 0; k < FIGURES; k++) {
    const x = k * 128 + 64;
    const dress = k === 5 || k === 8;
    const skin = ['#d9a77f', '#c99268', '#e2b48f'][k % 3];
    g.fillStyle = legs[k];
    if (dress) {
      g.fillRect(x - 13, 150, 26, 96);
      g.fillStyle = k === 5 ? '#c51f3a' : shirts[k];
      g.beginPath();
      g.moveTo(x - 17, 62);
      g.lineTo(x + 17, 62);
      g.lineTo(x + 15, 128);
      g.lineTo(x + 24, 232);
      g.lineTo(x - 24, 232);
      g.lineTo(x - 15, 128);
      g.fill();
    } else {
      g.fillRect(x - 19, 136, 16, 108);
      g.fillRect(x + 3, 136, 16, 108);
      g.fillStyle = shirts[k];
      g.beginPath();
      g.roundRect(x - 24, 58, 48, 86, 12);
      g.fill();
    }
    g.fillStyle = '#17181b';
    g.fillRect(x - 21, 242, 19, 10);
    g.fillRect(x + 3, 242, 19, 10);
    // Arms: down, on the hips, or one holding a phone up.
    g.strokeStyle = shirts[k];
    if (k === 5) g.strokeStyle = '#c51f3a';
    g.lineCap = 'round';
    g.lineWidth = 13;
    const up = k % 4 === 3;
    for (const m of [-1, 1]) {
      g.beginPath();
      g.moveTo(x + m * 22, 70);
      if (up && m > 0) {
        g.lineTo(x + 34, 86);
        g.lineTo(x + 27, 46);
      } else g.lineTo(x + m * (k % 3 === 1 ? 35 : 29), 132);
      g.stroke();
      g.fillStyle = skin;
      g.beginPath();
      if (up && m > 0) g.arc(x + 27, 42, 7, 0, 7);
      else g.arc(x + m * (k % 3 === 1 ? 35 : 29), 139, 7, 0, 7);
      g.fill();
    }
    g.fillStyle = 'rgba(0,0,0,.16)';
    g.fillRect(x + 6, 66, 16, 72);
    g.fillStyle = skin;
    g.fillRect(x - 6, 46, 12, 16);
    g.beginPath();
    g.ellipse(x, 34, 13, 17, 0, 0, 7);
    g.fill();
    if (dress || k === 11) {
      g.fillStyle = '#e8d6a4';
      g.beginPath();
      g.moveTo(x, 6);
      g.lineTo(x + 31, 32);
      g.lineTo(x - 31, 32);
      g.fill();
    } else {
      g.fillStyle = k === 0 ? '#ff6a13' : random() < 0.4 ? '#d6241c' : '#17120f';
      g.beginPath();
      g.ellipse(x, 27, 14.5, 13, 0, Math.PI, 0);
      g.fill();
    }
    if (k === 0) {
      g.fillStyle = '#e9e9df';
      g.fillRect(x - 24, 98, 48, 9);
      g.fillRect(x - 19, 196, 16, 7);
      g.fillRect(x + 3, 196, 16, 7);
    }
  }
});

/** People on foot. Each is one flat picture that the shader turns towards the camera. */
export function addPeople(parent: THREE.Object3D, people: Person[], cutout: (m: THREE.MeshLambertMaterial, more: (s: THREE.WebGLProgramParametersWithUniforms) => void) => THREE.Material, home: boolean) {
  const random = dice(19);
  const m = cutout(new THREE.MeshLambertMaterial({ map: figures(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide }), (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFigure;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x + aFigure) / ${FIGURES.toFixed(1)}, uv.y);`)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
        vec2 seen = normalize(cameraPosition.xz - instanceMatrix[3].xz);
        vec3 objectNormal = normalize(vec3(seen.x * 0.6, 0.7, seen.y * 0.6));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(seen.y * position.x, position.y, -seen.x * position.x);');
  });
  const squares = new Map<string, Person[]>();
  for (const p of people) {
    const key = `${Math.floor(p.x / 420)},${Math.floor(p.z / 420)}`;
    const list = squares.get(key);
    if (list) list.push(p);
    else squares.set(key, [p]);
  }
  const at = new THREE.Matrix4();
  for (const list of squares.values()) {
    const g = new THREE.PlaneGeometry(0.9, 1.8).translate(0, 0.9, 0);
    const which = new Float32Array(list.length);
    const mesh = new THREE.InstancedMesh(g, m, list.length);
    list.forEach((p, i) => {
      which[i] = p.figure ?? 1 + Math.floor(random() * (FIGURES - 1));
      // Conical hats and áo dài belong in Vietnam.
      if (!home && [5, 8, 11].includes(which[i])) which[i] -= 1;
      const size = p.figure === 0 ? 1 : 0.84 + random() * 0.17;
      mesh.setMatrixAt(i, at.makeScale(size, size, size).setPosition(p.x, p.y ?? 0, p.z));
    });
    g.setAttribute('aFigure', new THREE.InstancedBufferAttribute(which, 1));
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.far = 330;
    parent.add(mesh);
  }
}
