import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COLORS, WORLD, OBJECTIVES, SPAWN_POINTS } from './config.js';
import { createPickupModel } from './models.js';

const { TOP_Y, CANYON_Y, PIPE_HALF, PIPE_X, BOUND_X, BOUND_Z } = WORLD;

export function pipeYAt(z) {
  const t = Math.min(1, Math.abs(z) / PIPE_HALF);
  return CANYON_Y + (TOP_Y - CANYON_Y) * t * t;
}

class StaticBuilder {
  constructor() {
    this.buckets = new Map();
  }

  _push(key, geometry, matrix) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (g.attributes.uv) g.deleteAttribute('uv');
    g.applyMatrix4(matrix);
    if (!this.buckets.has(key)) this.buckets.set(key, []);
    this.buckets.get(key).push(g);
  }

  box(key, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(sx, sy, sz)
    );
    this._push(key, geo, m);
  }

  cyl(key, rTop, rBot, h, seg, x, y, z, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(1, 1, 1)
    );
    this._push(key, geo, m);
  }

  cone(key, r, h, seg, x, y, z, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.ConeGeometry(r, h, seg);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(1, 1, 1)
    );
    this._push(key, geo, m);
  }

  beam(key, a, b, radius = 0.12, seg = 6) {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(radius, radius, len, seg);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const m = new THREE.Matrix4().compose(va.clone().add(vb).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    this._push(key, geo, m);
  }

  addGeometry(key, geo) {
    this._push(key, geo, new THREE.Matrix4());
  }

  finalize(scene, materials) {
    for (const [key, geos] of this.buckets.entries()) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged || !materials[key]) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, materials[key]);
      mesh.name = `static_${key}`;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = true;
      scene.add(mesh);
    }
  }
}

export function createMaterials() {
  const defs = {
    groundNorth: [COLORS.groundNorth, {}],
    groundSouth: [COLORS.groundSouth, {}],
    canyon: [COLORS.canyon, {}],
    pipe: [COLORS.pipe, {}],
    pipeDark: [COLORS.pipeDark, {}],
    pipeTeal: [COLORS.pipeTeal, { emissive: 0x064b47, emissiveIntensity: 0.32 }],
    pipeCoral: [COLORS.pipeCoral, { emissive: 0x4a130e, emissiveIntensity: 0.3 }],
    pipeYellow: [COLORS.pipeYellow, { emissive: 0x4a3506, emissiveIntensity: 0.25 }],
    wall: [COLORS.wall, {}],
    wallLight: [COLORS.wallLight, {}],
    wallDark: [COLORS.wallDark, {}],
    roof: [COLORS.roof, {}],
    cream: [COLORS.cream, {}],
    concrete: [COLORS.concrete, {}],
    metal: [COLORS.metal, {}],
    charcoal: [COLORS.charcoal, {}],
    yellow: [COLORS.yellow, {}],
    coral: [COLORS.coral, {}],
    teal: [COLORS.teal, {}],
    green: [COLORS.green, {}],
    blue: [COLORS.blue, {}],
    white: [COLORS.white, {}],
    black: [COLORS.black, {}],
    neonTeal: [COLORS.teal, { emissive: 0x0b6762, emissiveIntensity: 0.85 }],
    neonCoral: [COLORS.coral, { emissive: 0x7a1e12, emissiveIntensity: 0.85 }],
    neonYellow: [COLORS.yellow, { emissive: 0x79520a, emissiveIntensity: 0.8 }],
    neonGreen: [COLORS.green, { emissive: 0x286b35, emissiveIntensity: 0.9 }],
    neonBlue: [COLORS.blue, { emissive: 0x103e7c, emissiveIntensity: 0.8 }],
    obsidian: [0x0a141c, {}],
  };
  const mats = {};
  for (const [key, [color, extra]] of Object.entries(defs)) {
    mats[key] = new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
  }
  return mats;
}

function makePipeSurface(zMin, zMax, zSegs, xSegs, lift = 0) {
  const pos = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let ix = 0; ix < xSegs; ix++) {
    const x0 = -PIPE_X + (2 * PIPE_X * ix) / xSegs;
    const x1 = -PIPE_X + (2 * PIPE_X * (ix + 1)) / xSegs;
    for (let iz = 0; iz < zSegs; iz++) {
      const z0 = zMin + ((zMax - zMin) * iz) / zSegs;
      const z1 = zMin + ((zMax - zMin) * (iz + 1)) / zSegs;
      v[0].set(x0, pipeYAt(z0) + lift, z0);
      v[1].set(x0, pipeYAt(z1) + lift, z1);
      v[2].set(x1, pipeYAt(z1) + lift, z1);
      v[3].set(x1, pipeYAt(z0) + lift, z0);
      // Winding chosen so the surface normal points upward (+Y).
      pos.push(...v[0].toArray(), ...v[1].toArray(), ...v[2].toArray());
      pos.push(...v[0].toArray(), ...v[2].toArray(), ...v[3].toArray());
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function dashedPath(b, key, x1, z1, x2, z2, count, width = 0.38, dash = 0.54) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const ry = Math.atan2(dx, dz);
  const step = len / count;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    b.box(key, width, 0.045, step * dash, x1 + dx * t, TOP_Y + 0.028, z1 + dz * t, 0, ry, 0);
  }
}

function addLamp(b, x, z, flip = false) {
  b.box('charcoal', 0.2, 5.3, 0.2, x, TOP_Y + 2.65, z);
  b.box('metal', 0.5, 0.22, 0.5, x, TOP_Y + 0.11, z);
  b.box('charcoal', flip ? -0.52 : 0.52, 0.15, 0.3, x + (flip ? -0.52 : 0.52), TOP_Y + 5.25, z);
  b.box('neonYellow', 0.6, 0.1, 0.24, x + (flip ? -0.72 : 0.72), TOP_Y + 5.16, z);
}

function addBuilding(b, solids, { x, z, w, d, h, key = 'wall', accent = 'neonTeal', style = 'tall', roof = true, name = '' }) {
  b.box(key, w, h, d, x, TOP_Y + h / 2, z);
  b.box('wallDark', w + 0.5, 0.55, d + 0.5, x, TOP_Y + 0.28, z);
  if (roof) {
    b.box('roof', w + 0.45, 0.36, d + 0.45, x, TOP_Y + h + 0.18, z);
    b.box('charcoal', w + 0.12, 0.22, d + 0.12, x, TOP_Y + h + 0.43, z);
  }

  // Wrap-around accent bands make every silhouette readable at speed.
  const bandY = TOP_Y + Math.min(h - 1.2, h * 0.7);
  b.box(accent, w + 0.08, 0.22, 0.12, x, bandY, z - d / 2 - 0.06);
  b.box(accent, w + 0.08, 0.22, 0.12, x, bandY, z + d / 2 + 0.06);
  b.box(accent, 0.12, 0.22, d + 0.08, x - w / 2 - 0.06, bandY, z);
  b.box(accent, 0.12, 0.22, d + 0.08, x + w / 2 + 0.06, bandY, z);
  if (style === 'tall') {
    b.box('wallDark', w + 0.08, 0.18, 0.12, x, TOP_Y + 1.05, z - d / 2 - 0.06);
    b.box('wallDark', w + 0.08, 0.18, 0.12, x, TOP_Y + 1.05, z + d / 2 + 0.06);
  }

  if (style === 'tall') {
    const cols = Math.max(2, Math.floor(w / 3.2));
    const rows = Math.max(1, Math.floor((h - 2.4) / 2.8));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r + c * 2) % 5 === 0) continue;
        const wx = x - w / 2 + (w * (c + 0.5)) / cols;
        const wy = TOP_Y + 2.25 + r * 2.45;
        const winKey = (r + c) % 4 === 0 ? accent : 'charcoal';
        b.box(winKey, Math.min(1.55, (w / cols) * 0.56), 0.82, 0.08, wx, wy, z + d / 2 + 0.055);
        b.box(winKey, Math.min(1.55, (w / cols) * 0.56), 0.82, 0.08, wx, wy, z - d / 2 - 0.055);
      }
    }
    // Roof machinery.
    b.box('metal', Math.min(3.4, w * 0.24), 0.8, Math.min(2.4, d * 0.28), x - w * 0.2, TOP_Y + h + 0.94, z + d * 0.12);
    b.box('charcoal', 0.14, 2.3, 0.14, x + w * 0.28, TOP_Y + h + 1.68, z - d * 0.18);
    b.box(accent, 0.34, 0.24, 0.34, x + w * 0.28, TOP_Y + h + 2.86, z - d * 0.18);
  } else if (style === 'container') {
    for (let i = 0; i < 4; i++) {
      const sy = TOP_Y + 0.85 + i * ((h - 1.6) / 4);
      b.box(i % 2 ? 'wallLight' : 'charcoal', w * 0.82, 0.28, d + 0.13, x, sy, z);
    }
    b.box(accent, 0.22, h - 0.8, d + 0.18, x - w * 0.32, TOP_Y + h * 0.5, z);
    b.box(accent, 0.22, h - 0.8, d + 0.18, x + w * 0.32, TOP_Y + h * 0.5, z);
  }

  solids.push({
    minX: x - w / 2,
    maxX: x + w / 2,
    minZ: z - d / 2,
    maxZ: z + d / 2,
    minY: TOP_Y,
    maxY: TOP_Y + h + 0.65,
    name: name || `building_${x}_${z}`,
  });
}

function addCrate(b, solids, { x, z, w, d, h, accent = 'neonYellow' }) {
  b.box('wallLight', w, h, d, x, TOP_Y + h / 2, z);
  b.box('wallDark', w + 0.12, 0.18, d + 0.12, x, TOP_Y + 0.09, z);
  b.box(accent, w + 0.08, 0.16, 0.14, x, TOP_Y + h * 0.68, z + d / 2 + 0.03);
  b.box(accent, w + 0.08, 0.16, 0.14, x, TOP_Y + h * 0.68, z - d / 2 - 0.03);
  b.box(accent, 0.14, 0.16, d + 0.08, x - w / 2 - 0.03, TOP_Y + h * 0.68, z);
  b.box(accent, 0.14, 0.16, d + 0.08, x + w / 2 + 0.03, TOP_Y + h * 0.68, z);
  b.box('charcoal', w * 0.38, 0.045, d * 0.82, x, TOP_Y + h + 0.025, z);
  solids.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: TOP_Y, maxY: TOP_Y + h + 0.1, name: 'crate' });
}

function addRingOfLights(b, cx, cz, radius, count, key = 'neonTeal') {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = cx + Math.cos(a) * radius;
    const z = cz + Math.sin(a) * radius;
    b.box(key, 0.25, 0.08, 0.25, x, TOP_Y + 0.055, z);
  }
}

function loadSignTexture(loader, url, onLoad) {
  try {
    loader.load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      onLoad(tex);
    }, undefined, () => {});
  } catch (e) { /* SVG sign is decorative. */ }
}

function createSprite(scene, loader, url, { x, y, z, width, height, opacity = 1, fog = false }) {
  const mat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, opacity: 0, fog });
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(x, y, z);
  sprite.scale.set(width, height, 1);
  sprite.renderOrder = 4;
  scene.add(sprite);
  loadSignTexture(loader, url, (tex) => {
    mat.map = tex;
    mat.opacity = opacity;
    mat.needsUpdate = true;
  });
  return sprite;
}

export function buildWorld(scene) {
  const materials = createMaterials();
  const b = new StaticBuilder();
  const solids = [];

  // ---------- Main terrain slabs ----------
  b.box('groundNorth', 128, TOP_Y - CANYON_Y, 61, 0, (TOP_Y + CANYON_Y) / 2, -55.5);
  b.box('groundSouth', 128, TOP_Y - CANYON_Y, 61, 0, (TOP_Y + CANYON_Y) / 2, 55.5);
  b.box('canyon', 142, 4, 50, 0, CANYON_Y - 2, 0);

  // Crisp edge trim around each plateau lip (kept outside the ride lanes).
  for (const sx of [-1, 1]) {
    b.box('wallDark', 128, 0.75, 0.45, 0, TOP_Y - 0.22, sx * (WORLD.CLIFF_Z - 0.15));
    b.box(sx < 0 ? 'neonTeal' : 'neonCoral', 128, 0.1, 0.5, 0, TOP_Y + 0.18, sx * (WORLD.CLIFF_Z - 0.15));
  }

  // ---------- The Skate Pipeline (cross-section of a huge half-pipe) ----------
  b.addGeometry('pipe', makePipeSurface(-PIPE_HALF, PIPE_HALF, 48, 10, 0));
  b.addGeometry('pipeTeal', makePipeSurface(-2.6, 2.6, 8, 4, 0.045));
  b.addGeometry('pipeYellow', makePipeSurface(10.2, 11.5, 4, 3, 0.04));
  b.addGeometry('pipeYellow', makePipeSurface(-11.5, -10.2, 4, 3, 0.04));
  b.addGeometry('pipeCoral', makePipeSurface(16.0, 17.1, 4, 3, 0.04));
  b.addGeometry('pipeCoral', makePipeSurface(-17.1, -16.0, 4, 3, 0.04));
  b.addGeometry('pipeDark', makePipeSurface(2.95, 3.22, 2, 3, 0.052));
  b.addGeometry('pipeDark', makePipeSurface(-3.22, -2.95, 2, 3, 0.052));

  // Side guide rails following the curve.
  for (const side of [-1, 1]) {
    const rx = side * (PIPE_X - 0.25);
    let prev = null;
    for (let i = 0; i <= 24; i++) {
      const z = -PIPE_HALF + (i / 24) * PIPE_HALF * 2;
      const p = [rx, pipeYAt(z) + 0.72, z];
      if (prev) b.beam('neonYellow', prev, p, 0.105, 6);
      if (i % 3 === 0) b.cyl('pipeDark', 0.075, 0.075, 0.9, 6, rx, pipeYAt(z) + 0.36, z);
      prev = p;
    }
  }

  // Massive ribs at the outer ends sell the canyon-scale structure.
  for (const side of [-1, 1]) {
    const sx = side * 63.6;
    for (const zz of [-18, 0, 18]) {
      const py = pipeYAt(zz);
      b.box('wallDark', 1.4, py - CANYON_Y + 2.2, 1.5, sx, (py + CANYON_Y) / 2 + 0.6, zz);
      b.box(side < 0 ? 'neonTeal' : 'neonCoral', 1.52, 0.25, 1.62, sx, py + 1.28, zz);
    }
  }

  // Under-pipe truss feet visible in the bowl.
  for (const xx of [-44, -22, 0, 22, 44]) {
    for (const zz of [-13, 13]) {
      const py = pipeYAt(zz);
      b.box('wallDark', 1.15, py - CANYON_Y - 0.25, 1.15, xx, (py + CANYON_Y) / 2 - 0.16, zz);
      b.box('metal', 1.35, 0.35, 1.35, xx, py - 0.36, zz);
    }
  }

  // High holo-arches spanning the pipeline corridor; these are far above the ride line.
  for (const xx of [-62.7, 62.7]) {
    b.beam('metal', [xx, TOP_Y + 4.8, -29.8], [xx, TOP_Y + 10.2, 0], 0.19, 6);
    b.beam('metal', [xx, TOP_Y + 4.8, 29.8], [xx, TOP_Y + 10.2, 0], 0.19, 6);
    b.box(xx < 0 ? 'neonTeal' : 'neonCoral', 0.85, 0.65, 0.85, xx, TOP_Y + 10.2, 0);
    b.box('pipeDark', 0.85, 8.5, 0.85, xx, TOP_Y + 4.0, -29.8);
    b.box('pipeDark', 0.85, 8.5, 0.85, xx, TOP_Y + 4.0, 29.8);
  }

  // ---------- Perimeter walls ----------
  for (const sx of [-1, 1]) {
    b.box('wallDark', 1.25, 6.2, 174, sx * 64.1, TOP_Y + 3.1, 0);
    b.box(sx < 0 ? 'neonTeal' : 'neonCoral', 0.35, 0.25, 173, sx * 63.42, TOP_Y + 6.1, 0);
    for (let z = -78; z <= 78; z += 19.5) {
      b.box('wallLight', 1.9, 7.0, 2.2, sx * 63.6, TOP_Y + 3.5, z);
    }
  }
  for (const sz of [-1, 1]) {
    b.box('wallDark', 128, 6.2, 1.25, 0, TOP_Y + 3.1, sz * 86.2);
    b.box('neonYellow', 127, 0.25, 0.35, 0, TOP_Y + 6.1, sz * 85.52);
    for (let x = -54; x <= 54; x += 18) {
      b.box('wallLight', 2.2, 7.0, 1.9, x, TOP_Y + 3.5, sz * 85.7);
    }
  }

  // ---------- Route markings ----------
  dashedPath(b, 'neonYellow', -32, -45.5, -32, -28.2, 6, 0.42);
  dashedPath(b, 'neonTeal', 33, 29.0, 33, 50.0, 7, 0.42);
  dashedPath(b, 'neonCoral', 36, -45.0, 36, -28.2, 6, 0.42);
  dashedPath(b, 'neonGreen', 0, 29.2, 0, 68.5, 12, 0.46);
  dashedPath(b, 'neonGreen', 31.0, 49.5, 0.5, 72.0, 8, 0.36);
  dashedPath(b, 'metal', 0, -77.0, -27.0, -54.0, 8, 0.32);

  // Start pad.
  b.box('charcoal', 11, 0.06, 6.5, 0, TOP_Y + 0.035, -79);
  b.box('neonTeal', 9.5, 0.075, 0.26, 0, TOP_Y + 0.055, -76.0);
  b.box('neonTeal', 9.5, 0.075, 0.26, 0, TOP_Y + 0.055, -82.0);
  b.box('neonYellow', 0.32, 0.08, 4.2, -3.7, TOP_Y + 0.06, -79);
  b.box('neonYellow', 0.32, 0.08, 4.2, 3.7, TOP_Y + 0.06, -79);

  // Extraction run-up and gate floor.
  b.box('charcoal', 14, 0.07, 13, 0, TOP_Y + 0.045, 77.3);
  for (let i = 0; i < 5; i++) {
    b.box('neonGreen', 8.8, 0.085, 0.34, 0, TOP_Y + 0.075, 72.7 + i * 2.25);
  }
  b.box('neonGreen', 0.35, 0.09, 12.2, -4.6, TOP_Y + 0.078, 77.3);
  b.box('neonGreen', 0.35, 0.09, 12.2, 4.6, TOP_Y + 0.078, 77.3);

  // ---------- North sector ----------
  addBuilding(b, solids, { x: -52, z: -75, w: 16, d: 18, h: 10, key: 'wall', accent: 'neonTeal', name: 'n_warehouse_a' });
  addBuilding(b, solids, { x: 26, z: -77, w: 20, d: 12, h: 7, key: 'wallLight', accent: 'neonYellow', name: 'n_garage' });
  addBuilding(b, solids, { x: 50, z: -62, w: 16, d: 24, h: 9, key: 'wall', accent: 'neonCoral', name: 'n_warehouse_b' });
  addBuilding(b, solids, { x: -50, z: -52, w: 11, d: 10, h: 5, key: 'wallLight', accent: 'neonYellow', style: 'container', name: 'n_kiosk' });
  addBuilding(b, solids, { x: -38, z: -62, w: 6, d: 5, h: 4.2, key: 'wall', accent: 'neonYellow', style: 'container', name: 'n_cp1_container' });
  addBuilding(b, solids, { x: 48, z: -44, w: 8, d: 8, h: 5.4, key: 'wallLight', accent: 'neonTeal', style: 'container', name: 'n_cp3_guard' });
  addCrate(b, solids, { x: -20, z: -71, w: 3.8, d: 3.8, h: 2.6, accent: 'neonYellow' });
  addCrate(b, solids, { x: 12, z: -58, w: 4.5, d: 3.2, h: 2.8, accent: 'neonTeal' });
  addCrate(b, solids, { x: -10, z: -44, w: 5, d: 2.4, h: 1.8, accent: 'neonCoral' });
  addCrate(b, solids, { x: 22, z: -45, w: 4.2, d: 3.2, h: 2.8, accent: 'neonYellow' });
  addCrate(b, solids, { x: -48, z: -42, w: 3.5, d: 3.5, h: 2.2, accent: 'neonTeal' });
  addLamp(b, -6, -73, false);
  addLamp(b, 38, -69, true);
  addLamp(b, -42, -31, true);
  addLamp(b, 58, -38, false);
  addLamp(b, 14, -39, false);

  // ---------- South sector ----------
  addBuilding(b, solids, { x: -49, z: 53, w: 18, d: 26, h: 10, key: 'wall', accent: 'neonYellow', name: 's_depot' });
  addBuilding(b, solids, { x: 49, z: 59, w: 14, d: 10, h: 7, key: 'wallLight', accent: 'neonTeal', name: 's_terminal' });
  addBuilding(b, solids, { x: 49, z: 75, w: 14, d: 14, h: 9, key: 'wall', accent: 'neonCoral', name: 's_warehouse' });
  addBuilding(b, solids, { x: -17, z: 77, w: 14, d: 12, h: 8, key: 'wallLight', accent: 'neonGreen', name: 's_gate_wing_w' });
  addBuilding(b, solids, { x: 17, z: 77, w: 14, d: 12, h: 8, key: 'wallLight', accent: 'neonGreen', name: 's_gate_wing_e' });
  addBuilding(b, solids, { x: -31, z: 45, w: 8, d: 5, h: 3.4, key: 'wall', accent: 'neonYellow', style: 'container', name: 's_container_w' });
  addBuilding(b, solids, { x: 19, z: 52, w: 5, d: 8, h: 3.6, key: 'wall', accent: 'neonYellow', style: 'container', name: 's_container_c' });
  addBuilding(b, solids, { x: 22, z: 68, w: 7, d: 8, h: 5, key: 'wall', accent: 'neonTeal', style: 'container', name: 's_container_e' });
  addCrate(b, solids, { x: -12, z: 56, w: 5, d: 3, h: 2.5, accent: 'neonCoral' });
  addCrate(b, solids, { x: 5, z: 45, w: 5, d: 2.6, h: 2.1, accent: 'neonYellow' });
  addCrate(b, solids, { x: 44, z: 43, w: 5, d: 4, h: 2.4, accent: 'neonTeal' });
  addCrate(b, solids, { x: -27, z: 66, w: 4, d: 4, h: 2.5, accent: 'neonYellow' });
  addLamp(b, -18, 41, true);
  addLamp(b, 36, 69, false);
  addLamp(b, -33, 80, true);
  addLamp(b, 8, 52, false);

  // Extraction gate header and pylons.
  b.box('wallDark', 1.5, 6.8, 1.5, -8.45, TOP_Y + 3.4, 82.8);
  b.box('wallDark', 1.5, 6.8, 1.5, 8.45, TOP_Y + 3.4, 82.8);
  b.box('wallDark', 18.5, 1.55, 1.5, 0, TOP_Y + 7.55, 82.8);
  b.box('neonGreen', 16.5, 0.22, 1.62, 0, TOP_Y + 7.0, 82.8);
  b.box('neonGreen', 0.26, 5.2, 1.62, -8.45, TOP_Y + 3.1, 82.8);
  b.box('neonGreen', 0.26, 5.2, 1.62, 8.45, TOP_Y + 3.1, 82.8);
  solids.push({ minX: -9.2, maxX: -7.7, minZ: 82.05, maxZ: 83.55, minY: TOP_Y, maxY: TOP_Y + 8.3, name: 'gate_pylon_w' });
  solids.push({ minX: 7.7, maxX: 9.2, minZ: 82.05, maxZ: 83.55, minY: TOP_Y, maxY: TOP_Y + 8.3, name: 'gate_pylon_e' });

  // A few light rings on the ground around pieces of cover.
  addRingOfLights(b, 0, 0, 0, 0);

  b.finalize(scene, materials);

  // ---------- Checkpoints, pickups, signs (animated) ----------
  const textureLoader = new THREE.TextureLoader();
  const checkpoints = OBJECTIVES.map((obj, i) => {
    const group = new THREE.Group();
    group.position.set(obj.x, TOP_Y, obj.z);
    const baseColor = new THREE.Color(obj.color);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(3.15, 3.4, 0.2, 12),
      new THREE.MeshLambertMaterial({ color: 0x10202b, flatShading: true })
    );
    base.position.y = 0.1;
    group.add(base);

    const innerDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 2.45, 0.08, 12),
      new THREE.MeshLambertMaterial({ color: 0x203744, flatShading: true })
    );
    innerDisc.position.y = 0.22;
    group.add(innerDisc);

    const ringMat = new THREE.MeshBasicMaterial({ color: obj.color, transparent: true, opacity: 0.84, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.05, 0.105, 5, 32), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.28;
    group.add(ring);

    const innerRingMat = new THREE.MeshBasicMaterial({ color: obj.color, transparent: true, opacity: 0.42, depthWrite: false });
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.045, 4, 24), innerRingMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.3;
    group.add(innerRing);

    const beamMat = new THREE.MeshBasicMaterial({
      color: obj.color,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.75, 10.5, 20, 1, true), beamMat);
    beam.position.y = 5.5;
    beam.renderOrder = 2;
    group.add(beam);

    let pickupModel = null;
    if (i < 3) {
      pickupModel = createPickupModel(obj.id);
      pickupModel.position.y = 1.75;
      group.add(pickupModel);
    } else {
      // Extraction beacon: stacked diamond made from clean low-poly shapes.
      pickupModel = new THREE.Group();
      const dm = new THREE.MeshBasicMaterial({ color: COLORS.green });
      const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), dm);
      diamond.scale.set(0.85, 1.25, 0.85);
      diamond.position.y = 1.7;
      pickupModel.add(diamond);
      pickupModel.userData.bob = diamond;
      group.add(pickupModel);
    }

    const markerMat = new THREE.MeshBasicMaterial({ color: obj.color, transparent: true, opacity: 0.95 });
    const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), markerMat);
    marker.position.y = 7.4;
    marker.scale.set(0.82, 1.25, 0.82);
    group.add(marker);

    const spriteMat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, opacity: 0, fog: false });
    const isLong = obj.id === 'cd';
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.y = 5.25;
    sprite.scale.set(isLong ? 8.8 : 6.5, isLong ? 2.15 : 2.35, 1);
    sprite.renderOrder = 6;
    group.add(sprite);
    loadSignTexture(textureLoader, `./signs/${obj.sign}`, (tex) => {
      spriteMat.map = tex;
      spriteMat.opacity = 1;
      spriteMat.needsUpdate = true;
    });

    scene.add(group);
    return {
      index: i,
      objective: obj,
      group,
      baseColor,
      ringMat,
      innerRingMat,
      beamMat,
      beam,
      ring,
      innerRing,
      sprite,
      spriteMat,
      marker,
      markerMat,
      pickupModel,
      collected: false,
      active: false,
      pulse: Math.random() * Math.PI * 2,
    };
  });

  // Floating road-side holograms.
  createSprite(scene, textureLoader, './signs/pipeline-left.svg', { x: -47, y: TOP_Y + 5.6, z: -30.8, width: 8.2, height: 2.4 });
  createSprite(scene, textureLoader, './signs/pipeline-right.svg', { x: 47, y: TOP_Y + 5.6, z: 30.8, width: 8.2, height: 2.4 });
  createSprite(scene, textureLoader, './signs/slide-left.svg', { x: -19.5, y: TOP_Y + 2.6, z: -27.6, width: 4.8, height: 1.25, opacity: 0.94 });
  createSprite(scene, textureLoader, './signs/slide-right.svg', { x: 19.5, y: TOP_Y + 2.6, z: 27.6, width: 4.8, height: 1.25, opacity: 0.94 });


  return { materials, solids, checkpoints, spawnPoints: SPAWN_POINTS };
}


