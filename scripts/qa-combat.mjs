import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const root = path.resolve('dist');
const outDir = path.resolve('test-artifacts');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent((req.url || '/').split('?')[0]);
  const f = path.join(root, p === '/' ? 'index.html' : p);
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
});
await new Promise((r) => server.listen(4175, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'] });
const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://127.0.0.1:4175/?touch=1', { waitUntil: 'load' });
await page.waitForFunction(() => window.__DEAD_DROP__ && document.getElementById('boot-loading').classList.contains('done'), null, { timeout: 15000 });
await page.locator('#btn-start').tap();
await page.waitForTimeout(650);

const result = {};
const ptr = async (id, type, extra = {}) => page.evaluate(([id, type, extra]) => {
  const el = document.getElementById(id);
  const r = el.getBoundingClientRect();
  const ev = new PointerEvent(type, { pointerId: 21, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, button: type === 'pointerup' ? -1 : 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, ...extra });
  el.dispatchEvent(ev);
}, [id, type, extra]);

// Stage a stationary target on a clear lane and pause enemy AI for deterministic aim tests.
await page.evaluate(() => {
  const g = window.__DEAD_DROP__;
  for (const e of g.pool) { e.active = false; e.group.visible = false; }
  g.raycastTargets = [];
  g.spawnTimers = { north: 99, south: 99 };
  g.debugTeleport(0, -50, Math.PI, 0);
  const e = g.spawnEnemy('walker', 'north', [0, -40]);
  e.spawnTimer = 0.05;
});
await page.waitForTimeout(350);
await page.evaluate(() => {
  const g = window.__DEAD_DROP__;
  g.updateEnemies = () => {};
  const e = g.pool.find((x) => x.active && !x.dead);
  e.group.scale.setScalar(e.baseScale);
  e.group.position.set(e.x, 8, e.z);
  g.debugAimAt(e.x, 8 + 1.98 * e.baseScale, e.z);
});
await page.waitForTimeout(300);
// ADS toggle should persist after release.
await ptr('btn-ads', 'pointerdown');
await ptr('btn-ads', 'pointerup');
await page.waitForTimeout(500);
result.ads = await page.evaluate(() => { const g = window.__DEAD_DROP__; return { toggle: g.input.adsToggle, adsActive: g.adsActive, adsFactor: g.adsFactor, btnActive: document.getElementById('btn-ads').classList.contains('active'), bodyAds: document.body.classList.contains('ads') }; });
await page.screenshot({ path: path.join(outDir, '20-ads-enemy-mobile.png') });

// Fire button hold; re-aim at stationary target while the burst runs.
await ptr('btn-fire', 'pointerdown');
result.fireDown = await page.evaluate(() => window.__DEAD_DROP__.input.fireHeld);
for (let i = 0; i < 7; i++) {
  await page.evaluate(() => { const g = window.__DEAD_DROP__; const e = g.pool.find((x) => x.active && !x.dead); if (e) g.debugAimAt(e.x, 8 + 1.95 * e.baseScale, e.z); });
  await page.waitForTimeout(95);
  if (i === 1) await page.screenshot({ path: path.join(outDir, '21-firing-mobile.png') });
}
await ptr('btn-fire', 'pointerup');
result.combat = await page.evaluate(() => { const g = window.__DEAD_DROP__; return { fireUp: g.input.fireHeld, shots: g.stats.shots, hits: g.stats.hits, kills: g.stats.kills, headshots: g.stats.headshots, mag: g.mag[0], score: g.stats.score, targetHp: g.pool.find((x) => x.active)?.hp }; });

// Weapon swap.
await ptr('btn-switch', 'pointerdown');
await ptr('btn-switch', 'pointerup');
await page.waitForFunction(() => window.__DEAD_DROP__.weaponIndex === 1 && window.__DEAD_DROP__.switchTimer <= 0, null, { timeout: 5000 });
result.swap = await page.evaluate(() => { const g = window.__DEAD_DROP__; return { weaponIndex: g.weaponIndex, name: document.getElementById('weapon-name').textContent, mag: g.mag[1], pistolVisible: g.weaponModels.pistol.visible }; });
await page.screenshot({ path: path.join(outDir, '22-pistol-mobile.png') });

// Reload the pistol after spending one round.
await page.evaluate(() => { const g = window.__DEAD_DROP__; g.mag[1] = 3; g.input.adsToggle = false; document.getElementById('btn-ads').classList.remove('active'); });
await ptr('btn-reload', 'pointerdown');
await ptr('btn-reload', 'pointerup');
await page.waitForTimeout(120);
result.reload = { started: await page.evaluate(() => window.__DEAD_DROP__.reloadTimer > 0) };
await page.waitForFunction(() => window.__DEAD_DROP__.reloadTimer <= 0 && window.__DEAD_DROP__.mag[1] === 12, null, { timeout: 6000 });
result.reload.finished = true;

// Joystick forward drag should move and eventually sprint.
await page.evaluate(() => { const g = window.__DEAD_DROP__; g.debugTeleport(0, -64, Math.PI, -0.03); g.player.health = 100; });
await page.evaluate(() => {
  const el = document.getElementById('joystick-zone'); const r = document.getElementById('joystick-base').getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 31, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: cx, clientY: cy }));
  el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 31, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: cx, clientY: cy - 70 }));
});
await page.waitForTimeout(700);
result.joystick = await page.evaluate(() => { const g = window.__DEAD_DROP__; return { joy: { ...g.input.joy }, pos: g.player.pos.toArray(), sprinting: g.player.sprinting, sprintClass: document.getElementById('joystick-zone').classList.contains('sprinting'), speed: Math.hypot(g.player.vel.x, g.player.vel.z) }; });
await page.evaluate(() => { document.getElementById('joystick-zone').dispatchEvent(new PointerEvent('pointerup', { pointerId: 31, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true })); });

// Crouch toggle should persist after pointerup.
await ptr('btn-crouch', 'pointerdown');
await ptr('btn-crouch', 'pointerup');
result.crouch = await page.evaluate(() => ({ crouching: window.__DEAD_DROP__.player.crouching, btnActive: document.getElementById('btn-crouch').classList.contains('active') }));
await ptr('btn-crouch', 'pointerdown');
await ptr('btn-crouch', 'pointerup');

// Jump.
await page.evaluate(() => { const g = window.__DEAD_DROP__; g.debugTeleport(0, -64, Math.PI, 0); });
await ptr('btn-jump', 'pointerdown');
await ptr('btn-jump', 'pointerup');
await page.waitForTimeout(220);
result.jump = await page.evaluate(() => { const g = window.__DEAD_DROP__; return { y: g.player.pos.y, onGround: g.player.onGround, vy: g.player.vel.y }; });
await page.waitForFunction(() => window.__DEAD_DROP__.player.onGround, null, { timeout: 4000 });

// Pause / resume flow through the real UI.
await ptr('btn-pause', 'pointerdown');
await page.waitForTimeout(200);
result.pause = await page.evaluate(() => ({ state: window.__DEAD_DROP__.state, pauseVisible: !document.getElementById('pause-screen').classList.contains('hidden'), hudVisible: !document.getElementById('hud').classList.contains('hidden') }));
await page.screenshot({ path: path.join(outDir, '23-pause-mobile.png') });
await page.locator('#btn-resume').tap();
await page.waitForTimeout(200);
result.resume = await page.evaluate(() => ({ state: window.__DEAD_DROP__.state, pauseHidden: document.getElementById('pause-screen').classList.contains('hidden') }));

// Losing flow and redeploy.
await page.evaluate(() => window.__DEAD_DROP__.damagePlayer(200));
await page.waitForTimeout(250);
result.lose = await page.evaluate(() => ({ state: window.__DEAD_DROP__.state, title: document.getElementById('end-title').textContent, failClass: document.querySelector('.end-card').classList.contains('fail'), endVisible: !document.getElementById('end-screen').classList.contains('hidden') }));
await page.screenshot({ path: path.join(outDir, '24-fail-mobile.png') });
await page.locator('#btn-again').tap();
await page.waitForTimeout(350);
result.again = await page.evaluate(() => { const g = window.__DEAD_DROP__; return { state: g.state, health: g.player.health, objective: g.objectiveIndex, endHidden: document.getElementById('end-screen').classList.contains('hidden'), pos: g.player.pos.toArray() }; });

await browser.close(); server.close();
console.log(JSON.stringify({ result, errors }, null, 2));
if (errors.length) process.exitCode = 2;
