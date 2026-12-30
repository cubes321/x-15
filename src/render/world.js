import * as THREE from 'three';
import { SKY_VERT, SKY_FRAG, GROUND_VERT, GROUND_FRAG } from './shaders.js';
import { MAP_A, MAP_B } from '../geo.js';
import { RUNWAY, toNE, FIELD } from '../missions.js';
import { RE } from '../physics/constants.js';

export const SUN = new THREE.Vector3(Math.cos(0.66) * Math.sin(2.25), Math.sin(0.66), -Math.cos(0.66) * Math.cos(2.25)).normalize();   // mid-morning, south-east

function noiseTexture() {
  // tileable multi-octave value noise, mipmapped so every scale fades out cleanly
  const N = 512, d = new Uint8Array(N * N * 4), f = new Float32Array(N * N);
  let s = 99; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let cells = 8, a = 1; cells <= 256; cells *= 2, a *= .56) {
    const g = Float32Array.from({ length: cells * cells }, rnd), k = cells / N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x * k, fy = y * k, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, a0 = u * u * (3 - 2 * u), b0 = v * v * (3 - 2 * v), i1 = (i + 1) % cells, j1 = (j + 1) % cells;
      f[y * N + x] += a * ((g[j * cells + i] * (1 - a0) + g[j * cells + i1] * a0) * (1 - b0) + (g[j1 * cells + i] * (1 - a0) + g[j1 * cells + i1] * a0) * b0);
    }
  }
  let lo = 1e9, hi = -1e9; for (const x of f) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  for (let i = 0; i < f.length; i++) { const v = (f[i] - lo) / (hi - lo) * 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}

export class World {
  constructor(scene, renderer, maps) {
    this.scene = scene;
    const linear = renderer.extensions.has('OES_texture_float_linear');
    const tex = (d, m) => {
      const t = linear ? new THREE.DataTexture(d, m.size, m.size, THREE.RGBAFormat, THREE.FloatType) : new THREE.DataTexture(Uint16Array.from(d, THREE.DataUtils.toHalfFloat), m.size, m.size, THREE.RGBAFormat, THREE.HalfFloatType);
      t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
    };
    const grid = m => new THREE.Vector4(m.n0 - m.size * m.cell / 2, m.e0 - m.size * m.cell / 2, m.size * m.cell, 1 / m.size);
    this.u = {
      uSun: { value: SUN }, uCamH: { value: 1 }, uCamHm: { value: 0 }, uA: { value: tex(maps[0], MAP_A) }, uB: { value: tex(maps[1], MAP_B) }, uNoise: { value: noiseTexture() },
      uGridA: { value: grid(MAP_A) }, uGridB: { value: grid(MAP_B) }, uCam: { value: new THREE.Vector2() },
      uModA: { value: new THREE.Vector2() }, uModB: { value: new THREE.Vector2() }, uModC: { value: new THREE.Vector2() }, uModD: { value: new THREE.Vector2() },
      uRwyCam: { value: new THREE.Vector2() }, uRwyDir: { value: new THREE.Vector2(Math.cos(RUNWAY.heading), Math.sin(RUNWAY.heading)) },
      uShip: { value: new THREE.Vector3() }, uShipF: { value: new THREE.Vector3() }, uShipR: { value: new THREE.Vector3() }, uShadow: { value: 0 },
    };
    const sky = this.sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, depthTest: false, depthWrite: false,
      uniforms: { uSun: this.u.uSun, uCamH: this.u.uCamH, uInvProj: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() } } }));
    sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

    const n = 128, pos = new Float32Array((n + 1) ** 2 * 3), idx = [];
    for (let j = 0, k = 0; j <= n; j++) for (let i = 0; i <= n; i++) { pos[k++] = i - n / 2; pos[k++] = 0; pos[k++] = j - n / 2; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
    this.levels = [];
    for (let l = 0; l < 11; l++) {
      const mat = new THREE.ShaderMaterial({ vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG, uniforms: { ...this.u, uCell: { value: 24 * 2 ** l }, uLevel: { value: l }, uOff: { value: new THREE.Vector2() }, uHole: { value: new THREE.Vector4(0, 0, -1, -1) } } });
      const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = -5 + l * .01; scene.add(m); this.levels.push(m);
    }
    this.base = this.buildBase(); scene.add(this.base);
  }

  // Edwards main base on the west shore: a landmark, not a survey
  buildBase() {
    const g = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: 0xc9c4b8, roughness: .9 }), roof = new THREE.MeshStandardMaterial({ color: 0x8d9093, roughness: .7, metalness: .2 }), ramp = new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 1 });
    const box = (x, z, w, h, d, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, h / 2, z); g.add(b); };
    box(-60, 0, 520, .6, 1500, ramp);
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 7; i++) { box(-240, -620 + i * 205, 90, 22, 130, white); box(-240, -620 + i * 205, 60, 27, 124, roof); }
    for (let i = 0; i < 90; i++) box(-420 - r() * 1500, -900 + r() * 1800, 18 + r() * 40, 5 + r() * 9, 18 + r() * 60, r() > .5 ? white : roof);
    box(-150, 760, 9, 28, 9, white); box(-150, 760, 13, 5, 13, roof);
    [this.baseN, this.baseE] = toNE(34.925, -117.905); return g;
  }

  // Place anything given in map coordinates relative to the camera, following the earth's curvature
  place(o, N, E, h) { const c = this.cam, dx = E - c.E, dz = -(N - c.N), s2 = dx * dx + dz * dz; o.set(dx, h - c.h - s2 / (2 * RE), dz); return o; }

  update(camera, cam, ship) {
    this.cam = cam; const u = this.u;
    u.uCamH.value = Math.max(cam.h, 1) / 1000; u.uCamHm.value = cam.h; u.uCam.value.set(cam.N / 1000, cam.E / 1000);
    const mod = (a, L) => ((a % L) + L) % L;
    for (const [k, L] of [['uModA', 480000], ['uModB', 61000], ['uModC', 5200], ['uModD', 97]]) u[k].value.set(mod(cam.E, L), mod(-cam.N, L));
    const c = Math.cos(RUNWAY.heading), s = Math.sin(RUNWAY.heading);
    u.uRwyCam.value.set(cam.N * c + cam.E * s, -cam.N * s + cam.E * c);
    camera.updateMatrixWorld();
    this.sky.material.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse); this.sky.material.uniforms.uCamRot.value.setFromMatrix4(camera.matrixWorld);
    // nested grids, each snapped to twice its own cell so vertices never slide over the terrain
    const agl = Math.max(0, cam.h - 600), first = agl > 40000 ? 3 : agl > 12000 ? 2 : agl > 4000 ? 1 : 0;
    let hole = null;
    this.levels.forEach((m, l) => {
      m.visible = l >= first; if (!m.visible) return;
      const cell = 24 * 2 ** l, sn = cell * 2, ox = Math.round(cam.E / sn) * sn - cam.E, oz = Math.round(-cam.N / sn) * sn + cam.N;
      m.material.uniforms.uOff.value.set(ox, oz);
      const H = m.material.uniforms.uHole.value; hole ? H.set(hole[0], hole[1], hole[2], hole[2]) : H.set(0, 0, -1, -1);
      hole = [ox, oz, cell * 64 - cell * .5];
    });
    this.base.visible = Math.hypot(cam.N - this.baseN, cam.E - this.baseE) < 90000;
    if (this.base.visible) this.place(this.base.position, this.baseN, this.baseE, FIELD + 6);
    if (ship) { u.uShip.value.copy(ship.pos); u.uShipF.value.copy(ship.f); u.uShipR.value.copy(ship.r); u.uShadow.value = ship.shadow; }
  }
}
