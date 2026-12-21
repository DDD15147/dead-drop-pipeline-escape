import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const root = path.resolve('dist');
const outDir = path.resolve('test-artifacts');
fs.mkdirSync(outDir, { recursive: true });
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.ico': 'image/x-icon',
};
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});
await new Promise((resolve) => server.listen(4173, '127.0.0.1', resolve));

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({
  executablePath: edge,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox', '--disable-features=TranslateUI'],
});
const errors = [];
async function attach(page, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${label}] console: ${m.text()}`); });
}

const mode = process.argv[2] || 'all';
let mobileResult = null;
if (mode === 'all' || mode === 'mobile') {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await attach(page, 'mobile');
  await page.goto('http://127.0.0.1:4173/?touch=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__DEAD_DROP__ && document.getElementById('boot-loading').classList.contains('done'), null, { timeout: 15000 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(outDir, '01-title-mobile.png') });
  mobileResult = {};
  mobileResult.title = await page.evaluate(() => ({
    state: window.__DEAD_DROP__.state,
    webgl: !!document.querySelector('canvas').getContext('webgl2') || !!window.__DEAD_DROP__.renderer,
    renderer: window.__DEAD_DROP__.renderer.info.render,
    scrollW: document.documentElement.scrollWidth, innerW: innerWidth, scrollH: document.documentElement.scrollHeight, innerH: innerHeight,
    titleRect: (() => { const r = document.querySelector('.title-shell').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }; })(),
  }));
  await page.locator('#btn-start').click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(outDir, '02-gameplay-mobile.png') });
  mobileResult.start = await page.evaluate(() => {
    const g = window.__DEAD_DROP__;
    return { state: g.state, pos: g.player.pos.toArray(), enemies: g.pool.filter((e) => e.active && !e.dead).length, calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, objective: g.objectiveIndex };
  });

  // Slide into the pipeline and capture the ride mid-flight.
  await page.evaluate(() => {
    const g = window.__DEAD_DROP__;
    g.debugStartSlide(0, -27.4, 1);
    g.spawnTimers = { north: 99, south: 99 };
  });
  await page.waitForFunction(() => window.__DEAD_DROP__.player.pipeRide, null, { timeout: 5000 });
  await page.waitForTimeout(380);
  await page.screenshot({ path: path.join(outDir, '03-pipeline-ride-mobile.png') });
  mobileResult.rideMid = await page.evaluate(() => {
    const g = window.__DEAD_DROP__;
    return { riding: g.player.pipeRide, z: g.player.pos.z, y: g.player.pos.y, speed: g.player.rideCurrentSpeed, kmh: g.player.rideCurrentSpeed * 3.6, rides: g.stats.rides, fov: g.camera.fov };
  });
  await page.waitForFunction(() => !window.__DEAD_DROP__.player.pipeRide && !window.__DEAD_DROP__.player.onGround, null, { timeout: 7000 });
  await page.waitForTimeout(60);
  await page.screenshot({ path: path.join(outDir, '04-pipeline-launch-mobile.png') });
  mobileResult.launch = await page.evaluate(() => {
    const g = window.__DEAD_DROP__;
    return { riding: g.player.pipeRide, sliding: g.player.sliding, onGround: g.player.onGround, z: g.player.pos.z, y: g.player.pos.y, vy: g.player.vel.y, vz: g.player.vel.z };
  });
  await page.waitForFunction(() => window.__DEAD_DROP__.player.onGround && window.__DEAD_DROP__.player.pos.z > 25, null, { timeout: 9000 });
  mobileResult.landed = await page.evaluate(() => {
    const g = window.__DEAD_DROP__;
    return { riding: g.player.pipeRide, onGround: g.player.onGround, z: g.player.pos.z, y: g.player.pos.y, zone: g.player.pos.z > 25 ? 'south' : 'north' };
  });

  // Objective chain using real checkpoints and real extraction hold timer.
  for (const [x, z, wait] of [[-32, -52, 260], [33, 56, 260], [36, -50, 260]]) {
    await page.evaluate(([px, pz]) => { const g = window.__DEAD_DROP__; g.debugTeleport(px, pz, Math.PI, -0.1); g.spawnTimers = { north: 99, south: 99 }; }, [x, z]);
    await page.waitForTimeout(wait);
  }
  mobileResult.objectivesDone = await page.evaluate(() => {
    const g = window.__DEAD_DROP__;
    return { objective: g.objectiveIndex, inventoryDone: document.querySelectorAll('.inv-chip.done').length, health: g.player.health, reserve: g.reserve.slice(), score: g.stats.score };
  });
  await page.screenshot({ path: path.join(outDir, '05-extraction-ready-mobile.png') });
  await page.evaluate(() => { const g = window.__DEAD_DROP__; g.debugTeleport(0, 79, Math.PI / 2, -0.1); g.spawnTimers = { north: 99, south: 99 }; });
  await page.waitForFunction(() => window.__DEAD_DROP__.extractionProgress > 0.85, null, { timeout: 6000 });
  await page.screenshot({ path: path.join(outDir, '06-extracting-mobile.png') });
  mobileResult.extractMid = await page.evaluate(() => ({ progress: window.__DEAD_DROP__.extractionProgress, state: window.__DEAD_DROP__.state }));
  await page.waitForFunction(() => window.__DEAD_DROP__.state === 'won', null, { timeout: 7000 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, '07-end-mobile.png') });
  mobileResult.end = await page.evaluate(() => ({ state: window.__DEAD_DROP__.state, summary: window.__DEAD_DROP__.lastSummary, endHidden: document.getElementById('end-screen').classList.contains('hidden'), rank: document.getElementById('end-rank').textContent }));
  await context.close();
}

let desktopResult = null;
if (mode === 'all' || mode === 'desktop') {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await attach(page, 'desktop');
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__DEAD_DROP__ && document.getElementById('boot-loading').classList.contains('done'), null, { timeout: 15000 });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(outDir, '10-title-desktop.png') });
  desktopResult = {};
  desktopResult.title = await page.evaluate(() => ({ touch: document.body.classList.contains('touch-mode'), scrollW: document.documentElement.scrollWidth, innerW: innerWidth, scrollH: document.documentElement.scrollHeight, innerH: innerHeight }));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, '11-gameplay-desktop.png') });
  desktopResult.start = await page.evaluate(() => { const g = window.__DEAD_DROP__; return { state: g.state, touch: g.touchMode, enemies: g.pool.filter((e) => e.active && !e.dead).length, calls: g.renderer.info.render.calls }; });
  await context.close();
}

await browser.close();
server.close();
console.log(JSON.stringify({ mobileResult, desktopResult, errors }, null, 2));
if (errors.length) process.exitCode = 2;


