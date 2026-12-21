import * as THREE from 'three';
import { COLORS, WORLD, WEAPONS, OBJECTIVES, ENEMY_TYPES, SPAWN_POINTS } from './config.js';
import { buildWorld, pipeYAt } from './world.js';
import { createWeaponModels, createEnemyModel } from './models.js';

const { TOP_Y, CANYON_Y, PIPE_HALF, PIPE_X, CLIFF_Z, BOUND_X, BOUND_Z, GRAVITY, START_X, START_Z } = WORLD;
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

function angleDelta(from, to) {
  return ((to - from + Math.PI * 3) % TAU) - Math.PI;
}

function moveToward(cur, target, maxDelta) {
  if (Math.abs(target - cur) <= maxDelta) return target;
  return cur + Math.sign(target - cur) * maxDelta;
}

function normalizeDeg(d) {
  return ((d % 360) + 360) % 360;
}

export class Game {
  constructor({ canvas, sound, settings, onPauseRequest, onRoundEnd }) {
    this.canvas = canvas;
    this.sound = sound;
    this.settings = { sensitivity: 1.05, quality: 'high', sound: true, ...settings };
    this.onPauseRequest = onPauseRequest;
    this.onRoundEnd = onRoundEnd;
    this.state = 'title';
    this.time = 0;
    this.lastFrame = performance.now();
    this.touchMode = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
    this.pointerLockAllowed = true;

    this._tmpV1 = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._tmpV3 = new THREE.Vector3();
    this._white = new THREE.Color(0xffffff);
    this._ray = new THREE.Ray();
    this._box = new THREE.Box3();

    this.initRenderer();
    this.setupScene();
    this.world = buildWorld(this.scene);
    this.solids = this.world.solids;
    this.solidBoxes = this.solids.map((s) => new THREE.Box3(
      new THREE.Vector3(s.minX, s.minY, s.minZ),
      new THREE.Vector3(s.maxX, s.maxY, s.maxZ)
    ));

    this.setupWeapons();
    this.setupDom();
    this.setupInput();
    this.setupEnemiesAndFx();
    this.resetPlayer(true);
    this.resetRoundState();
    this.updateObjectiveHud(true);
    this.updateCheckpointVisuals(0, true);
    this.setTitleMode();

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setClearColor(COLORS.skyMid, 1);
    this.applyQuality();
  }

  applyQuality() {
    const dpr = window.devicePixelRatio || 1;
    const cap = this.settings.quality === 'fast' ? 1.0 : (this.touchMode ? 1.5 : 1.75);
    this.renderer.setPixelRatio(Math.min(dpr, cap));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  setupScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.skyMid);
    this.scene.fog = new THREE.FogExp2(COLORS.fog, 0.0062);

    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.06, 520);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // Gradient dusk sky dome.
    const skyGeo = new THREE.SphereGeometry(410, 24, 14);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(COLORS.skyTop) },
        midColor: { value: new THREE.Color(COLORS.skyMid) },
        horizonColor: { value: new THREE.Color(COLORS.skyHorizon) },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        varying vec3 vWorld;
        void main() {
          vec3 dir = normalize(vWorld);
          float h = dir.y;
          vec3 col = mix(horizonColor, midColor, smoothstep(-0.04, 0.22, h));
          col = mix(col, topColor, smoothstep(0.14, 0.72, h));
          float sun = pow(max(dot(dir, normalize(vec3(-0.52, 0.28, -0.8))), 0.0), 220.0);
          float glow = pow(max(dot(dir, normalize(vec3(-0.52, 0.28, -0.8))), 0.0), 10.0);
          col += vec3(1.0, 0.55, 0.31) * sun * 0.85 + vec3(1.0, 0.34, 0.16) * glow * 0.12;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // A sparse low-poly star field.
    const starCount = 95;
    const starPos = new Float32Array(starCount * 3);
    let seed = 9321;
    const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < starCount; i++) {
      const az = r() * TAU;
      const el = 0.25 + r() * 1.15;
      const rr = 370;
      starPos[i * 3] = Math.cos(az) * Math.cos(el) * rr;
      starPos[i * 3 + 1] = Math.sin(el) * rr;
      starPos[i * 3 + 2] = Math.sin(az) * Math.cos(el) * rr;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xd6f6f1, size: 1.15, sizeAttenuation: true, transparent: true, opacity: 0.55, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    this.hemi = new THREE.HemisphereLight(0xc8e6ef, 0x213543, 2.05);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffdfbd, 2.25);
    this.sun.position.set(-36, 62, -30);
    this.scene.add(this.sun);
    const fill = new THREE.DirectionalLight(0x67d9d1, 0.42);
    fill.position.set(38, 24, 48);
    this.scene.add(fill);
  }

  setupWeapons() {
    this.weaponModels = createWeaponModels();
    this.weaponRoot = new THREE.Group();
    this.weaponRoot.name = 'weapon_root';
    this.camera.add(this.weaponRoot);
    this.weaponRoot.add(this.weaponModels.rifle, this.weaponModels.pistol);
    this.weaponModels.pistol.visible = false;
    this.weaponRoot.position.set(0.37, -0.255, -0.56);
    this.weaponRoot.scale.setScalar(0.76);
  }

  setupDom() {
    this.dom = {
      hud: $('hud'),
      missionCard: $('mission-card'),
      objectiveIndex: $('objective-index'),
      objectiveZone: $('objective-zone'),
      objectiveSwatch: $('objective-swatch'),
      objectiveTitle: $('objective-title'),
      objectiveDesc: $('objective-desc'),
      objectiveDistance: $('objective-distance'),
      objectiveArrow: $('objective-arrow'),
      chips: [...document.querySelectorAll('.inv-chip')],
      compassWrap: $('compass-wrap'),
      compassStrip: $('compass-strip'),
      compassTicks: $('compass-ticks'),
      compassObjective: $('compass-objective'),
      compassBearing: $('compass-bearing'),
      minimapEnemies: $('minimap-enemies'),
      minimapPlayer: $('minimap-player'),
      minimapPickups: [0, 1, 2, 3].map((i) => $(`mm-${i}`)),
      sectorLabel: $('sector-label'),
      killfeed: $('killfeed'),
      toast: $('toast'),
      toastKicker: $('toast-kicker'),
      toastText: $('toast-text'),
      crosshair: $('crosshair'),
      hitmarker: $('hitmarker'),
      rideHud: $('ride-hud'),
      rideSpeed: $('ride-speed-value'),
      rideProgress: $('ride-progress'),
      extractHud: $('extract-hud'),
      extractProgress: $('extract-progress'),
      extractTip: $('extract-tip'),
      healthValue: $('health-value'),
      healthFill: $('health-fill'),
      stanceLabel: $('stance-label'),
      speedLabel: $('speed-label'),
      weaponName: $('weapon-name'),
      weaponSvgRifle: $('weapon-svg-rifle'),
      weaponSvgPistol: $('weapon-svg-pistol'),
      ammoMag: $('ammo-mag'),
      ammoReserve: $('ammo-reserve'),
      reloadHint: $('reload-hint'),
      damageOverlay: $('damage-overlay'),
      pickupFlash: $('pickup-flash'),
      joystickZone: $('joystick-zone'),
      joystickKnob: $('joystick-knob'),
      btnFire: $('btn-fire'),
      btnAds: $('btn-ads'),
      btnCrouch: $('btn-crouch'),
      btnCrouchIcon: $('btn-crouch'),
      pauseBtn: $('btn-pause'),
    };
    this.buildCompass();
    this.buildMinimap();
    document.body.classList.toggle('touch-mode', this.touchMode);
  }

  buildCompass() {
    const ns = 'http://www.w3.org/2000/svg';
    const pxPerDeg = 2.4;
    this.compassPxPerDeg = pxPerDeg;
    const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = -105; d <= 465; d += 15) {
      const nd = normalizeDeg(d);
      const isCardinal = nd % 90 === 0;
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', d * pxPerDeg);
      line.setAttribute('x2', d * pxPerDeg);
      line.setAttribute('y1', isCardinal ? 25 : 31);
      line.setAttribute('y2', 38);
      line.setAttribute('stroke', isCardinal ? '#d8e9e8' : '#607f8b');
      line.setAttribute('stroke-width', isCardinal ? 1.5 : 1);
      this.dom.compassTicks.appendChild(line);
      const label = labels[nd];
      if (label) {
        const text = document.createElementNS(ns, 'text');
        text.setAttribute('x', d * pxPerDeg);
        text.setAttribute('y', 20);
        text.setAttribute('text-anchor', 'middle');
        text.setAttribute('class', `cardinal${nd === 0 ? ' north' : ''}`);
        text.textContent = label;
        this.dom.compassTicks.appendChild(text);
      }
    }
  }

  buildMinimap() {
    const ns = 'http://www.w3.org/2000/svg';
    this.enemyDots = [];
    for (let i = 0; i < 20; i++) {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('r', '2.6');
      c.style.display = 'none';
      this.dom.minimapEnemies.appendChild(c);
      this.enemyDots.push(c);
    }
    OBJECTIVES.forEach((o, i) => {
      const p = this.mapPoint(o.x, o.z);
      const el = this.dom.minimapPickups[i];
      if (el && el.tagName === 'circle') {
        el.setAttribute('cx', p.x.toFixed(1));
        el.setAttribute('cy', p.y.toFixed(1));
      } else if (el) {
        const w = 10, h = 7;
        el.setAttribute('x', (p.x - w / 2).toFixed(1));
        el.setAttribute('y', (p.y - h / 2).toFixed(1));
      }
    });
  }

  setupInput() {
    this.input = {
      keys: new Set(),
      joy: { x: 0, y: 0, pointerId: null },
      look: { id: null, x: 0, y: 0, touch: false },
      fireHeld: false,
      mouseLeft: false,
      mouseRight: false,
      adsHeld: false,
      adsToggle: false,
      jumpQueued: false,
      slideQueued: false,
      reloadQueued: false,
      switchQueued: false,
    };

    // Keyboard
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') {
        if (this.state === 'playing') {
          e.preventDefault();
          this.onPauseRequest?.();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (this.state === 'paused') return;
      if (this.state !== 'playing') return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      this.input.keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'Space') this.input.jumpQueued = true;
      if (e.code === 'KeyC') this.toggleCrouch();
      if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyX') this.input.slideQueued = true;
      if (e.code === 'KeyR') this.input.reloadQueued = true;
      if (e.code === 'KeyQ' || e.code === 'Digit2' || e.code === 'Digit1') {
        if (e.code === 'KeyQ') this.input.switchQueued = true;
        else this.queueSpecificWeapon(e.code === 'Digit2' ? 1 : 0);
      }
    });
    window.addEventListener('keyup', (e) => this.input.keys.delete(e.code));
    window.addEventListener('blur', () => this.clearTransientInput());

    // Mouse look / fire. Drag-look remains available if pointer lock is denied.
    document.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing') return;
      if (document.pointerLockElement === this.canvas) {
        this.applyLook(e.movementX || 0, e.movementY || 0, false);
      }
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.init();
      if (this.state !== 'playing') return;
      if (e.pointerType === 'mouse') {
        if (e.button === 0) {
          this.input.mouseLeft = true;
          this.tryPointerLock();
        } else if (e.button === 2) {
          this.input.mouseRight = true;
        }
        return;
      }
      // Touch drag-to-look.
      this.input.look.id = e.pointerId;
      this.input.look.x = e.clientX;
      this.input.look.y = e.clientY;
      this.input.look.touch = true;
      try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' || this.input.look.id !== e.pointerId) return;
      const dx = e.clientX - this.input.look.x;
      const dy = e.clientY - this.input.look.y;
      this.input.look.x = e.clientX;
      this.input.look.y = e.clientY;
      this.applyLook(dx, dy, true);
    });
    const endLook = (e) => {
      if (this.input.look.id === e.pointerId) this.input.look.id = null;
    };
    this.canvas.addEventListener('pointerup', endLook);
    this.canvas.addEventListener('pointercancel', endLook);
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.input.mouseLeft = false;
      if (e.button === 2) this.input.mouseRight = false;
    });
    window.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing') return;
      if (e.button === 0) this.input.mouseLeft = true;
      if (e.button === 2) this.input.mouseRight = true;
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== this.canvas) {
        this.input.mouseLeft = false;
        this.input.mouseRight = false;
      }
    });

    // Joystick
    const joyZone = this.dom.joystickZone;
    const updateJoy = (e) => {
      const base = $('joystick-base').getBoundingClientRect();
      const cx = base.left + base.width / 2;
      const cy = base.top + base.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const maxR = base.width * 0.39;
      const len = Math.hypot(dx, dy);
      if (len > maxR) { dx = (dx / len) * maxR; dy = (dy / len) * maxR; }
      this.dom.joystickKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      let nx = dx / maxR;
      let ny = -dy / maxR;
      const m = Math.hypot(nx, ny);
      if (m < 0.13) { nx = 0; ny = 0; }
      this.input.joy.x = nx;
      this.input.joy.y = ny;
    };
    joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.sound.init();
      if (this.state !== 'playing' || this.input.joy.pointerId !== null) return;
      this.input.joy.pointerId = e.pointerId;
      joyZone.classList.add('active');
      try { joyZone.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      updateJoy(e);
    });
    joyZone.addEventListener('pointermove', (e) => {
      if (this.input.joy.pointerId !== e.pointerId) return;
      e.preventDefault();
      updateJoy(e);
    });
    const endJoy = (e) => {
      if (this.input.joy.pointerId !== e.pointerId) return;
      this.input.joy.pointerId = null;
      this.input.joy.x = 0;
      this.input.joy.y = 0;
      this.dom.joystickKnob.style.transform = 'translate(0px, 0px)';
      joyZone.classList.remove('active', 'sprinting');
    };
    joyZone.addEventListener('pointerup', endJoy);
    joyZone.addEventListener('pointercancel', endJoy);
    joyZone.addEventListener('lostpointercapture', endJoy);

    // Touch buttons
    const hold = (el, onDown, onUp, onCancel, keepActive = false) => {
      let pid = null;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pid !== null) return;
        this.sound.init();
        pid = e.pointerId;
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
        el.classList.add('active');
        onDown?.(e);
      });
      const release = (e) => {
        if (pid !== e.pointerId) return;
        pid = null;
        if (!keepActive) el.classList.remove('active');
        (onUp || onCancel)?.(e);
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold(this.dom.btnFire, () => { this.input.fireHeld = true; }, () => { this.input.fireHeld = false; });
    hold($('btn-ads'), () => {
      if (this.state !== 'playing') return;
      this.input.adsToggle = !this.input.adsToggle;
      $('btn-ads').classList.toggle('active', this.input.adsToggle);
    }, undefined, undefined, true);
    hold($('btn-reload'), () => { this.input.reloadQueued = true; });
    hold($('btn-jump'), () => { this.input.jumpQueued = true; });
    hold($('btn-crouch'), () => { this.toggleCrouch(); }, undefined, undefined, true);
    hold($('btn-slide'), () => { this.input.slideQueued = true; });
    hold($('btn-switch'), () => { this.input.switchQueued = true; });
    this.dom.pauseBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.state === 'playing') this.onPauseRequest?.();
    });

    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.onPauseRequest?.();
    });
  }

  tryPointerLock() {
    if (!this.pointerLockAllowed || this.touchMode || document.pointerLockElement === this.canvas) return;
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) { /* noop */ }
  }

  releasePointerLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
  }

  applyLook(dx, dy, isTouch) {
    if (this.state !== 'playing' || !this.player.alive) return;
    if (this.player.pipeRide) return;
    const factor = (isTouch ? 0.0038 : 0.00225) * this.settings.sensitivity;
    this.player.yaw -= dx * factor;
    this.player.pitch = clamp(this.player.pitch - dy * factor, -1.22, 1.22);
    // Reflect subtle mouse movement in the weapon sway target.
    this.lookSwayX = clamp((this.lookSwayX || 0) + dx * 0.0007, -0.035, 0.035);
    this.lookSwayY = clamp((this.lookSwayY || 0) + dy * 0.0007, -0.025, 0.025);
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyQuality();
  }

  clearTransientInput() {
    this.input.keys.clear();
    this.input.fireHeld = false;
    this.input.mouseLeft = false;
    this.input.mouseRight = false;
    this.input.adsHeld = false;
    this.input.jumpQueued = false;
    this.input.slideQueued = false;
    this.input.reloadQueued = false;
    this.input.switchQueued = false;
    this.input.joy.x = 0;
    this.input.joy.y = 0;
    this.input.joy.pointerId = null;
    this.input.look.id = null;
    if (this.dom) {
      this.dom.joystickKnob.style.transform = 'translate(0px, 0px)';
      this.dom.joystickZone.classList.remove('active', 'sprinting');
      this.dom.btnFire.classList.remove('active');
    }
  }

  setupEnemiesAndFx() {
    this.pool = [];
    this.raycastTargets = [];
    this.spawnTimers = { north: 0, south: 0 };
    this.spawnScanTimer = 0;

    // Spawn rings, reused for every enemy entry.
    this.spawnFx = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: COLORS.teal, transparent: true, opacity: 0, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.075, 4, 22), mat);
      ring.rotation.x = Math.PI / 2;
      ring.visible = false;
      this.scene.add(ring);
      this.spawnFx.push({ mesh: ring, mat, life: 0, maxLife: 0.55 });
    }

    // Bullet tracers.
    this.tracers = [];
    for (let i = 0; i < 16; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xfff0ad, transparent: true, opacity: 0, depthWrite: false });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      this.scene.add(line);
      this.tracers.push({ line, mat, geo, life: 0, maxLife: 0.085 });
    }

    this.raycaster = new THREE.Raycaster();
    this.raycaster.near = 0.05;
  }

  resetRoundState() {
    this.objectiveIndex = 0;
    this.extractionProgress = 0;
    this.damageFlash = 0;
    this.enemyPoolCursor = 0;
    this.stats = {
      elapsed: 0,
      kills: 0,
      headshots: 0,
      shots: 0,
      hits: 0,
      damageTaken: 0,
      score: 0,
      rides: 0,
      maxRideSpeed: 0,
    };
    this.flags = { sprintTipShown: false, fallTipShown: false, emptyTipShown: false, noAmmoTipShown: false };
    this.checkpoints = this.world.checkpoints;
    for (const cp of this.checkpoints) cp.collected = false;
    this.input.adsToggle = false;
    $('btn-ads')?.classList.remove('active');
  }

  resetPlayer(silent = false) {
    this.player = {
      pos: new THREE.Vector3(START_X, TOP_Y, START_Z),
      vel: new THREE.Vector3(),
      yaw: Math.PI,
      pitch: -0.035,
      roll: 0,
      onGround: true,
      health: 100,
      alive: true,
      crouching: false,
      sliding: false,
      slideTimer: 0,
      slideSpeed: 0,
      slideDirX: 0,
      slideDirZ: 1,
      sprinting: false,
      sprintCharge: 0,
      pipeRide: false,
      rideDir: 1,
      rideEntrySpeed: 11,
      rideVX: 0,
      rideCurrentSpeed: 0,
      walkPhase: 0,
      eyeHeight: 1.64,
      landingDip: 0,
      damageShake: 0,
      damageRoll: 0,
      bobAmp: 0,
      wasSliding: false,
      lastGroundY: TOP_Y,
      rescueTimer: 0,
    };

    this.weaponIndex = 0;
    this.mag = WEAPONS.map((w) => w.mag);
    this.reserve = WEAPONS.map((w) => w.reserve);
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.reloadDuration = 0;
    this.reloadStage = 0;
    this.switchTimer = 0;
    this.switchPending = -1;
    this.switchApplied = true;
    this.adsFactor = 0;
    this.adsActive = false;
    this.flashTimer = 0;
    this.flashRoll = 0;
    this.weaponKick = 0;
    this.kickPitch = 0;
    this.kickYaw = 0;
    this.bloom = 0;
    this.lookSwayX = 0;
    this.lookSwayY = 0;
    this.currentSpread = 0.02;
    if (!silent) this.updateWeaponVisibility();
  }

  startRound() {
    this.sound.init();
    this.clearTransientInput();
    this.releasePointerLock();
    this.resetPlayer();
    this.resetRoundState();
    this.clearEnemies();
    this.spawnFx.forEach((f) => { f.life = 0; f.mesh.visible = false; });
    this.tracers.forEach((t) => { t.life = 0; t.line.visible = false; });
    this.state = 'playing';
    this.weaponRoot.visible = true;
    this.camera.fov = this.touchMode ? 76 : 72;
    this.camera.updateProjectionMatrix();
    this.player.yaw = Math.PI;
    this.spawnInitialEnemies();
    this.updateObjectiveHud(true);
    this.updateWeaponVisibility();
    this.updateCheckpointVisuals(0, true);
    this.updateCamera(0.016);
    this.sound.startAmbience();
    this.showToast('OPERATION START', 'CP-01에서 돈가방을 회수하세요', '', 2500);
    document.body.classList.add('playing');
    document.body.classList.remove('ads', 'riding');
  }

  setTitleMode() {
    this.state = 'title';
    this.releasePointerLock();
    this.sound.stopAmbience();
    this.weaponRoot.visible = false;
    document.body.classList.add('title-mode');
    document.body.classList.remove('ads', 'riding', 'low-health', 'playing');
    this.camera.fov = 64;
    this.camera.updateProjectionMatrix();
    this.camera.rotation.set(0, 0, 0);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.clearTransientInput();
    this.releasePointerLock();
    this.sound.stopAmbience();
    document.body.classList.remove('ads', 'riding');
    $('btn-ads')?.classList.remove('active');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.clearTransientInput();
    this.lastFrame = performance.now();
    this.sound.startAmbience();
  }

  toggleCrouch() {
    if (this.state !== 'playing' || !this.player.alive || this.player.pipeRide) return;
    const p = this.player;
    if (p.sliding) {
      this.endSlide(false);
      p.crouching = false;
    } else {
      p.crouching = !p.crouching;
      if (p.crouching) { p.sprinting = false; p.sprintCharge = 0; }
    }
    this.dom.btnCrouch.classList.toggle('active', p.crouching);
  }

  queueSpecificWeapon(idx) {
    if (this.state !== 'playing') return;
    if (idx !== this.weaponIndex) this.input.switchQueued = true;
  }

  // =====================================================================
  //  PLAYER MOVEMENT / PIPELINE RIDE / CAMERA
  // =====================================================================
  groundHeightAt(x, z) {
    const az = Math.abs(z);
    if (az >= CLIFF_Z) return TOP_Y;
    if (az <= PIPE_HALF && Math.abs(x) <= PIPE_X) return pipeYAt(z);
    return CANYON_Y;
  }

  getPlayerHeight() {
    const p = this.player;
    return p.sliding ? 0.92 : p.crouching ? 1.18 : 1.76;
  }

  collidesAt(x, z, radius, feetY, height) {
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      if (feetY + 0.2 >= s.maxY || feetY + height <= s.minY + 0.05) continue;
      const cx = clamp(x, s.minX, s.maxX);
      const cz = clamp(z, s.minZ, s.maxZ);
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  pointInSolid(x, z, radius = 0.5) {
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      const cx = clamp(x, s.minX, s.maxX);
      const cz = clamp(z, s.minZ, s.maxZ);
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  tryMoveEnemy(e, dx, dz) {
    const minZ = e.zone === 'north' ? -84.5 : 26.2;
    const maxZ = e.zone === 'north' ? -26.2 : 84.5;
    const limX = BOUND_X - 0.3;
    const nx = clamp(e.x + dx, -limX, limX);
    const nz = clamp(e.z + dz, minZ, maxZ);
    if (!this.collidesAt(nx, nz, e.radius, TOP_Y, 1.75)) { e.x = nx; e.z = nz; return true; }
    if (!this.collidesAt(nx, e.z, e.radius, TOP_Y, 1.75) && Math.abs(dx) > 0.0001) { e.x = nx; return true; }
    if (!this.collidesAt(e.x, nz, e.radius, TOP_Y, 1.75) && Math.abs(dz) > 0.0001) { e.z = nz; return true; }
    return false;
  }

  endSlide(jumped = false) {
    const p = this.player;
    p.sliding = false;
    p.slideTimer = 0;
    p.roll = 0;
    if (!jumped) p.crouching = false;
    this.dom.btnCrouch.classList.toggle('active', p.crouching);
  }

  startPipeRide(dir) {
    const p = this.player;
    p.pipeRide = true;
    p.rideDir = dir;
    p.rideEntrySpeed = Math.max(11.4, Math.hypot(p.vel.x, p.vel.z));
    p.rideVX = p.vel.x * 0.28;
    p.rideCurrentSpeed = p.rideEntrySpeed;
    p.sliding = true;
    p.crouching = false;
    p.sprinting = false;
    p.sprintCharge = 0;
    p.slideTimer = 1.6;
    p.onGround = true;
    p.pos.y = pipeYAt(p.pos.z);
    p.vel.set(p.rideVX, 0, dir * p.rideEntrySpeed);
    this.stats.rides++;
    this.input.adsToggle = false;
    this.input.adsHeld = false;
    this.input.mouseRight = false;
    this.adsActive = false;
    this.input.slideQueued = false;
    $('btn-ads')?.classList.remove('active');
    this.dom.btnCrouch.classList.remove('active');
    this.dom.joystickZone.classList.remove('sprinting');
    document.body.classList.add('riding');
    this.sound.pipeStart();
    this.flashPickup('#38e4da', 0.42);
    this.showToast('SKATE PIPELINE', '활강 시작 · JUMP로 공중 런치', '', 1500);
    this.haptic(18);
  }

  launchFromPipe(manual = false) {
    const p = this.player;
    if (!p.pipeRide) return;
    const dir = p.rideDir;
    const speed = Math.max(p.rideCurrentSpeed, 12);
    p.pipeRide = false;
    p.sliding = false;
    p.slideTimer = 0;
    p.roll = 0;
    p.rideCurrentSpeed = 0;
    p.onGround = false;
    p.crouching = false;
    this.dom.btnCrouch.classList.remove('active');
    if (manual) {
      p.pos.y += 0.12;
      p.vel.set(p.rideVX * 0.45, Math.max(7.0, speed * 0.4), dir * speed * 0.72);
      this.showToast('AIR LAUNCH', '파이프라인 공중 런치!', '', 1150);
    } else {
      p.pos.z = dir * (PIPE_HALF + 0.08);
      p.pos.y = TOP_Y + 0.2;
      p.vel.set(p.rideVX * 0.18, Math.max(11.0, speed * 0.36), dir * speed * 0.88);
      this.showToast('AIRBORNE', '파이프라인 런치! 반대편 착지', 'good', 1400);
      this.flashPickup('#ffd05a', 0.3);
    }
    p.yaw = dir > 0 ? Math.PI : 0;
    p.pitch = Math.max(p.pitch, -0.035);
    p.vel.x = Math.max(-7, Math.min(7, p.vel.x));
    this.sound.pipeLaunch();
    this.haptic(24);
    document.body.classList.remove('riding');
    this.dom.rideHud.classList.add('hidden');
  }

  updatePipeRide(dt) {
    const p = this.player;
    const dir = p.rideDir;
    const zClamped = clamp(p.pos.z, -PIPE_HALF, PIPE_HALF);
    const y = pipeYAt(zClamped);
    const speed = Math.min(38, Math.sqrt(Math.max(1, p.rideEntrySpeed * p.rideEntrySpeed + 2 * 16 * (TOP_Y - CANYON_Y) + 2 * 16 * (TOP_Y - y))));
    p.rideCurrentSpeed = speed;
    p.walkPhase += dt * (5 + speed * 0.2);
    p.rideVX *= Math.exp(-1.35 * dt);
    p.pos.x = clamp(p.pos.x + p.rideVX * dt, -PIPE_X + 1.2, PIPE_X - 1.2);
    p.pos.z += dir * speed * dt;
    p.pos.y = pipeYAt(clamp(p.pos.z, -PIPE_HALF, PIPE_HALF));
    p.vel.set(p.rideVX, 0, dir * speed);
    const targetYaw = dir > 0 ? Math.PI : 0;
    p.yaw += angleDelta(p.yaw, targetYaw) * (1 - Math.exp(-5.0 * dt));
    p.pitch = damp(p.pitch, -0.055, 5.5, dt);
    p.roll = Math.sin(clamp(p.pos.z / PIPE_HALF, -1, 1) * Math.PI * 0.86) * dir * 0.19;
    p.eyeHeight = damp(p.eyeHeight, 0.62, 16, dt);
    const kmh = speed * 3.6;
    if (kmh > this.stats.maxRideSpeed) this.stats.maxRideSpeed = kmh;
    this.pipeRideT = clamp((dir * p.pos.z + PIPE_HALF) / (2 * PIPE_HALF), 0, 1);
    if (dir * p.pos.z >= PIPE_HALF + 0.22 || Math.abs(p.pos.z) >= PIPE_HALF + 0.02) {
      this.launchFromPipe(false);
    }
  }

  updateMovement(dt) {
    const p = this.player;
    const input = this.input;
    if (!p.alive) return;

    // Read movement vector from keyboard or virtual stick.
    let ix = input.joy.x;
    let iy = input.joy.y;
    let mag = Math.min(1, Math.hypot(ix, iy));
    if (mag < 0.13) { ix = 0; iy = 0; mag = 0; }
    const kx = (input.keys.has('KeyD') || input.keys.has('ArrowRight') ? 1 : 0) - (input.keys.has('KeyA') || input.keys.has('ArrowLeft') ? 1 : 0);
    const ky = (input.keys.has('KeyW') || input.keys.has('ArrowUp') ? 1 : 0) - (input.keys.has('KeyS') || input.keys.has('ArrowDown') ? 1 : 0);
    const km = Math.hypot(kx, ky);
    if (km > 0) { ix = kx / km; iy = ky / km; mag = 1; }

    const sy = Math.sin(p.yaw);
    const cy = Math.cos(p.yaw);
    const fwdX = -sy, fwdZ = -cy;
    const rightX = cy, rightZ = -sy;
    const desiredX = fwdX * iy + rightX * ix;
    const desiredZ = fwdZ * iy + rightZ * ix;

    // Jump queue (also performs the mid-pipe launch).
    if (input.jumpQueued) {
      input.jumpQueued = false;
      if (p.pipeRide) {
        this.launchFromPipe(true);
        return;
      }
      if (p.onGround) {
        if (p.sliding) this.endSlide(true);
        p.crouching = false;
        p.sprinting = false;
        p.sprintCharge = 0;
        this.dom.btnCrouch.classList.remove('active');
        p.onGround = false;
        p.vel.y = 8.35;
        p.pos.y += 0.035;
        this.sound.jump();
      }
    }

    // Slide queue.
    if (input.slideQueued) {
      input.slideQueued = false;
      if (!p.pipeRide && !p.sliding && p.onGround) {
        let dx = desiredX, dz = desiredZ;
        if (Math.hypot(dx, dz) < 0.15) { dx = fwdX; dz = fwdZ; }
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl; dz /= dl;
        p.sliding = true;
        p.crouching = false;
        p.sprinting = false;
        p.sprintCharge = 0;
        p.slideTimer = 0.98;
        p.slideDirX = dx;
        p.slideDirZ = dz;
        p.slideSpeed = Math.max(10.6, Math.hypot(p.vel.x, p.vel.z) * 1.12);
        p.vel.x = dx * p.slideSpeed;
        p.vel.z = dz * p.slideSpeed;
        this.input.adsToggle = false;
        this.input.adsHeld = false;
        this.input.mouseRight = false;
        this.adsActive = false;
        $('btn-ads')?.classList.remove('active');
        this.dom.btnCrouch.classList.remove('active');
        this.dom.joystickZone.classList.remove('sprinting');
        this.sound.slide();
      }
    }

    if (p.pipeRide) {
      this.updatePipeRide(dt);
      return;
    }

    // Sprinting: hold Shift (desktop) or push the virtual stick almost fully forward.
    const adsHeld = input.mouseRight || input.adsHeld || input.adsToggle;
    const sprintKey = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
    const wantSprint = iy > 0.25 && !adsHeld && !p.crouching && !p.sliding && (sprintKey || (this.touchMode && iy > 0.8 && mag > 0.86 && Math.abs(ix) < 0.6));
    if (wantSprint) {
      p.sprintCharge += dt;
      if (p.sprintCharge > (this.touchMode ? 0.17 : 0.08)) p.sprinting = true;
    } else {
      p.sprintCharge = 0;
      p.sprinting = false;
    }
    if (p.sprinting && !this.flags.sprintTipShown) {
      this.flags.sprintTipShown = true;
      this.showToast('SPRINT', '전력질주 중 · 이제 SLIDE로 파이프 진입', '', 1250);
    }
    this.dom.joystickZone.classList.toggle('sprinting', p.sprinting && p.onGround);

    const height = this.getPlayerHeight();
    const radius = 0.42;

    if (p.sliding) {
      p.slideTimer -= dt;
      if (p.slideTimer <= 0 && p.onGround) {
        this.endSlide(false);
      } else {
        const sp = Math.hypot(p.vel.x, p.vel.z);
        const minSp = p.onGround ? 5.8 : 6.5;
        const ns = Math.max(minSp, sp - (p.onGround ? 3.4 : 0.8) * dt);
        let vx = sp > 0.01 ? (p.vel.x / sp) * ns : p.slideDirX * ns;
        let vz = sp > 0.01 ? (p.vel.z / sp) * ns : p.slideDirZ * ns;
        if (mag > 0.18) {
          vx += desiredX * 2.0 * dt;
          vz += desiredZ * 2.0 * dt;
          const l = Math.hypot(vx, vz) || 1;
          vx = (vx / l) * ns;
          vz = (vz / l) * ns;
        }
        p.vel.x = vx;
        p.vel.z = vz;
        p.slideSpeed = ns;
      }
    } else {
      let maxSpeed = 5.35;
      if (p.sprinting) maxSpeed = 8.35;
      else if (p.crouching) maxSpeed = 3.15;
      else if (adsHeld) maxSpeed = 3.85;
      const analog = 0.58 + 0.42 * mag;
      const tx = desiredX * maxSpeed * analog;
      const tz = desiredZ * maxSpeed * analog;
      const accel = p.onGround ? (p.sprinting ? 45 : 36) : 10.5;
      if (mag > 0.05) {
        p.vel.x = moveToward(p.vel.x, tx, accel * dt);
        p.vel.z = moveToward(p.vel.z, tz, accel * dt);
      } else {
        const fr = p.onGround ? 31 : 3.8;
        p.vel.x = moveToward(p.vel.x, 0, fr * dt);
        p.vel.z = moveToward(p.vel.z, 0, fr * dt);
      }
    }

    // Horizontal collision + world bounds.
    const nx = clamp(p.pos.x + p.vel.x * dt, -BOUND_X, BOUND_X);
    if (!this.collidesAt(nx, p.pos.z, radius, p.pos.y, height)) p.pos.x = nx;
    else p.vel.x = 0;
    const nz = clamp(p.pos.z + p.vel.z * dt, -BOUND_Z, BOUND_Z);
    if (!this.collidesAt(p.pos.x, nz, radius, p.pos.y, height)) p.pos.z = nz;
    else p.vel.z = 0;

    // Sliding into the half-pipe arms the automatic skate-pipeline ride.
    if (p.sliding && Math.abs(p.pos.z) < PIPE_HALF - 0.18 && Math.abs(p.pos.x) < PIPE_X - 0.8) {
      const dir = p.pos.z < 0 ? 1 : -1;
      if (dir * p.vel.z > 2.2) {
        this.startPipeRide(dir);
        return;
      }
    }

    // Vertical motion, snapping and impact-free landing.
    const ground = this.groundHeightAt(p.pos.x, p.pos.z);
    if (p.onGround) {
      if (p.pos.y - ground > 0.85) {
        p.onGround = false;
        p.vel.y -= GRAVITY * dt;
        p.pos.y += p.vel.y * dt;
      } else {
        p.pos.y = ground;
        p.vel.y = 0;
      }
    } else {
      p.vel.y -= GRAVITY * dt;
      p.pos.y += p.vel.y * dt;
      if (p.pos.y <= ground && p.vel.y <= 0) {
        const impact = Math.abs(p.vel.y);
        p.pos.y = ground;
        p.vel.y = 0;
        p.onGround = true;
        p.landingDip = Math.min(0.25, Math.max(p.landingDip, impact * 0.011));
        p.damageShake = Math.max(p.damageShake, Math.min(0.3, impact * 0.014));
        this.sound.land(clamp(impact / 13, 0.45, 1.8));
        if (impact < 12.5) { p.sprinting = false; p.sprintCharge = 0; }
      }
    }

    // Ground footsteps and bob phase.
    const sp = Math.hypot(p.vel.x, p.vel.z);
    if (p.onGround && !p.sliding && sp > 0.45) {
      p.walkPhase += dt * sp * 1.6;
      p.stepAcc = (p.stepAcc || 0) + sp * dt;
      if (p.stepAcc > 2.15) { p.stepAcc = 0; this.sound.step(); }
    }

    // Helpful nudge just before the lip when sprinting toward the pipeline.
    this.pipeHintCooldown = Math.max(0, (this.pipeHintCooldown || 0) - dt);
    if (!p.sliding && p.onGround && this.pipeHintCooldown <= 0 && Math.abs(p.pos.z) > PIPE_HALF + 0.2 && Math.abs(p.pos.z) < PIPE_HALF + 4.6) {
      const towardPipe = (p.pos.z < 0 && p.vel.z > 3.5) || (p.pos.z > 0 && p.vel.z < -3.5);
      if (towardPipe && (p.sprinting || sp > 6.0)) {
        this.pipeHintCooldown = 7;
        this.showToast('PIPELINE AHEAD', '지금 SLIDE! 파이프로 뛰어드세요', 'warn', 1200);
      }
    }
  }

  updateCamera(dt) {
    const p = this.player;
    p.landingDip = damp(p.landingDip, 0, 12, dt);
    p.damageShake = damp(p.damageShake, 0, 8.5, dt);
    p.damageRoll = damp(p.damageRoll, 0, 8, dt);
    this.kickPitch = damp(this.kickPitch, 0, 13, dt);
    this.kickYaw = damp(this.kickYaw, 0, 13, dt);
    this.lookSwayX = damp(this.lookSwayX || 0, 0, 10, dt);
    this.lookSwayY = damp(this.lookSwayY || 0, 0, 10, dt);

    const targetEye = p.pipeRide ? 0.62 : p.sliding ? 0.56 : p.crouching ? 1.04 : 1.66;
    p.eyeHeight = damp(p.eyeHeight, targetEye, 15, dt);
    const speed = Math.hypot(p.vel.x, p.vel.z);
    const moveNorm = clamp(speed / 8.35, 0, 1);
    const wantBob = p.onGround && !p.sliding && !p.pipeRide ? moveNorm : 0;
    p.bobAmp = damp(p.bobAmp, wantBob, 9, dt);
    const bobY = Math.sin(p.walkPhase * 2) * 0.024 * p.bobAmp;
    const bobX = Math.cos(p.walkPhase) * 0.018 * p.bobAmp;

    let roll = p.roll + p.damageRoll + this.lookSwayX * 0.35;
    if (!p.pipeRide) roll += -this.input.joy.x * 0.011;
    const sh = p.damageShake;
    const shX = Math.sin(this.time * 73) * 0.045 * sh;
    const shY = Math.cos(this.time * 87) * 0.038 * sh;
    const shR = Math.sin(this.time * 61) * 0.028 * sh;
    const strafeX = Math.cos(p.yaw) * bobX;
    const strafeZ = -Math.sin(p.yaw) * bobX;

    this.camera.position.set(
      p.pos.x + strafeX + shX,
      p.pos.y + p.eyeHeight + bobY - p.landingDip + shY,
      p.pos.z + strafeZ
    );
    this.camera.rotation.set(p.pitch + this.kickPitch + shY * 0.25, p.yaw + this.kickYaw, roll + shR);

    let targetFov = this.touchMode ? 76 : 72;
    if (p.pipeRide) targetFov = 84 + clamp((p.rideCurrentSpeed - 12) / 20, 0, 1) * 6;
    else if (this.adsActive) targetFov = 55;
    else if (p.sprinting) targetFov = (this.touchMode ? 76 : 72) + 4;
    if (p.sliding) targetFov += 3;
    this.camera.fov = damp(this.camera.fov, targetFov, p.pipeRide ? 6 : 11, dt);
    this.camera.updateProjectionMatrix();
  }

  // =====================================================================
  //  WEAPONS / SHOOTING
  // =====================================================================
  updateWeaponVisibility() {
    const idx = this.weaponIndex;
    const w = WEAPONS[idx];
    this.weaponModels.rifle.visible = idx === 0;
    this.weaponModels.pistol.visible = idx === 1;
    this.weaponModels.rifleMuzzle.visible = false;
    this.weaponModels.pistolMuzzle.visible = false;
    if (this.dom) {
      this.dom.weaponName.textContent = w.name;
      this.dom.weaponSvgRifle.classList.toggle('hidden', idx !== 0);
      this.dom.weaponSvgPistol.classList.toggle('hidden', idx !== 1);
    }
  }

  startReload() {
    const p = this.player;
    if (this.state !== 'playing' || !p.alive || p.pipeRide) return;
    const w = WEAPONS[this.weaponIndex];
    const idx = this.weaponIndex;
    if (this.reloadTimer > 0 || this.switchTimer > 0) return;
    if (this.mag[idx] >= w.mag) return;
    if (this.reserve[idx] <= 0) {
      if (!this.flags.noAmmoTipShown) {
        this.flags.noAmmoTipShown = true;
        this.showToast('OUT OF AMMO', '예비 탄약 없음 · 체크포인트에서 보급됩니다', 'warn', 1600);
      }
      this.sound.dry();
      return;
    }
    this.input.adsToggle = false;
    this.input.adsHeld = false;
    this.input.mouseRight = false;
    $('btn-ads')?.classList.remove('active');
    this.reloadDuration = w.reloadTime;
    this.reloadTimer = w.reloadTime;
    this.reloadStage = 0;
    this.dom.reloadHint.classList.remove('hidden');
    this.sound.reload(0);
  }

  startSwitchWeapon() {
    const p = this.player;
    if (this.state !== 'playing' || !p.alive || p.pipeRide || this.switchTimer > 0) return;
    if (this.reloadTimer > 0) {
      this.reloadTimer = 0;
      this.reloadDuration = 0;
      this.dom.reloadHint.classList.add('hidden');
    }
    this.switchPending = 1 - this.weaponIndex;
    this.switchTimer = 0.52;
    this.switchApplied = false;
    this.input.adsToggle = false;
    this.input.adsHeld = false;
    this.input.mouseRight = false;
    $('btn-ads')?.classList.remove('active');
    this.adsActive = false;
    this.sound.reload(0);
  }

  applyPendingWeapon() {
    if (this.switchPending < 0) return;
    this.weaponIndex = this.switchPending;
    this.switchPending = -1;
    this.switchApplied = true;
    this.flashTimer = 0;
    this.updateWeaponVisibility();
    this.sound.reload(1);
  }

  updateWeaponVisual(dt) {
    const p = this.player;
    const idx = this.weaponIndex;
    const isRifle = idx === 0;
    const w = WEAPONS[idx];
    const showWeapon = !p.pipeRide;
    this.weaponRoot.visible = showWeapon;
    this.weaponModels.rifle.visible = idx === 0;
    this.weaponModels.pistol.visible = idx === 1;

    const a = this.adsFactor;
    const hipX = isRifle ? 0.37 : 0.335;
    const hipY = isRifle ? -0.255 : -0.245;
    const hipZ = isRifle ? -0.56 : -0.52;
    const adsX = 0;
    const adsY = isRifle ? -0.1543 : -0.0752;
    const adsZ = isRifle ? -0.37 : -0.345;
    let x = lerp(hipX, adsX, a);
    let y = lerp(hipY, adsY, a);
    let z = lerp(hipZ, adsZ, a);
    let rx = 0, ry = 0, rz = 0;

    const bobK = (1 - a * 0.82) * p.bobAmp;
    x += Math.cos(p.walkPhase) * 0.015 * bobK;
    y += Math.abs(Math.sin(p.walkPhase)) * 0.012 * bobK;
    x -= this.lookSwayX * 0.55;
    y += this.lookSwayY * 0.42;
    y += Math.sin(this.time * 1.7) * 0.0022 * (0.25 + a * 0.75);

    if (p.sprinting) { y -= 0.065; rx -= 0.14; ry += 0.38; rz -= 0.07; }
    if (p.sliding) { y -= 0.032; rx -= 0.045; rz += 0.085; }
    if (p.crouching) { y -= 0.012; }

    z += this.weaponKick * (isRifle ? 0.078 : 0.056);
    rx += this.weaponKick * (isRifle ? 0.085 : 0.13);
    y += this.weaponKick * 0.011;

    if (this.reloadTimer > 0) {
      const t = clamp(1 - this.reloadTimer / Math.max(0.01, this.reloadDuration), 0, 1);
      const arc = Math.sin(t * Math.PI);
      y -= 0.185 * arc;
      x -= 0.025 * arc;
      rx -= 0.56 * arc;
      rz += 0.34 * arc;
    }
    if (this.switchTimer > 0) {
      const t = clamp(1 - this.switchTimer / 0.52, 0, 1);
      const arc = Math.sin(t * Math.PI);
      y -= 0.37 * arc;
      rx -= 0.34 * arc;
      x += 0.075 * arc;
    }

    this.weaponRoot.position.set(x, y, z);
    this.weaponRoot.rotation.set(rx, ry, rz);

    // Muzzle flash lives on whichever gun is up.
    const rMuzzle = this.weaponModels.rifleMuzzle;
    const pMuzzle = this.weaponModels.pistolMuzzle;
    const activeMuzzle = isRifle ? rMuzzle : pMuzzle;
    const inactiveMuzzle = isRifle ? pMuzzle : rMuzzle;
    inactiveMuzzle.visible = false;
    if (this.flashTimer > 0 && showWeapon) {
      activeMuzzle.visible = true;
      activeMuzzle.rotation.z = this.flashRoll;
      const sc = 0.75 + this.flashTimer * 7.5;
      activeMuzzle.scale.set(sc, sc, sc);
    } else {
      activeMuzzle.visible = false;
    }
    this._activeMuzzle = activeMuzzle;
  }

  updateCombat(dt) {
    const p = this.player;
    const input = this.input;
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.flashTimer = Math.max(0, this.flashTimer - dt);
    this.weaponKick = damp(this.weaponKick, 0, 16, dt);
    this.bloom = damp(this.bloom, 0, 7.5, dt);

    if (this.switchTimer > 0) {
      const before = this.switchTimer;
      this.switchTimer = Math.max(0, this.switchTimer - dt);
      if (!this.switchApplied && before > 0.25 && this.switchTimer <= 0.25) this.applyPendingWeapon();
      if (this.switchTimer <= 0 && !this.switchApplied) this.applyPendingWeapon();
    }

    if (this.reloadTimer > 0) {
      this.reloadTimer = Math.max(0, this.reloadTimer - dt);
      const half = this.reloadDuration * 0.44;
      if (this.reloadStage === 0 && this.reloadTimer <= half) {
        this.reloadStage = 1;
        this.sound.reload(1);
      }
      if (this.reloadTimer <= 0) {
        const w = WEAPONS[this.weaponIndex];
        const need = w.mag - this.mag[this.weaponIndex];
        const take = Math.min(need, this.reserve[this.weaponIndex]);
        this.mag[this.weaponIndex] += take;
        this.reserve[this.weaponIndex] -= take;
        this.reloadTimer = 0;
        this.reloadDuration = 0;
        this.dom.reloadHint.classList.add('hidden');
      }
    }

    const wantAds = p.alive && !p.pipeRide && !p.sliding && !p.sprinting && this.switchTimer <= 0 && this.reloadTimer <= 0 && (input.mouseRight || input.adsHeld || input.adsToggle);
    this.adsActive = !!wantAds;
    this.adsFactor = damp(this.adsFactor, this.adsActive ? 1 : 0, 14, dt);
    document.body.classList.toggle('ads', this.adsActive);

    // Action queues (only when not riding).
    if (!p.pipeRide) {
      if (input.switchQueued) { input.switchQueued = false; this.startSwitchWeapon(); }
      if (input.reloadQueued) { input.reloadQueued = false; this.startReload(); }
    } else {
      input.switchQueued = false;
      input.reloadQueued = false;
    }

    this.updateWeaponVisual(dt);
    this.camera.updateMatrixWorld(true);
    this.weaponRoot.updateMatrixWorld(true);

    const w = WEAPONS[this.weaponIndex];
    const idx = this.weaponIndex;
    const wantFire = p.alive && (input.mouseLeft || input.fireHeld);
    const canFire = wantFire && this.fireCooldown <= 0 && this.reloadTimer <= 0 && this.switchTimer <= 0 && !p.pipeRide && !p.sprinting;
    if (canFire) {
      if (this.mag[idx] <= 0) {
        if (this.reserve[idx] > 0) {
          this.startReload();
        } else {
          this.fireCooldown = 0.28;
          this.sound.dry();
          if (!this.flags.noAmmoTipShown) {
            this.flags.noAmmoTipShown = true;
            this.showToast('OUT OF AMMO', '예비 탄약 없음 · 체크포인트에서 보급됩니다', 'warn', 1600);
          }
        }
      } else {
        this.fireShot(w);
      }
    }

    // Update spread even while not firing so the reticle breathes with movement.
    const moving = clamp(Math.hypot(p.vel.x, p.vel.z) / 8.35, 0, 1);
    let spread = this.adsActive ? w.spreadAds : w.spreadHip;
    if (!p.onGround) spread *= 2.2;
    if (p.crouching) spread *= 0.78;
    if (p.sliding) spread *= 1.8;
    spread += moving * 0.0045 + this.bloom;
    this.currentSpread = spread;
    this.updateTracers(dt);
  }

  fireShot(w) {
    const idx = this.weaponIndex;
    const p = this.player;
    this.mag[idx]--;
    this.stats.shots++;
    this.fireCooldown = 1 / w.fireRate;
    this.flashTimer = 0.055;
    this.flashRoll = Math.random() * TAU;
    this.sound.shoot(w.id, this.adsActive);

    const origin = this.camera.position.clone();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();

    const moving = clamp(Math.hypot(p.vel.x, p.vel.z) / 8.35, 0, 1);
    let spread = this.adsActive ? w.spreadAds : w.spreadHip;
    if (!p.onGround) spread *= 2.2;
    if (p.crouching) spread *= 0.78;
    if (p.sliding) spread *= 1.8;
    spread += moving * 0.0045 + this.bloom;
    const ang = Math.random() * TAU;
    const rad = Math.sqrt(Math.random()) * spread;
    const dir = forward.clone().addScaledVector(right, Math.cos(ang) * rad).addScaledVector(up, Math.sin(ang) * rad).normalize();

    // Nearest static hit.
    let wallDist = w.range;
    this._ray.set(origin, dir);
    for (let i = 0; i < this.solidBoxes.length; i++) {
      const hit = this._ray.intersectBox(this.solidBoxes[i], this._tmpV1);
      if (hit) {
        const d = origin.distanceTo(hit);
        if (d < wallDist) wallDist = d;
      }
    }

    // Enemy hit test (blocked by closer world geometry).
    this.raycaster.set(origin, dir);
    this.raycaster.far = wallDist + 0.04;
    let enemyHit = null;
    if (this.raycastTargets.length) {
      const hits = this.raycaster.intersectObjects(this.raycastTargets, false);
      if (hits.length && hits[0].distance < wallDist + 0.035) {
        enemyHit = hits[0];
      }
    }

    let endPoint;
    if (enemyHit) {
      endPoint = enemyHit.point.clone();
      const mesh = enemyHit.object;
      const enemy = mesh.userData.enemy;
      const part = mesh.userData.part || 'body';
      if (enemy && enemy.active && !enemy.dead) {
        this.stats.hits++;
        this.hitEnemy(enemy, w.damage, part, w.headMult);
      }
    } else {
      endPoint = origin.clone().addScaledVector(dir, wallDist);
    }

    // Tracer from the actual 3D muzzle.
    const muzzle = this._activeMuzzle || this.weaponModels.rifleMuzzle;
    const start = muzzle.getWorldPosition(new THREE.Vector3());
    this.spawnTracer(start, endPoint, 0xffefae, 0.085);

    // Camera recoil and crosshair bloom.
    const rec = w.recoil * (this.adsActive ? 0.68 : 1);
    this.kickPitch = Math.min(0.075, this.kickPitch + rec);
    this.kickYaw += rand(-0.5, 0.5) * rec;
    this.weaponKick = Math.min(1.1, this.weaponKick + w.kickBack * 6.8);
    this.bloom = Math.min(0.034, this.bloom + (w.id === 'rifle' ? 0.0058 : 0.0085));
    p.damageShake = Math.min(1, p.damageShake + (this.adsActive ? 0.045 : 0.085));

    if (this.mag[idx] <= 0) {
      if (this.reserve[idx] > 0) this.startReload();
      else if (!this.flags.noAmmoTipShown) {
        this.flags.noAmmoTipShown = true;
        this.showToast('OUT OF AMMO', '예비 탄약 없음 · 체크포인트에서 보급됩니다', 'warn', 1500);
      }
    }
  }

  spawnTracer(from, to, color = 0xffefae, life = 0.085) {
    let tr = this.tracers.find((t) => t.life <= 0);
    if (!tr) tr = this.tracers[0];
    const pos = tr.geo.attributes.position;
    pos.setXYZ(0, from.x, from.y, from.z);
    pos.setXYZ(1, to.x, to.y, to.z);
    pos.needsUpdate = true;
    tr.mat.color.setHex(color);
    tr.mat.opacity = 0.92;
    tr.maxLife = life;
    tr.life = life;
    tr.line.visible = true;
  }

  updateTracers(dt) {
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (tr.life <= 0) continue;
      tr.life -= dt;
      if (tr.life <= 0) { tr.line.visible = false; tr.mat.opacity = 0; }
      else tr.mat.opacity = clamp(tr.life / tr.maxLife, 0, 1) * 0.92;
    }
  }

  triggerSpawnFx(x, z, color = COLORS.teal) {
    let fx = this.spawnFx.find((f) => f.life <= 0);
    if (!fx) fx = this.spawnFx[0];
    fx.life = fx.maxLife;
    fx.mat.color.setHex(color);
    fx.mat.opacity = 0.8;
    fx.mesh.position.set(x, TOP_Y + 0.22, z);
    fx.mesh.scale.set(1, 1, 1);
    fx.mesh.visible = true;
  }

  updateSpawnFx(dt) {
    for (let i = 0; i < this.spawnFx.length; i++) {
      const fx = this.spawnFx[i];
      if (fx.life <= 0) continue;
      fx.life -= dt;
      const t = clamp(1 - fx.life / fx.maxLife, 0, 1);
      const s = 1 + t * 2.7;
      fx.mesh.scale.set(s, s, 1.2);
      fx.mesh.rotation.z = t * 2.2;
      fx.mat.opacity = (1 - t) * 0.8;
      if (fx.life <= 0) fx.mesh.visible = false;
    }
  }

  hitEnemy(e, baseDamage, part, headMult) {
    if (!e.active || e.dead) return;
    const head = part === 'head';
    const dmg = baseDamage * (head ? headMult : 1);
    e.hp -= dmg;
    e.flash = 0.13;
    e.lastDamaged = this.time;
    if (e.hp <= 0) {
      this.killEnemy(e, head);
    } else {
      this.sound.hit(head);
      this.triggerHitmarker(head, false);
      if (e.type !== 'bot') e.aggroPulse = 5;
    }
  }

  killEnemy(e, headshot) {
    if (e.dead) return;
    const cfg = ENEMY_TYPES[e.type];
    e.dead = true;
    e.deathTimer = 0;
    e.deathDir = Math.random() < 0.5 ? 1 : -1;
    e.flash = 0.1;
    e.deathSpin = rand(-0.3, 0.3);
    this.raycastTargets = this.raycastTargets.filter((m) => m.userData.enemy !== e);
    const bonus = cfg.score + (headshot ? 50 : 0);
    this.stats.kills++;
    if (headshot) this.stats.headshots++;
    this.stats.score += bonus;
    this.spawnTimers[e.zone] = Math.max(this.spawnTimers[e.zone] || 0, rand(4.8, 8.0));
    this.sound.kill();
    this.triggerHitmarker(headshot, true);
    this.pushKillfeed(`+${bonus}`, `${cfg.name}${headshot ? ' · HEADSHOT' : ''}`, headshot);

    // Small field rewards keep the solo run moving.
    this.player.health = Math.min(100, this.player.health + 6);
    let ammoNote = '';
    if (e.type === 'bot') {
      this.reserve[0] = Math.min(WEAPONS[0].reserveMax, this.reserve[0] + 10);
      this.reserve[1] = Math.min(WEAPONS[1].reserveMax, this.reserve[1] + 4);
      ammoNote = ' · 탄약 +10';
    } else if (Math.random() < 0.42) {
      this.reserve[0] = Math.min(WEAPONS[0].reserveMax, this.reserve[0] + 7);
      ammoNote = ' · 탄약 +7';
    }
    if (ammoNote) this.pushKillfeed('', `보급${ammoNote}`, false);
    this.flags.noAmmoTipShown = false;
  }

  triggerHitmarker(head = false, kill = false) {
    const el = this.dom.hitmarker;
    el.className = '';
    void el.offsetWidth;
    el.className = `show${head && !kill ? ' head' : ''}${kill ? ' kill' : ''}`;
  }

  damagePlayer(amount) {
    const p = this.player;
    if (!p.alive || this.state !== 'playing') return;
    p.health = Math.max(0, p.health - amount);
    this.stats.damageTaken += amount;
    this.damageFlash = Math.min(1.2, this.damageFlash + 0.62);
    p.damageShake = Math.min(1.2, p.damageShake + 0.72);
    p.damageRoll += rand(-0.035, 0.035);
    if (!this.lastDamageSound || this.time - this.lastDamageSound > 0.17) {
      this.lastDamageSound = this.time;
      this.sound.damage();
    }
    this.haptic(38);
    if (p.health <= 0) {
      p.alive = false;
      this.endRound(false);
    }
  }

  // =====================================================================
  //  ENEMIES / BOTS / SPAWNING
  // =====================================================================
  clearEnemies() {
    for (const e of this.pool) {
      e.active = false;
      e.dead = false;
      e.group.visible = false;
    }
    this.raycastTargets = [];
    this.spawnTimers = { north: 0, south: 0 };
    this.spawnScanTimer = 0;
  }

  createEnemy(type, zone) {
    const model = createEnemyModel(type);
    this.scene.add(model.group);
    const e = {
      type,
      zone,
      model,
      group: model.group,
      parts: model.parts,
      hitMeshes: model.hitMeshes,
      headMesh: model.headMesh,
      baseMats: model.baseMats,
      baseScale: model.group.scale.x,
      active: false,
      dead: false,
      x: 0, z: 0, yaw: 0, hp: 1, maxHp: 1, radius: 0.45,
      spawnTimer: 0, deathTimer: 0, deathDir: 1, deathSpin: 0,
      attackCd: 0, strafeSign: 1, strafeTimer: 1, growlTimer: 2,
      flash: 0, wasFlashing: false, los: false, losTimer: 0,
      walkPhase: 0, moving: false, movedThisFrame: false, attackAnim: 0,
      aggroPulse: 0, muzzleTimer: 0, stuckTimer: 0, lastDamaged: -10,
    };
    model.hitMeshes.forEach((m) => { m.userData.enemy = e; });
    this.pool.push(e);
    return e;
  }

  pickSpawnPoint(zone, radius) {
    const p = this.player;
    const pts = SPAWN_POINTS[zone];
    const candidates = [];
    for (const pt of pts) {
      if (this.pointInSolid(pt[0], pt[1], radius + 0.25)) continue;
      const d = Math.hypot(pt[0] - p.pos.x, pt[1] - p.pos.z);
      if (d < 14.5) continue;
      const occupied = this.pool.some((o) => o.active && !o.dead && Math.hypot(o.x - pt[0], o.z - pt[1]) < 5.2);
      if (occupied) continue;
      candidates.push({ pt, d });
    }
    if (!candidates.length) {
      for (const pt of pts) {
        if (this.pointInSolid(pt[0], pt[1], radius + 0.25)) continue;
        candidates.push({ pt, d: Math.hypot(pt[0] - p.pos.x, pt[1] - p.pos.z) });
      }
    }
    if (!candidates.length) return null;
    const far = candidates.filter((c) => c.d > 19);
    const pool = far.length ? far : candidates.sort((a, b) => b.d - a.d).slice(0, 2);
    return pool[Math.floor(Math.random() * pool.length)].pt;
  }

  spawnEnemy(type, zone, preferred = null) {
    const cfg = ENEMY_TYPES[type];
    if (!cfg) return null;
    let e = this.pool.find((o) => !o.active && o.type === type);
    if (!e) e = this.createEnemy(type, zone);
    const pos = preferred || this.pickSpawnPoint(zone, cfg.radius);
    if (!pos) return null;

    e.type = type;
    e.zone = zone;
    e.radius = cfg.radius;
    e.x = pos[0];
    e.z = pos[1];
    e.yaw = rand(-Math.PI, Math.PI);
    e.hp = cfg.hp;
    e.maxHp = cfg.hp;
    e.active = true;
    e.dead = false;
    e.deathTimer = 0;
    e.spawnTimer = 0.6;
    e.attackCd = rand(0.55, 1.25);
    e.strafeSign = Math.random() < 0.5 ? 1 : -1;
    e.strafeTimer = rand(0.8, 1.8);
    e.growlTimer = rand(0.8, 3.5);
    e.flash = 0;
    e.wasFlashing = false;
    e.los = false;
    e.losTimer = Math.random() * 0.16;
    e.walkPhase = rand(0, TAU);
    e.moving = false;
    e.movedThisFrame = false;
    e.attackAnim = 0;
    e.aggroPulse = 0;
    e.muzzleTimer = 0;
    e.stuckTimer = 0;
    e.lastDamaged = -10;

    for (const entry of Object.values(e.baseMats)) {
      entry.mat.emissive.copy(entry.emissive);
      entry.mat.emissiveIntensity = entry.emissiveIntensity;
    }
    if (e.parts.muzzle) e.parts.muzzle.visible = false;
    e.group.visible = true;
    e.group.position.set(e.x, TOP_Y, e.z);
    e.group.rotation.set(0, e.yaw, 0);
    e.group.scale.setScalar(e.baseScale * 0.04);
    this.raycastTargets.push(...e.hitMeshes);
    this.triggerSpawnFx(e.x, e.z, type === 'bot' ? COLORS.coral : COLORS.teal);
    return e;
  }

  spawnInitialEnemies() {
    const setup = [
      ['walker', 'north', [-26, -80]],
      ['walker', 'north', [10, -45]],
      ['walker', 'north', [56, -38]],
      ['runner', 'north', [-39, -41]],
      ['bot', 'north', [29, -59]],
      ['walker', 'south', [-32, 35]],
      ['walker', 'south', [12, 42]],
      ['walker', 'south', [34, 66]],
      ['runner', 'south', [54, 45]],
      ['bot', 'south', [-34, 69]],
      ['bot', 'south', [4, 65]],
    ];
    for (const [type, zone, pos] of setup) this.spawnEnemy(type, zone, pos);
  }

  chooseZombieType() {
    const r = Math.random();
    if (this.stats && this.stats.elapsed > 34 && r < 0.12) return 'brute';
    if (r < 0.3) return 'runner';
    return 'walker';
  }

  updateSpawner(dt) {
    const targets = {
      north: { zombies: 4, bots: 1 },
      south: { zombies: 4, bots: 2 },
    };
    for (const zone of ['north', 'south']) {
      this.spawnTimers[zone] = Math.max(0, (this.spawnTimers[zone] || 0) - dt);
    }
    this.spawnScanTimer -= dt;
    if (this.spawnScanTimer > 0) return;
    this.spawnScanTimer = 0.45;
    for (const zone of ['north', 'south']) {
      const target = targets[zone];
      let zCount = 0;
      let bCount = 0;
      for (const e of this.pool) {
        if (!e.active || e.dead || e.zone !== zone) continue;
        if (e.type === 'bot') bCount++;
        else zCount++;
      }
      if ((zCount >= target.zombies && bCount >= target.bots) || this.spawnTimers[zone] > 0) continue;
      let type;
      if (bCount < target.bots) type = 'bot';
      else if (zCount < target.zombies) type = this.chooseZombieType();
      else continue;
      const spawned = this.spawnEnemy(type, zone);
      if (spawned) this.spawnTimers[zone] = rand(3.8, 6.4);
    }
  }

  segmentBlocked(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      let tmin = 0, tmax = 1;
      if (Math.abs(dx) < 1e-7) {
        if (ax < s.minX || ax > s.maxX) continue;
      } else {
        let t1 = (s.minX - ax) / dx, t2 = (s.maxX - ax) / dx;
        if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (Math.abs(dy) < 1e-7) {
        if (ay < s.minY || ay > s.maxY) continue;
      } else {
        let t1 = (s.minY - ay) / dy, t2 = (s.maxY - ay) / dy;
        if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (Math.abs(dz) < 1e-7) {
        if (az < s.minZ || az > s.maxZ) continue;
      } else {
        let t1 = (s.minZ - az) / dz, t2 = (s.maxZ - az) / dz;
        if (t1 > t2) { const q = t1; t1 = t2; t2 = q; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (tmin <= tmax && tmax >= 0 && tmin <= 1) return true;
    }
    return false;
  }

  botShoot(e, dist) {
    const p = this.player;
    const cfg = ENEMY_TYPES.bot;
    e.muzzleTimer = 0.08;
    e.parts.muzzle.visible = true;
    e.parts.muzzle.rotation.z = Math.random() * TAU;
    this.sound.botShot();
    const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
    const from = new THREE.Vector3(e.x + fx * 0.72, TOP_Y + 1.36, e.z + fz * 0.72);
    const to = new THREE.Vector3(p.pos.x + rand(-0.28, 0.28), p.pos.y + p.eyeHeight - 0.34, p.pos.z + rand(-0.28, 0.28));
    this.spawnTracer(from, to, 0xff9b68, 0.13);
    const pSpeed = Math.hypot(p.vel.x, p.vel.z);
    let chance = clamp(0.71 - dist * 0.0145 - pSpeed * 0.032 + (p.crouching ? -0.08 : 0), 0.13, 0.65);
    if (p.sliding) chance *= 0.5;
    if (p.pipeRide) chance *= 0.32;
    if (!p.onGround) chance *= 0.72;
    if (Math.random() < chance) {
      this.damagePlayer(rand(cfg.damage[0], cfg.damage[1]));
    }
  }

  updateEnemies(dt) {
    const p = this.player;
    const playerCX = p.pos.x;
    const playerCY = p.pos.y + (p.crouching ? 0.95 : 1.38);
    const playerCZ = p.pos.z;

    for (let i = 0; i < this.pool.length; i++) {
      const e = this.pool[i];
      if (!e.active) continue;

      if (e.dead) {
        e.deathTimer += dt;
        const t = clamp(e.deathTimer / 0.36, 0, 1);
        const ease = 1 - Math.pow(1 - t, 2);
        e.group.rotation.z = e.deathDir * ease * Math.PI * 0.5;
        e.group.rotation.x = e.deathSpin * ease;
        e.group.position.y = TOP_Y + 0.05 * ease;
        if (e.deathTimer > 2.35) {
          e.active = false;
          e.group.visible = false;
        } else if (e.deathTimer > 1.9) {
          const k = clamp(1 - (e.deathTimer - 1.9) / 0.45, 0, 1);
          e.group.scale.setScalar(Math.max(0.01, e.baseScale * k));
        }
        this.updateEnemyFlash(e, dt);
        continue;
      }

      if (e.spawnTimer > 0) {
        e.spawnTimer -= dt;
        const t = clamp(1 - e.spawnTimer / 0.6, 0, 1);
        const s = 0.06 + 0.94 * (1 - Math.pow(1 - t, 3));
        e.group.scale.setScalar(e.baseScale * s);
        e.group.position.set(e.x, TOP_Y, e.z);
        e.group.rotation.set(0, e.yaw, 0);
        this.updateEnemyFlash(e, dt);
        if (e.spawnTimer <= 0) {
          e.group.scale.setScalar(e.baseScale);
          e.group.position.y = TOP_Y;
          e.group.rotation.set(0, e.yaw, 0);
        }
        continue;
      }

      const cfg = ENEMY_TYPES[e.type];
      const dx = playerCX - e.x;
      const dz = playerCZ - e.z;
      const dist = Math.max(0.001, Math.hypot(dx, dz));
      const ndx = dx / dist;
      const ndz = dz / dist;
      const sameSide = e.zone === 'north' ? p.pos.z < -CLIFF_Z - 0.1 : p.pos.z > CLIFF_Z + 0.1;
      e.movedThisFrame = false;
      e.attackCd = Math.max(0, e.attackCd - dt);
      e.strafeTimer -= dt;
      e.growlTimer -= dt;
      e.aggroPulse = Math.max(0, e.aggroPulse - dt);
      e.attackAnim = Math.max(0, e.attackAnim - dt);
      e.muzzleTimer = Math.max(0, e.muzzleTimer - dt);

      e.losTimer -= dt;
      if (e.losTimer <= 0) {
        e.los = sameSide && !this.segmentBlocked(e.x, TOP_Y + 1.45, e.z, playerCX, playerCY, playerCZ);
        e.losTimer = 0.15 + Math.random() * 0.06;
      }

      if (e.type === 'bot') {
        const aggro = sameSide && p.alive && dist < 46 && (e.los || dist < 18);
        let moved = false;
        let moveSpeed = 0;
        if (aggro) {
          if (e.strafeTimer <= 0) {
            e.strafeSign *= -1;
            e.strafeTimer = rand(0.9, 2.1);
          }
          const radial = dist > 16 ? 0.92 : dist < 8.5 ? -0.95 : 0.16;
          const strafe = e.strafeSign * (dist > 24 ? 0.44 : 0.82);
          let mvx = ndx * radial + (-ndz) * strafe;
          let mvz = ndz * radial + ndx * strafe;
          const ml = Math.hypot(mvx, mvz) || 1;
          mvx /= ml; mvz /= ml;
          moveSpeed = e.los ? (dist > 22 ? 3.25 : 2.0) : 3.2;
          moved = this.tryMoveEnemy(e, mvx * moveSpeed * dt, mvz * moveSpeed * dt);
          if (!moved) {
            e.strafeSign *= -1;
            e.strafeTimer = rand(0.55, 1.25);
          }
          e.yaw += angleDelta(e.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-9 * dt));
          if (e.los && dist < 40 && p.alive && e.attackCd <= 0) {
            this.botShoot(e, dist);
            e.attackCd = cfg.attackCooldown * rand(0.82, 1.2);
          }
        } else if (sameSide && p.alive && dist < 66) {
          moved = this.tryMoveEnemy(e, ndx * cfg.speed * 0.68 * dt, ndz * cfg.speed * 0.68 * dt);
          if (!moved) {
            const a = Math.atan2(ndx, ndz) + e.strafeSign * 1.0;
            moved = this.tryMoveEnemy(e, Math.sin(a) * cfg.speed * 0.65 * dt, Math.cos(a) * cfg.speed * 0.65 * dt);
            if (!moved) e.strafeSign *= -1;
          }
          moveSpeed = cfg.speed * 0.68;
          e.yaw += angleDelta(e.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-7 * dt));
        }
        e.movedThisFrame = moved;
        e.moving = moved;
        if (moved) e.walkPhase += dt * moveSpeed * 2.55;
        else e.walkPhase += dt * 0.9;
        e.parts.muzzle.visible = e.muzzleTimer > 0;
        const amp = moved ? 1 : 0.08;
        const swing = Math.sin(e.walkPhase) * 0.56 * amp;
        e.parts.leftLeg.rotation.x = swing;
        e.parts.rightLeg.rotation.x = -swing;
        e.parts.weapon.position.z = 0.48 - (e.muzzleTimer > 0 ? 0.06 : 0);
        e.group.position.set(e.x, TOP_Y + Math.abs(Math.sin(e.walkPhase)) * 0.03 * amp, e.z);
        e.group.rotation.set(0, e.yaw, 0);
      } else {
        const aggro = sameSide && p.alive && dist < cfg.aggro + (e.aggroPulse > 0 ? 18 : 0) && (e.los || dist < 10.5 || e.aggroPulse > 0);
        let moved = false;
        let moveSpeed = 0;
        if (aggro) {
          if (dist <= cfg.attackRange && p.pos.y < TOP_Y + 1.4) {
            e.yaw += angleDelta(e.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-10 * dt));
            if (e.attackCd <= 0 && p.alive) {
              e.attackCd = cfg.attackCooldown * rand(0.92, 1.12);
              e.attackAnim = 0.34;
              this.sound.zombie(true);
              this.damagePlayer(rand(cfg.damage[0], cfg.damage[1]));
              if (this.state !== 'playing') break;
            }
          } else {
            moveSpeed = cfg.speed;
            moved = this.tryMoveEnemy(e, ndx * moveSpeed * dt, ndz * moveSpeed * dt);
            if (!moved) {
              const a = Math.atan2(ndx, ndz) + e.strafeSign * 1.02;
              moved = this.tryMoveEnemy(e, Math.sin(a) * moveSpeed * 0.9 * dt, Math.cos(a) * moveSpeed * 0.9 * dt);
              if (!moved) e.strafeSign *= -1;
            }
            e.yaw += angleDelta(e.yaw, Math.atan2(ndx, ndz)) * (1 - Math.exp(-8 * dt));
          }
          if (dist < 25 && e.growlTimer <= 0) {
            e.growlTimer = rand(2.2, 5.6);
            this.sound.zombie(false);
          }
        } else if (sameSide && p.alive && dist < 68) {
          moveSpeed = cfg.speed * 0.64;
          moved = this.tryMoveEnemy(e, ndx * moveSpeed * dt, ndz * moveSpeed * dt);
          if (!moved) {
            const a = Math.atan2(ndx, ndz) + e.strafeSign * 1.0;
            moved = this.tryMoveEnemy(e, Math.sin(a) * moveSpeed * 0.9 * dt, Math.cos(a) * moveSpeed * 0.9 * dt);
            if (!moved) e.strafeSign *= -1;
          }
          e.yaw += angleDelta(e.yaw, Math.atan2(ndx, ndz)) * (1 - Math.exp(-5.5 * dt));
        } else {
          e.yaw += Math.sin(this.time * 0.35 + e.walkPhase) * dt * 0.13;
        }
        e.movedThisFrame = moved;
        e.moving = moved;
        if (moved) e.walkPhase += dt * moveSpeed * 2.3;
        else e.walkPhase += dt * 1.05;

        const amp = moved ? 1 : 0.1;
        const swing = Math.sin(e.walkPhase) * (e.type === 'runner' ? 0.74 : 0.56) * amp;
        const lunge = e.attackAnim > 0 ? Math.sin((1 - e.attackAnim / 0.34) * Math.PI) * 0.48 : 0;
        e.parts.leftLeg.rotation.x = swing;
        e.parts.rightLeg.rotation.x = -swing;
        e.parts.leftArm.rotation.x = -1.1 - lunge + Math.sin(e.walkPhase + 0.4) * 0.16 * amp;
        e.parts.rightArm.rotation.x = -1.1 - lunge - Math.sin(e.walkPhase + 0.4) * 0.16 * amp;
        e.group.position.set(e.x, TOP_Y + Math.abs(Math.sin(e.walkPhase)) * 0.045 * amp, e.z);
        e.group.rotation.set(0, e.yaw, 0);
      }

      this.updateEnemyFlash(e, dt);
    }
  }

  updateEnemyFlash(e, dt) {
    if (e.flash > 0) {
      e.flash = Math.max(0, e.flash - dt);
      e.wasFlashing = true;
    }
    if (!e.wasFlashing) return;
    const k = clamp(e.flash / 0.13, 0, 1) * 0.82;
    for (const entry of Object.values(e.baseMats)) {
      entry.mat.emissive.copy(entry.emissive).lerp(this._white, k);
    }
    if (e.flash <= 0) e.wasFlashing = false;
  }

  // =====================================================================
  //  OBJECTIVES / EXTRACTION / HUD
  // =====================================================================
  updateCheckpointVisuals(dt) {
    if (!this.checkpoints) return;
    for (const cp of this.checkpoints) {
      const i = cp.index;
      const active = i === this.objectiveIndex && (this.state === 'playing' || this.state === 'title');
      const collected = i < this.objectiveIndex;
      cp.active = active;
      cp.collected = collected;
      cp.pulse += dt * (active ? 2.9 : 1.1);

      const col = new THREE.Color(cp.baseColor);
      if (collected) col.setHex(COLORS.green);
      else if (!active) col.setHex(0x57717d);
      cp.ringMat.color.copy(col);
      cp.innerRingMat.color.copy(col);
      cp.beamMat.color.copy(col);
      cp.markerMat.color.copy(col);

      cp.ringMat.opacity = active ? 0.72 + 0.2 * Math.sin(cp.pulse) : collected ? 0.24 : 0.2;
      cp.innerRingMat.opacity = active ? 0.34 + 0.18 * Math.sin(cp.pulse + 0.7) : 0.12;
      cp.beamMat.opacity = active ? 0.06 + 0.028 * (0.5 + 0.5 * Math.sin(cp.pulse)) : collected ? 0.007 : 0.011;
      cp.ring.rotation.z += dt * (active ? 0.55 : 0.15);
      cp.innerRing.rotation.z -= dt * (active ? 0.32 : 0.08);
      const rs = active ? 1 + 0.026 * Math.sin(cp.pulse) : 1;
      cp.ring.scale.set(rs, rs, rs);

      cp.marker.visible = active;
      if (active) {
        cp.marker.rotation.y += dt * 1.85;
        cp.marker.rotation.x = Math.sin(cp.pulse) * 0.15;
        cp.marker.position.y = 7.35 + Math.sin(cp.pulse * 0.9) * 0.22;
        const ms = 1 + 0.08 * Math.sin(cp.pulse * 1.4);
        cp.marker.scale.set(ms * 0.82, ms * 1.25, ms * 0.82);
      }

      if (i < 3) {
        cp.pickupModel.visible = !collected;
        if (!collected) {
          cp.pickupModel.rotation.y += dt * (active ? 1.35 : 0.42);
          cp.pickupModel.position.y = 1.75 + Math.sin(cp.pulse * 0.9) * 0.14;
          const s = active ? 1 : 0.7;
          cp.pickupModel.scale.setScalar(s);
          const ud = cp.pickupModel.userData;
          ud.halo.rotation.z += dt * (active ? 1.5 : 0.5);
          ud.ringMat.opacity = active ? 0.62 + 0.3 * Math.sin(cp.pulse * 1.2) : 0.24;
        }
      } else {
        cp.pickupModel.visible = !collected;
        if (!collected) {
          const d = cp.pickupModel.userData.bob;
          d.rotation.y += dt * (active ? 1.8 : 0.65);
          d.position.y = 1.72 + Math.sin(cp.pulse) * 0.17;
          const s = active ? 1 : 0.72;
          cp.pickupModel.scale.setScalar(s);
        }
      }

      cp.spriteMat.opacity = collected ? 0.2 : active ? 1 : 0.42;
      cp.sprite.position.y = 5.25 + (active ? Math.sin(cp.pulse * 0.8) * 0.08 : 0);
    }
  }

  collectObjective() {
    if (this.objectiveIndex >= 3) return;
    const i = this.objectiveIndex;
    const obj = OBJECTIVES[i];
    const cp = this.checkpoints[i];
    cp.collected = true;
    this.objectiveIndex++;
    this.stats.score += 500;

    const p = this.player;
    p.health = Math.min(100, p.health + 28);
    this.reserve[0] = Math.min(WEAPONS[0].reserveMax, this.reserve[0] + 30);
    this.reserve[1] = Math.min(WEAPONS[1].reserveMax, this.reserve[1] + 15);
    this.flags.noAmmoTipShown = false;

    this.sound.pickup();
    this.flashPickup(obj.css, 0.72);
    this.haptic([28, 35, 28]);
    const next = OBJECTIVES[this.objectiveIndex];
    this.showToast('CHECKPOINT CLEARED', `${obj.name} 확보 · ${next.title}`, 'good', 2900);
    this.pushKillfeed('+500', `${obj.name} 확보 · 보급 완료`, false);
    this.updateObjectiveHud();
    this.updateCheckpointVisuals(0);
  }

  updateObjectiveHud() {
    const i = Math.min(this.objectiveIndex, 3);
    const obj = OBJECTIVES[i];
    const d = this.dom;
    if (!d) return;
    d.missionCard.style.borderLeftColor = obj.css;
    d.missionCard.style.setProperty('--obj-color', obj.css);
    d.objectiveSwatch.style.background = obj.css;
    d.objectiveSwatch.style.boxShadow = `0 0 12px ${obj.css}`;
    d.objectiveIndex.textContent = `OBJ 0${i + 1} / 04`;
    d.objectiveZone.textContent = obj.zone === 'north' ? 'NORTH SECTOR' : 'SOUTH SECTOR';
    d.objectiveTitle.textContent = obj.title;
    d.objectiveTitle.title = obj.title;
    d.objectiveDesc.textContent = obj.desc;
    d.objectiveDesc.title = obj.desc;
    d.chips.forEach((chip, idx) => {
      chip.classList.toggle('done', idx < this.objectiveIndex);
      chip.classList.toggle('next', idx === this.objectiveIndex);
    });
    d.minimapPickups.forEach((el, idx) => {
      el.classList.toggle('collected', idx < this.objectiveIndex);
      el.classList.toggle('active', idx === this.objectiveIndex);
    });
    this.currentObjectivePrefix = ['CP-01', 'CP-02', 'CP-03', 'EXIT'][i];
  }

  updateObjectives(dt) {
    const p = this.player;
    this.lockedGateCooldown = Math.max(0, (this.lockedGateCooldown || 0) - dt);

    if (this.objectiveIndex < 3) {
      const obj = OBJECTIVES[this.objectiveIndex];
      const dist = Math.hypot(p.pos.x - obj.x, p.pos.z - obj.z);
      if (!p.pipeRide && dist < 2.8 && Math.abs(p.pos.y - TOP_Y) < 1.75) {
        this.collectObjective();
      }
    }

    let inZone = false;
    if (this.objectiveIndex === 3 && p.alive && !p.pipeRide && p.onGround && Math.abs(p.pos.y - TOP_Y) < 0.5) {
      inZone = Math.hypot(p.pos.x - 0, p.pos.z - 79) < 4.55;
    }
    if (inZone) {
      this.extractionProgress = Math.min(2.4, this.extractionProgress + dt);
      if (this.extractionProgress >= 2.4) {
        this.endRound(true);
        return;
      }
    } else {
      this.extractionProgress = Math.max(0, this.extractionProgress - dt * 1.45);
    }

    const showExtract = this.objectiveIndex === 3 && (inZone || this.extractionProgress > 0.02);
    this._extractInside = inZone;
    if (showExtract) {
      this.dom.extractHud.classList.remove('hidden');
      const pct = clamp(this.extractionProgress / 2.4, 0, 1) * 100;
      this.dom.extractProgress.style.width = `${pct.toFixed(1)}%`;
      const remain = Math.max(0, 2.4 - this.extractionProgress);
      const tip = inZone ? `영역 유지 중... ${remain.toFixed(1)}s` : '탈출 영역으로 복귀하세요';
      if (this.dom.extractTip._v !== tip) { this.dom.extractTip._v = tip; this.dom.extractTip.textContent = tip; }
    } else {
      this.dom.extractHud.classList.add('hidden');
    }

    if (this.objectiveIndex < 3 && this.lockedGateCooldown <= 0 && Math.hypot(p.pos.x, p.pos.z - 79) < 6.4) {
      this.lockedGateCooldown = 4.5;
      this.showToast('GATE LOCKED', `남은 물품 ${3 - this.objectiveIndex}개 · 모든 물품을 확보하세요`, 'warn', 1900);
    }
  }

  mapPoint(x, z) {
    return { x: 90 + (x / 64) * 80, y: 68 + (z / 86) * 63 };
  }

  updateHud(dt) {
    const p = this.player;
    const d = this.dom;
    const i = Math.min(this.objectiveIndex, 3);
    const obj = OBJECTIVES[i];
    const dx = obj.x - p.pos.x;
    const dz = obj.z - p.pos.z;
    const dist = Math.hypot(dx, dz);
    const prefix = this.currentObjectivePrefix || 'CP-01';
    const distText = `${prefix} · ${Math.round(dist)}m`;
    if (d.objectiveDistance._v !== distText) { d.objectiveDistance._v = distText; d.objectiveDistance.textContent = distText; }

    const headingDeg = normalizeDeg((-p.yaw * 180) / Math.PI);
    const targetBearingDeg = normalizeDeg((Math.atan2(dx, -dz) * 180) / Math.PI);
    const relDeg = ((targetBearingDeg - headingDeg + 540) % 360) - 180;
    d.objectiveArrow.style.transform = `rotate(${relDeg.toFixed(1)}deg)`;
    d.compassStrip.setAttribute('transform', `translate(${(180 - headingDeg * this.compassPxPerDeg).toFixed(1)} 0)`);
    d.compassObjective.setAttribute('transform', `translate(${(targetBearingDeg * this.compassPxPerDeg).toFixed(1)} 0)`);
    const cardinal = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(headingDeg / 45) % 8];
    const bearingText = `${cardinal} · ${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`;
    if (d.compassBearing._v !== bearingText) { d.compassBearing._v = bearingText; d.compassBearing.textContent = bearingText; }

    const mp = this.mapPoint(p.pos.x, p.pos.z);
    d.minimapPlayer.setAttribute('transform', `translate(${(mp.x - 90).toFixed(1)} ${(mp.y - 126).toFixed(1)})`);
    const arrow = d.minimapPlayer.querySelector('path');
    if (arrow) arrow.setAttribute('transform', `rotate(${headingDeg.toFixed(1)} 90 126)`);
    for (let k = 0; k < this.enemyDots.length; k++) {
      const dot = this.enemyDots[k];
      const e = this.pool[k];
      if (e && e.active && !e.dead) {
        const ep = this.mapPoint(e.x, e.z);
        dot.setAttribute('cx', ep.x.toFixed(1));
        dot.setAttribute('cy', ep.y.toFixed(1));
        dot.setAttribute('class', e.type === 'bot' ? 'bot' : 'zombie');
        dot.style.display = '';
      } else {
        dot.style.display = 'none';
      }
    }
    const sector = p.pipeRide || (p.pos.z > -PIPE_HALF && p.pos.z < PIPE_HALF) ? 'PIPE // 00' : p.pos.z < 0 ? 'N // 09' : 'S // 12';
    if (d.sectorLabel._v !== sector) { d.sectorLabel._v = sector; d.sectorLabel.textContent = sector; }

    const hp = Math.ceil(p.health);
    if (d.healthValue._v !== hp) { d.healthValue._v = hp; d.healthValue.textContent = String(hp); }
    d.healthFill.style.width = `${clamp(p.health, 0, 100).toFixed(1)}%`;
    document.body.classList.toggle('low-health', p.health < 35);

    const sp = Math.hypot(p.vel.x, p.vel.z);
    let stance = 'STANDING';
    let activeStance = false;
    if (p.pipeRide) { stance = 'PIPE RIDE'; activeStance = true; }
    else if (p.sliding) { stance = 'SLIDING'; activeStance = true; }
    else if (!p.onGround) { stance = 'AIRBORNE'; activeStance = true; }
    else if (p.crouching) { stance = 'CROUCHED'; activeStance = true; }
    else if (p.sprinting) { stance = 'SPRINTING'; activeStance = true; }
    else if (this.adsActive) { stance = 'AIMING'; activeStance = true; }
    if (d.stanceLabel._v !== stance) {
      d.stanceLabel._v = stance;
      d.stanceLabel.textContent = stance;
      d.stanceLabel.classList.toggle('active', activeStance);
    }
    const speedText = p.pipeRide ? `${Math.round(p.rideCurrentSpeed * 3.6)} km/h` : `${sp.toFixed(1)} m/s`;
    if (d.speedLabel._v !== speedText) { d.speedLabel._v = speedText; d.speedLabel.textContent = speedText; }

    const w = WEAPONS[this.weaponIndex];
    const mag = this.mag[this.weaponIndex];
    if (d.ammoMag._v !== mag) { d.ammoMag._v = mag; d.ammoMag.textContent = String(mag); }
    d.ammoMag.classList.toggle('low', mag <= Math.max(3, Math.ceil(w.mag * 0.22)));
    const res = this.reserve[this.weaponIndex];
    if (d.ammoReserve._v !== res) { d.ammoReserve._v = res; d.ammoReserve.textContent = String(res); }
    if (d.weaponName._v !== w.name) { d.weaponName._v = w.name; d.weaponName.textContent = w.name; }

    const moving = clamp(sp / 8.35, 0, 1);
    let gap = 4.5 + moving * 4.5 + (p.onGround ? 0 : 5.2) + this.bloom * 170 + (p.sprinting ? 3.2 : 0) - (p.crouching ? 1.2 : 0);
    gap = clamp(gap, 3, 22);
    d.crosshair.style.setProperty('--gap', `${gap.toFixed(1)}px`);
    d.crosshair.style.opacity = p.pipeRide ? '0' : this.adsActive ? '0' : this.reloadTimer > 0 ? '0.45' : '0.92';

    document.body.classList.toggle('riding', p.pipeRide);
    if (p.pipeRide) {
      d.rideHud.classList.remove('hidden');
      const kmh = Math.round(p.rideCurrentSpeed * 3.6);
      if (d.rideSpeed._v !== kmh) { d.rideSpeed._v = kmh; d.rideSpeed.textContent = String(kmh).padStart(3, '0'); }
      d.rideProgress.style.width = `${(clamp(this.pipeRideT || 0, 0, 1) * 100).toFixed(1)}%`;
    } else {
      d.rideHud.classList.add('hidden');
    }

    d.damageOverlay.style.opacity = clamp(this.damageFlash * 0.82, 0, 1).toFixed(3);
    this.damageFlash = damp(this.damageFlash, 0, 4.6, dt);
  }

  showToast(kicker, text, type = '', duration = 2200) {
    const el = this.dom?.toast;
    if (!el) return;
    clearTimeout(this.toastTimer);
    this.dom.toastKicker.textContent = kicker;
    this.dom.toastText.textContent = text;
    el.className = `toast hidden ${type}`;
    void el.offsetWidth;
    el.className = `toast ${type}`;
    this.toastTimer = setTimeout(() => { el.classList.add('hidden'); }, duration);
  }

  pushKillfeed(mark, text, head) {
    const feed = this.dom?.killfeed;
    if (!feed) return;
    const el = document.createElement('div');
    el.className = `kill-item${head ? ' head' : ''}`;
    if (mark) {
      const b = document.createElement('b');
      b.textContent = mark;
      el.appendChild(b);
    }
    el.appendChild(document.createTextNode(text));
    feed.appendChild(el);
    while (feed.children.length > 3) feed.removeChild(feed.firstChild);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 340); }, 2200);
  }

  flashPickup(color, strength = 0.62) {
    const el = this.dom?.pickupFlash;
    if (!el) return;
    el.style.setProperty('--flash-color', color);
    if (typeof el.animate === 'function') {
      try {
        el.animate([{ opacity: strength }, { opacity: 0 }], { duration: 560, easing: 'ease-out' });
      } catch (e) { /* noop */ }
    }
  }

  haptic(pattern) {
    if (!this.touchMode) return;
    try { navigator.vibrate?.(pattern); } catch (e) { /* noop */ }
  }

  endRound(won) {
    if (this.state !== 'playing') return;
    this.state = won ? 'won' : 'lost';
    this.clearTransientInput();
    this.releasePointerLock();
    this.sound.stopAmbience();
    if (won) this.sound.win();
    else this.sound.lose();
    if (!won) this.player.alive = false;
    document.body.classList.remove('ads', 'riding');
    this.dom.rideHud.classList.add('hidden');
    this.dom.extractHud.classList.add('hidden');
    $('btn-ads')?.classList.remove('active');
    this.haptic(won ? [30, 55, 30, 55, 60] : [110]);

    const s = this.stats;
    const accuracy = s.shots > 0 ? (s.hits / s.shots) * 100 : 0;
    let rank = 'C';
    if (won) {
      if (s.elapsed < 155 && accuracy >= 42) rank = 'S';
      else if (s.elapsed < 225) rank = 'A';
      else if (s.elapsed < 320) rank = 'B';
      else rank = 'C';
    } else {
      rank = 'F';
    }
    this.lastSummary = {
      won,
      rank,
      time: s.elapsed,
      kills: s.kills,
      headshots: s.headshots,
      shots: s.shots,
      hits: s.hits,
      accuracy,
      score: s.score,
      rides: s.rides,
      maxRideSpeed: s.maxRideSpeed,
      damageTaken: s.damageTaken,
    };
    this.onRoundEnd?.(this.lastSummary);
  }

  // =====================================================================
  //  FRAME LOOP / TITLE CAMERA / DEBUG HELPERS
  // =====================================================================
  updateTitleCamera() {
    const t = this.time * 0.085;
    this.camera.position.set(
      24 + Math.sin(t * 0.8) * 11,
      TOP_Y + 8.3 + Math.sin(t * 0.63) * 1.3,
      -43 + Math.cos(t * 0.5) * 3.2
    );
    this.camera.lookAt(-3 + Math.sin(t * 0.42) * 5, 2.0, 12);
    if (Math.abs(this.camera.fov - 62) > 0.1) {
      this.camera.fov = 62;
      this.camera.updateProjectionMatrix();
    }
  }

  updatePlaying(dt) {
    this.stats.elapsed += dt;
    this.updateMovement(dt);
    if (this.state !== 'playing') return;
    this.updateCamera(dt);
    this.updateCombat(dt);
    if (this.state !== 'playing') return;
    this.updateObjectives(dt);
    if (this.state !== 'playing') return;
    this.updateEnemies(dt);
    if (this.state !== 'playing') return;
    this.updateSpawner(dt);
    this.updateSpawnFx(dt);
    this.updateCheckpointVisuals(dt);
    this.updateHud(dt);
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    if (!this.lastFrame) this.lastFrame = now;
    const rawDt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0.016, 0, 0.075);
    this.time += dt;

    if (this.state === 'playing') {
      this.updatePlaying(dt);
    } else if (this.state === 'title') {
      this.updateTitleCamera(dt);
      this.updateCheckpointVisuals(dt);
    } else if (this.state === 'won' || this.state === 'lost') {
      this.damageFlash = damp(this.damageFlash, 0, 5, dt);
      this.dom.damageOverlay.style.opacity = clamp(this.damageFlash * 0.82, 0, 1).toFixed(3);
      this.updateCheckpointVisuals(dt);
    }
    this.renderer.render(this.scene, this.camera);
  }

  // Test helpers: move only the local player, never skip objectives.
  debugTeleport(x, z, yaw = this.player.yaw, pitch = this.player.pitch) {
    const p = this.player;
    p.pos.set(x, this.groundHeightAt(x, z), z);
    p.vel.set(0, 0, 0);
    p.onGround = true;
    p.pipeRide = false;
    p.sliding = false;
    p.crouching = false;
    p.sprinting = false;
    p.yaw = yaw;
    p.pitch = pitch;
    p.eyeHeight = 1.66;
    p.roll = 0;
    document.body.classList.remove('riding');
  }

  debugStartSlide(x, z, dir = 1) {
    const p = this.player;
    p.pos.set(x, TOP_Y, z);
    p.vel.set(0, 0, dir * 11.4);
    p.yaw = dir > 0 ? Math.PI : 0;
    p.pitch = -0.04;
    p.sliding = true;
    p.slideTimer = 1.2;
    p.slideSpeed = 11.4;
    p.slideDirX = 0;
    p.slideDirZ = dir;
    p.onGround = true;
    p.pipeRide = false;
    p.sprinting = false;
    p.crouching = false;
    p.health = 100;
    p.alive = true;
    this.raycastTargets = [];
    for (const e of this.pool) { e.active = false; e.group.visible = false; }
  }

  debugAimAt(x, y, z) {
    const o = this.camera.position;
    const dx = x - o.x, dy = y - o.y, dz = z - o.z;
    this.player.yaw = Math.atan2(-dx, -dz);
    this.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  }
}






