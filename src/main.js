import './style.css';
import { Game } from './game.js';
import { SoundEngine } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const touchMode = (matchMedia('(pointer: coarse)').matches && (navigator.maxTouchPoints || 0) > 0) || params.has('touch');
document.body.classList.toggle('touch-mode', touchMode);
if (params.has('touch')) document.documentElement.classList.add('force-touch');

const defaults = { sensitivity: 1.05, quality: 'high', sound: true };
let saved = {};
try { saved = JSON.parse(localStorage.getItem('dead-drop-settings') || '{}') || {}; } catch (e) { saved = {}; }
const settings = {
  sensitivity: Number.isFinite(+saved.sensitivity) ? Math.min(2.2, Math.max(0.45, +saved.sensitivity)) : defaults.sensitivity,
  quality: saved.quality === 'fast' ? 'fast' : 'high',
  sound: saved.sound !== false,
};

function saveSettings() {
  try { localStorage.setItem('dead-drop-settings', JSON.stringify(settings)); } catch (e) { /* noop */ }
}

const sound = new SoundEngine();
sound.enabled = settings.sound;

const screens = {
  title: $('title-screen'),
  pause: $('pause-screen'),
  end: $('end-screen'),
};
const hud = $('hud');

function setScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.classList.toggle('hidden', key !== name);
  const showHud = name === 'playing' || name === 'paused';
  hud.classList.toggle('hidden', !showHud);
  hud.setAttribute('aria-hidden', showHud ? 'false' : 'true');
  document.body.classList.toggle('title-mode', name === 'title');
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function refreshSettingsUI() {
  $('sensitivity-range').value = String(settings.sensitivity);
  $('sensitivity-value').textContent = settings.sensitivity.toFixed(2);
  $('quality-toggle').querySelector('b').textContent = settings.quality === 'high' ? '선명' : '고속';
  $('sound-toggle').querySelector('b').textContent = settings.sound ? 'ON' : 'OFF';
  $('sound-toggle').style.opacity = settings.sound ? '1' : '.62';
  $('pause-sound-label').textContent = settings.sound ? 'ON' : 'OFF';
  $('input-mode-label').textContent = touchMode ? 'TOUCH CONTROLS READY' : 'KEYBOARD + MOUSE READY';
}

let game;
let uiState = 'title';

function startGame() {
  sound.init();
  sound.ui();
  $('pause-screen').classList.add('hidden');
  $('end-screen').classList.add('hidden');
  $('end-card')?.classList.remove('fail');
  setScreen('playing');
  uiState = 'playing';
  game.startRound();
}

function requestPause() {
  if (!game || game.state !== 'playing') return;
  sound.ui();
  game.pause();
  uiState = 'paused';
  $('pause-objective').textContent = `현재 목표 · ${$('objective-title').textContent}`;
  $('pause-time').textContent = formatTime(game.stats.elapsed);
  $('pause-kills').textContent = String(game.stats.kills);
  $('pause-items').textContent = `${Math.min(game.objectiveIndex, 3)} / 3`;
  setScreen('pause');
}

function resumeGame() {
  if (!game || game.state !== 'paused') return;
  sound.ui();
  $('pause-screen').classList.add('hidden');
  setScreen('playing');
  uiState = 'playing';
  game.resume();
}

function returnToTitle() {
  sound.ui();
  sound.stopAmbience();
  $('pause-screen').classList.add('hidden');
  $('end-screen').classList.add('hidden');
  uiState = 'title';
  game.setTitleMode();
  setScreen('title');
}

function handleRoundEnd(summary) {
  uiState = 'ended';
  sound.ui();
  hud.classList.add('hidden');
  hud.setAttribute('aria-hidden', 'true');
  const card = $('end-screen').querySelector('.end-card');
  card.classList.toggle('fail', !summary.won);
  $('end-kicker').textContent = summary.won ? 'EXTRACTION COMPLETE' : 'OPERATIVE DOWN';
  $('end-title').textContent = summary.won ? '탈출 성공' : '작전 실패';
  $('end-subtitle').textContent = summary.won
    ? '세 개의 체크포인트를 돌파하고 탈출 게이트를 통과했습니다.'
    : '탈출하지 못했습니다. 체크포인트 보급과 파이프라인 활강을 활용해 다시 도전하세요.';
  $('end-rank').textContent = summary.rank;
  $('end-status-line').textContent = summary.won ? 'MISSION ACCOMPLISHED' : 'MISSION FAILED';
  $('end-score').textContent = `SCORE ${String(summary.score).padStart(6, '0')}`;
  $('end-time').textContent = formatTime(summary.time);
  $('end-kills').textContent = String(summary.kills);
  $('end-accuracy').textContent = `${Math.round(summary.accuracy)}%`;
  $('end-speed').textContent = `${Math.round(summary.maxRideSpeed)} km/h`;
  $('end-headshots').textContent = String(summary.headshots);
  $('end-rides').textContent = `${summary.rides}회`;
  $('end-screen').classList.remove('hidden');
  document.body.classList.remove('ads', 'riding');
}

function toggleSound() {
  settings.sound = !settings.sound;
  sound.init();
  sound.setEnabled(settings.sound);
  refreshSettingsUI();
  saveSettings();
  if (settings.sound) sound.ui();
}

function toggleQuality() {
  settings.quality = settings.quality === 'high' ? 'fast' : 'high';
  game.settings.quality = settings.quality;
  game.applyQuality();
  refreshSettingsUI();
  saveSettings();
  sound.ui();
}

const canvas = $('game-canvas');
game = new Game({
  canvas,
  sound,
  settings,
  onPauseRequest: requestPause,
  onRoundEnd: handleRoundEnd,
});
// Keep UI and engine settings in sync.
game.settings.sensitivity = settings.sensitivity;
game.settings.quality = settings.quality;
game.settings.sound = settings.sound;
game.sound.setEnabled(settings.sound);
refreshSettingsUI();
setScreen('title');

$('btn-start').addEventListener('click', startGame);
$('btn-resume').addEventListener('click', resumeGame);
$('btn-restart').addEventListener('click', startGame);
$('btn-pause-title').addEventListener('click', returnToTitle);
$('btn-again').addEventListener('click', startGame);
$('btn-end-title').addEventListener('click', returnToTitle);
$('btn-pause-settings').addEventListener('click', toggleSound);
$('sound-toggle').addEventListener('click', toggleSound);
$('quality-toggle').addEventListener('click', toggleQuality);
$('sensitivity-range').addEventListener('input', (e) => {
  settings.sensitivity = clampNumber(+e.target.value, 0.45, 2.2);
  $('sensitivity-value').textContent = settings.sensitivity.toFixed(2);
  if (game) game.settings.sensitivity = settings.sensitivity;
  saveSettings();
});

function clampNumber(v, a, b) { return Math.max(a, Math.min(b, v)); }

window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter') {
    if (uiState === 'title') { e.preventDefault(); startGame(); }
    else if (uiState === 'paused') { e.preventDefault(); resumeGame(); }
    else if (uiState === 'ended') { e.preventDefault(); startGame(); }
  } else if (e.code === 'Escape' && uiState === 'paused') {
    e.preventDefault();
    resumeGame();
  } else if ((e.code === 'KeyR' || e.code === 'Space') && uiState === 'ended') {
    e.preventDefault();
    startGame();
  }
});

// Hide the boot card once the first frames have rendered.
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    setTimeout(() => $('boot-loading').classList.add('done'), 220);
  });
});

// Useful for automated QA and debugging.
window.__DEAD_DROP__ = game;
