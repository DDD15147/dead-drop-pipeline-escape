export class SoundEngine {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.ambience = null;
    this.lastZombie = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.52 : 0;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch (e) {
      this.ctx = null;
    }
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? 0.52 : 0, this.ctx.currentTime, 0.025);
    }
  }

  _ready() {
    return this.enabled && this.ctx && this.ctx.state !== 'closed';
  }

  _tone(freq, dur, type = 'sine', vol = 0.2, endFreq = null, delay = 0) {
    if (!this._ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  _noise(dur, vol = 0.2, filterType = 'lowpass', freq = 1200, q = 0.7, delay = 0, endFreq = null) {
    if (!this._ready() || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) filter.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + dur);
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0002, vol), t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t, Math.random() * 0.35);
    src.stop(t + dur + 0.02);
  }

  ui() {
    this._tone(620, 0.06, 'square', 0.045, 820);
  }

  shoot(kind = 'rifle', ads = false) {
    if (!this._ready()) return;
    if (kind === 'pistol') {
      this._noise(0.12, 0.42, 'bandpass', ads ? 1300 : 1050, 0.6);
      this._tone(150, 0.11, 'square', 0.3, 48);
      this._tone(74, 0.16, 'sine', 0.24, 38);
    } else {
      this._noise(0.095, ads ? 0.36 : 0.44, 'bandpass', ads ? 1450 : 1150, 0.55);
      this._tone(118, 0.085, 'square', 0.23, 46);
      this._tone(62, 0.12, 'sine', 0.2, 34);
    }
  }

  dry() {
    this._tone(980, 0.025, 'square', 0.05, 520);
    this._noise(0.03, 0.06, 'highpass', 2400);
  }

  reload(stage = 0) {
    this._tone(stage ? 420 : 260, 0.045, 'square', 0.07, stage ? 250 : 180);
    this._noise(0.055, 0.09, 'bandpass', 1800, 1.4);
  }

  hit(head = false) {
    this._tone(head ? 1380 : 1080, 0.055, 'triangle', head ? 0.14 : 0.09, head ? 760 : 620);
    if (head) this._noise(0.04, 0.1, 'highpass', 3200);
  }

  kill() {
    this._tone(520, 0.08, 'triangle', 0.1, 860);
    this._tone(820, 0.12, 'triangle', 0.08, 1180, 0.055);
  }

  pickup() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.2, 'triangle', 0.1, null, i * 0.075));
  }

  checkpoint() {
    [392, 523, 659].forEach((f, i) => this._tone(f, 0.26, 'sine', 0.12, null, i * 0.09));
  }

  damage() {
    this._noise(0.16, 0.28, 'lowpass', 420, 0.8);
    this._tone(95, 0.18, 'sawtooth', 0.15, 48);
  }

  zombie(force = false) {
    if (!this._ready()) return;
    const now = performance.now();
    if (!force && now - this.lastZombie < 540) return;
    this.lastZombie = now;
    const base = 74 + Math.random() * 45;
    this._tone(base, 0.34, 'sawtooth', 0.045, base * 0.62);
    this._noise(0.28, 0.035, 'bandpass', 300 + Math.random() * 180, 2.2);
  }

  botShot() {
    this._noise(0.14, 0.22, 'bandpass', 760, 0.7);
    this._tone(88, 0.13, 'square', 0.13, 42);
  }

  jump() {
    this._noise(0.1, 0.06, 'highpass', 520);
  }

  land(force = 1) {
    this._noise(0.12, Math.min(0.25, 0.1 * force), 'lowpass', 260, 0.6);
    this._tone(70, 0.11, 'sine', Math.min(0.2, 0.08 * force), 42);
  }

  step() {
    this._noise(0.055, 0.035, 'lowpass', 320 + Math.random() * 160, 0.5);
  }

  slide() {
    this._noise(0.32, 0.16, 'bandpass', 1250, 0.9, 0, 400);
  }

  pipeStart() {
    this._noise(0.6, 0.22, 'bandpass', 480, 0.8, 0, 2200);
    this._tone(140, 0.42, 'sawtooth', 0.07, 380);
  }

  pipeLaunch() {
    this._noise(0.36, 0.2, 'highpass', 900, 0.7, 0, 2400);
    this._tone(260, 0.3, 'triangle', 0.11, 640);
  }

  win() {
    [392, 523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.42, 'triangle', 0.12, null, i * 0.105));
    this._noise(0.6, 0.09, 'highpass', 1400);
  }

  lose() {
    [330, 247, 196, 131].forEach((f, i) => this._tone(f, 0.48, 'sawtooth', 0.085, f * 0.72, i * 0.13));
  }

  startAmbience() {
    if (!this._ready() || this.ambience || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 190;
    filter.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.setTargetAtTime(0.055, this.ctx.currentTime, 1.2);
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.12;
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain).connect(filter.frequency);
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    lfo.start();
    this.ambience = { src, lfo, gain };
  }

  stopAmbience() {
    if (!this.ambience || !this.ctx) return;
    const a = this.ambience;
    this.ambience = null;
    try {
      a.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
      a.src.stop(this.ctx.currentTime + 0.5);
      a.lfo.stop(this.ctx.currentTime + 0.5);
    } catch (e) { /* noop */ }
  }
}
