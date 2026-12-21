import * as THREE from 'three';

const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });

function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function addCyl(parent, rTop, rBot, h, seg, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

function addCone(parent, r, h, seg, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  parent.add(mesh);
  return mesh;
}

export function createWeaponModels() {
  const m = {
    dark: lambert(0x172631),
    mid: lambert(0x36515d),
    light: lambert(0xc8d3ce),
    grip: lambert(0x0d171e),
    accent: lambert(0xffd05a, { emissive: 0x453000, emissiveIntensity: 0.25 }),
    teal: lambert(0x1ac7bd, { emissive: 0x073d3b, emissiveIntensity: 0.45 }),
    glove: lambert(0x263946),
    sleeve: lambert(0x496572),
    skin: lambert(0xd7a37a),
    glass: new THREE.MeshBasicMaterial({ color: 0x69fff3, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide }),
    dot: basic(0x7ffff4),
    flash: basic(0xffe28a, { transparent: true, opacity: 0.95, depthWrite: false }),
    flashCore: basic(0xffffff, { transparent: true, opacity: 0.98, depthWrite: false }),
  };

  // ---------- VK-9 rifle ----------
  const rifle = new THREE.Group();
  rifle.name = 'VK9_RIFLE';
  addBox(rifle, 0.13, 0.15, 0.46, m.dark, 0, 0, -0.02);
  addBox(rifle, 0.105, 0.052, 0.36, m.mid, 0, 0.098, -0.07);
  addBox(rifle, 0.14, 0.125, 0.31, m.mid, 0, 0.005, -0.385);
  addBox(rifle, 0.142, 0.032, 0.24, m.accent, 0, 0.062, -0.395);
  addCyl(rifle, 0.03, 0.03, 0.3, 8, m.light, 0, 0.02, -0.675, Math.PI / 2);
  addCyl(rifle, 0.05, 0.05, 0.13, 8, m.dark, 0, 0.02, -0.84, Math.PI / 2);
  addBox(rifle, 0.06, 0.06, 0.28, m.dark, 0, 0.015, 0.34);
  addBox(rifle, 0.12, 0.19, 0.2, m.mid, 0, -0.015, 0.51);
  addBox(rifle, 0.128, 0.2, 0.045, m.grip, 0, -0.015, 0.615);
  addBox(rifle, 0.09, 0.25, 0.145, m.accent, 0, -0.17, -0.06, -0.15);
  addBox(rifle, 0.095, 0.05, 0.16, m.dark, 0, -0.29, -0.075, -0.15);
  addBox(rifle, 0.08, 0.18, 0.09, m.grip, 0, -0.135, 0.105, -0.26);
  addBox(rifle, 0.025, 0.055, 0.03, m.dark, 0, 0.0, 0.25); // charging handle
  // Red-dot style holo sight
  addBox(rifle, 0.095, 0.035, 0.14, m.dark, 0, 0.14, -0.055);
  addBox(rifle, 0.028, 0.105, 0.035, m.dark, -0.055, 0.2, -0.055);
  addBox(rifle, 0.028, 0.105, 0.035, m.dark, 0.055, 0.2, -0.055);
  addBox(rifle, 0.135, 0.026, 0.04, m.dark, 0, 0.255, -0.055);
  const lens = addBox(rifle, 0.09, 0.085, 0.012, m.glass, 0, 0.2, -0.055);
  lens.renderOrder = 3;
  addBox(rifle, 0.018, 0.018, 0.018, m.dot, 0, 0.203, -0.07);
  // Hands and sleeves
  addBox(rifle, 0.125, 0.13, 0.2, m.glove, -0.015, -0.09, -0.4, 0.08, 0, 0.05);
  addBox(rifle, 0.15, 0.15, 0.38, m.sleeve, -0.12, -0.19, -0.17, 0.15, 0.52, 0.18);
  addBox(rifle, 0.12, 0.13, 0.15, m.glove, 0.02, -0.135, 0.13, -0.2, 0, -0.05);
  addBox(rifle, 0.15, 0.15, 0.38, m.sleeve, 0.15, -0.25, 0.34, -0.25, -0.55, -0.2);
  const rifleMuzzle = new THREE.Group();
  rifleMuzzle.position.set(0, 0.02, -0.93);
  const rfOuter = addCone(rifleMuzzle, 0.105, 0.32, 5, m.flash, 0, 0, -0.15, -Math.PI / 2);
  const rfCore = addCone(rifleMuzzle, 0.055, 0.2, 5, m.flashCore, 0, 0, -0.1, -Math.PI / 2, 0, Math.PI / 5);
  rfOuter.renderOrder = 5;
  rfCore.renderOrder = 6;
  rifleMuzzle.userData.flashMeshes = [rfOuter, rfCore];
  rifle.add(rifleMuzzle);

  // ---------- P9 pistol ----------
  const pistol = new THREE.Group();
  pistol.name = 'P9_PISTOL';
  addBox(pistol, 0.092, 0.1, 0.36, m.light, 0, 0.025, -0.1);
  addBox(pistol, 0.102, 0.045, 0.3, m.mid, 0, -0.04, -0.06);
  addCyl(pistol, 0.027, 0.027, 0.1, 8, m.dark, 0, 0.025, -0.31, Math.PI / 2);
  addBox(pistol, 0.082, 0.22, 0.11, m.accent, 0, -0.165, 0.065, -0.22);
  addBox(pistol, 0.088, 0.07, 0.11, m.dark, 0, -0.27, 0.1, -0.22);
  addBox(pistol, 0.025, 0.07, 0.035, m.dark, 0, 0.095, 0.015);
  addBox(pistol, 0.045, 0.025, 0.03, m.dark, 0, 0.095, -0.24);
  addBox(pistol, 0.07, 0.012, 0.015, m.dot, 0, 0.099, -0.245);
  addBox(pistol, 0.16, 0.215, 0.39, m.sleeve, -0.04, -0.12, 0.38, 0.22, 0.04, 0.35);
  addBox(pistol, 0.13, 0.15, 0.14, m.glove, 0.025, -0.16, 0.08, -0.22);
  addBox(pistol, 0.13, 0.15, 0.14, m.glove, -0.085, -0.14, 0.03, -0.12, 0.25);
  const pistolMuzzle = new THREE.Group();
  pistolMuzzle.position.set(0, 0.025, -0.38);
  const pfOuter = addCone(pistolMuzzle, 0.1, 0.25, 5, m.flash, 0, 0, -0.12, -Math.PI / 2);
  const pfCore = addCone(pistolMuzzle, 0.05, 0.16, 5, m.flashCore, 0, 0, -0.08, -Math.PI / 2, 0, Math.PI / 5);
  pfOuter.renderOrder = 5;
  pfCore.renderOrder = 6;
  pistolMuzzle.userData.flashMeshes = [pfOuter, pfCore];
  pistol.add(pistolMuzzle);

  return {
    rifle,
    pistol,
    rifleMuzzle,
    pistolMuzzle,
    lens,
    mats: m,
  };
}

export function createPickupModel(id) {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);
  const mats = {};
  let ringMat;

  if (id === 'cash') {
    mats.body = lambert(0xffd05a, { emissive: 0x3a2a00, emissiveIntensity: 0.35 });
    mats.strap = lambert(0x172631);
    mats.cash = lambert(0x8ee28d, { emissive: 0x0b3518, emissiveIntensity: 0.35 });
    mats.band = lambert(0xf8f4e7);
    addBox(bob, 1.05, 0.62, 0.42, mats.body, 0, 0, 0);
    addBox(bob, 1.12, 0.12, 0.46, mats.strap, 0, 0.22, 0);
    addBox(bob, 0.16, 0.67, 0.47, mats.strap, -0.27, 0, 0);
    addBox(bob, 0.16, 0.67, 0.47, mats.strap, 0.27, 0, 0);
    addBox(bob, 0.18, 0.11, 0.48, mats.band, 0, -0.06, 0);
    addBox(bob, 0.7, 0.18, 0.16, mats.cash, 0, 0.42, 0);
    addBox(bob, 0.09, 0.2, 0.18, mats.band, 0, 0.42, 0);
    ringMat = basic(0xffd05a, { transparent: true, opacity: 0.8 });
  } else if (id === 'cd') {
    mats.case = lambert(0x1ac7bd, { emissive: 0x063f3c, emissiveIntensity: 0.4 });
    mats.caseEdge = lambert(0xecf4ed);
    mats.disc = lambert(0xbef7f2, { emissive: 0x2e8886, emissiveIntensity: 0.55 });
    mats.discBlue = lambert(0x5e9cf1, { emissive: 0x0e3275, emissiveIntensity: 0.4 });
    mats.hole = basic(0x0b1a22);
    // Slim low-poly jewel case with a big holographic disc.
    addBox(bob, 1.12, 1.12, 0.1, mats.case, 0, 0, 0);
    addBox(bob, 0.14, 1.16, 0.13, mats.caseEdge, -0.53, 0, 0);
    addBox(bob, 1.12, 0.1, 0.13, mats.caseEdge, 0, 0.55, 0);
    addBox(bob, 1.12, 0.08, 0.13, mats.caseEdge, 0, -0.55, 0);
    const disc = addCyl(bob, 0.45, 0.45, 0.09, 18, mats.disc, 0.08, 0.02, 0.085, Math.PI / 2);
    addCyl(bob, 0.18, 0.28, 0.095, 18, mats.discBlue, 0.08, -0.12, 0.09, Math.PI / 2);
    addCyl(bob, 0.1, 0.1, 0.1, 12, mats.hole, 0.08, 0.02, 0.092, Math.PI / 2);
    disc.renderOrder = 1;
    ringMat = basic(0x38e4da, { transparent: true, opacity: 0.8 });
  } else {
    mats.drum = lambert(0xff6754, { emissive: 0x4a100a, emissiveIntensity: 0.4 });
    mats.hoop = lambert(0x192c39);
    mats.cap = lambert(0xffd05a, { emissive: 0x3b2900, emissiveIntensity: 0.3 });
    addCyl(bob, 0.5, 0.5, 1.12, 10, mats.drum, 0, 0, 0);
    addCyl(bob, 0.54, 0.54, 0.11, 10, mats.hoop, 0, 0.36, 0);
    addCyl(bob, 0.54, 0.54, 0.11, 10, mats.hoop, 0, -0.36, 0);
    addCyl(bob, 0.46, 0.46, 0.07, 10, mats.hoop, 0, -0.56, 0);
    addCyl(bob, 0.13, 0.13, 0.11, 8, mats.cap, 0.2, 0.58, 0);
    addBox(bob, 0.58, 0.2, 0.06, mats.cap, 0, 0.02, 0.49);
    addBox(bob, 0.12, 0.2, 0.07, mats.hoop, 0, 0.02, 0.505);
    ringMat = basic(0xff7564, { transparent: true, opacity: 0.8 });
  }

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.035, 4, 20), ringMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.y = -0.92;
  group.add(halo);
  group.userData = { bob, halo, ringMat };
  return group;
}

export function createEnemyModel(type) {
  const group = new THREE.Group();
  group.name = `ENEMY_${type}`;
  const baseMats = {};
  const mkMat = (name, color, extra = {}) => {
    const mat = new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
    baseMats[name] = { mat, color: new THREE.Color(color), emissive: new THREE.Color(extra.emissive || 0x000000), emissiveIntensity: extra.emissiveIntensity || 0 };
    return mat;
  };

  const parts = {};
  const isBot = type === 'bot';
  let scale = 1;

  if (isBot) {
    const armor = mkMat('armor', 0xff7846);
    const armorDark = mkMat('armorDark', 0xb64d2c);
    const cloth = mkMat('cloth', 0x314957);
    const dark = mkMat('dark', 0x12212b);
    const visor = mkMat('visor', 0x6ff9ef, { emissive: 0x24a9a1, emissiveIntensity: 1.25 });
    const gun = mkMat('gun', 0x1a2b36);

    addBox(group, 0.74, 0.8, 0.4, armor, 0, 1.26, 0);
    addBox(group, 0.52, 0.42, 0.11, armorDark, 0, 1.37, 0.245);
    addBox(group, 0.82, 0.16, 0.46, dark, 0, 0.88, 0);
    addBox(group, 0.15, 0.15, 0.08, visor, 0, 1.37, 0.31);
    addBox(group, 0.42, 0.42, 0.42, dark, 0, 1.93, 0);
    addBox(group, 0.48, 0.18, 0.48, armor, 0, 2.12, -0.01);
    addBox(group, 0.34, 0.105, 0.055, visor, 0, 1.97, 0.225);
    addBox(group, 0.15, 0.2, 0.08, armor, -0.2, 2.0, 0.19);
    addBox(group, 0.15, 0.2, 0.08, armor, 0.2, 2.0, 0.19);

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.49, 1.54, 0);
    addBox(leftArm, 0.23, 0.78, 0.25, cloth, 0, -0.34, 0);
    addBox(leftArm, 0.27, 0.22, 0.29, armor, 0, -0.08, 0);
    addBox(leftArm, 0.2, 0.17, 0.22, dark, 0, -0.77, 0);
    leftArm.rotation.x = -1.16;
    leftArm.rotation.z = 0.2;
    group.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.49, 1.54, 0);
    addBox(rightArm, 0.23, 0.78, 0.25, cloth, 0, -0.34, 0);
    addBox(rightArm, 0.27, 0.22, 0.29, armor, 0, -0.08, 0);
    addBox(rightArm, 0.2, 0.17, 0.22, dark, 0, -0.77, 0);
    rightArm.rotation.x = -1.32;
    rightArm.rotation.z = -0.3;
    group.add(rightArm);

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.21, 0.85, 0);
    addBox(leftLeg, 0.29, 0.82, 0.3, cloth, 0, -0.4, 0);
    addBox(leftLeg, 0.32, 0.23, 0.42, dark, 0, -0.74, 0.06);
    addBox(leftLeg, 0.31, 0.2, 0.33, armor, 0, -0.47, 0.03);
    group.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.21, 0.85, 0);
    addBox(rightLeg, 0.29, 0.82, 0.3, cloth, 0, -0.4, 0);
    addBox(rightLeg, 0.32, 0.23, 0.42, dark, 0, -0.74, 0.06);
    addBox(rightLeg, 0.31, 0.2, 0.33, armor, 0, -0.47, 0.03);
    group.add(rightLeg);

    const weapon = new THREE.Group();
    weapon.position.set(0.16, 1.33, 0.48);
    addBox(weapon, 0.13, 0.16, 0.72, gun, 0, 0, 0);
    addBox(weapon, 0.1, 0.1, 0.34, dark, 0, 0.01, 0.48);
    addBox(weapon, 0.085, 0.2, 0.13, gun, 0, -0.16, 0.05, -0.15);
    addBox(weapon, 0.08, 0.1, 0.28, armor, 0, 0.115, -0.02);
    group.add(weapon);

    const flashMat = basic(0xffd889, { transparent: true, opacity: 0.95, depthWrite: false });
    const muzzle = new THREE.Group();
    muzzle.position.set(0.16, 1.35, 1.18);
    addCone(muzzle, 0.12, 0.35, 5, flashMat, 0, 0, 0.16, Math.PI / 2);
    muzzle.visible = false;
    group.add(muzzle);

    parts.leftArm = leftArm;
    parts.rightArm = rightArm;
    parts.leftLeg = leftLeg;
    parts.rightLeg = rightLeg;
    parts.weapon = weapon;
    parts.muzzle = muzzle;
    parts.flashMat = flashMat;
  } else {
    scale = type === 'runner' ? 0.94 : type === 'brute' ? 1.3 : 1;
    const skin = mkMat('skin', type === 'brute' ? 0x5fae62 : type === 'runner' ? 0xa7db62 : 0x83c65d);
    const shirt = mkMat('shirt', type === 'brute' ? 0x5c407f : type === 'runner' ? 0xe58b3b : 0x673f58);
    const pants = mkMat('pants', 0x1c3442);
    const detail = mkMat('detail', 0x14232d);
    const mouth = mkMat('mouth', 0x421d25, { emissive: 0x24080b, emissiveIntensity: 0.6 });
    const eye = mkMat('eye', 0xffe584, { emissive: 0xffb52e, emissiveIntensity: 1.6 });

    addBox(group, 0.74, 0.82, 0.42, shirt, 0, 1.25, 0);
    addBox(group, 0.5, 0.3, 0.36, pants, 0, 0.8, 0);
    addBox(group, 0.16, 0.18, 0.16, skin, 0, 1.72, 0.02);
    addBox(group, 0.48, 0.47, 0.45, skin, 0, 1.99, 0);
    addBox(group, 0.36, 0.16, 0.12, mouth, 0, 1.8, 0.24);
    addBox(group, 0.085, 0.065, 0.035, eye, -0.12, 2.04, 0.235);
    addBox(group, 0.085, 0.065, 0.035, eye, 0.12, 2.04, 0.235);
    addBox(group, 0.07, 0.06, 0.035, mouth, 0, 1.96, 0.24);
    // torn shoulder / hazard stripe
    addBox(group, 0.78, 0.15, 0.46, detail, 0, 1.55, 0);
    addBox(group, 0.1, 0.42, 0.05, eye, 0.19, 1.22, 0.225);

    if (type === 'brute') {
      addBox(group, 0.32, 0.24, 0.48, detail, -0.54, 1.58, 0);
      addBox(group, 0.32, 0.24, 0.48, detail, 0.54, 1.58, 0);
      addBox(group, 0.25, 0.14, 0.35, shirt, -0.6, 1.47, 0);
      addBox(group, 0.25, 0.14, 0.35, shirt, 0.6, 1.47, 0);
    }

    const makeArm = (side) => {
      const arm = new THREE.Group();
      arm.position.set(side * 0.49, 1.55, 0);
      addBox(arm, 0.23, 0.78, 0.25, shirt, 0, -0.34, 0);
      addBox(arm, 0.21, 0.26, 0.25, skin, 0, -0.78, 0.03);
      addBox(arm, 0.2, 0.16, 0.27, skin, 0, -0.91, 0.09);
      arm.rotation.x = -1.1;
      arm.rotation.z = side * 0.08;
      group.add(arm);
      return arm;
    };
    parts.leftArm = makeArm(-1);
    parts.rightArm = makeArm(1);

    const makeLeg = (side) => {
      const leg = new THREE.Group();
      leg.position.set(side * 0.21, 0.84, 0);
      addBox(leg, 0.28, 0.8, 0.3, pants, 0, -0.39, 0);
      addBox(leg, 0.31, 0.2, 0.4, detail, 0, -0.74, 0.06);
      group.add(leg);
      return leg;
    };
    parts.leftLeg = makeLeg(-1);
    parts.rightLeg = makeLeg(1);
  }

  group.scale.setScalar(scale);
  const hitMeshes = [];
  let headMesh = null;
  group.traverse((o) => {
    if (o.isMesh) {
      hitMeshes.push(o);
      if (isBot) {
        if (o.geometry.parameters && o.geometry.parameters.height === 0.42 && o.geometry.parameters.width === 0.42) headMesh = o;
      } else if (o.geometry.parameters && o.geometry.parameters.height === 0.47 && o.geometry.parameters.width === 0.48) {
        headMesh = o;
      }
    }
  });
  if (!headMesh) headMesh = hitMeshes[isBot ? 6 : 3] || hitMeshes[0];
  hitMeshes.forEach((mesh) => {
    mesh.userData.part = mesh === headMesh ? 'head' : 'body';
  });

  // Soft blob shadow.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(isBot ? 0.7 : 0.78 * scale, 12),
    new THREE.MeshBasicMaterial({ color: 0x02070b, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.04;
  group.add(shadow);

  return { group, parts, hitMeshes, headMesh, baseMats, isBot, shadow };
}
