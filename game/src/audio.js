// SoundBank — every sound is synthesized live with WebAudio.
// No audio files, no network requests, nothing to download.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this._master = null;
  }

  // Browsers block audio until a user gesture: call this from the
  // first click / keypress / Start button.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this._master = this.ctx.createGain();
      this._master.gain.value = 0.5;
      this._master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  // One short oscillator note with a quick decay envelope.
  _tone(freq, dur, type = 'sine', vol = 0.2, delay = 0, slideTo = null) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this._master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // A caught letter: a bright little pop, higher for golden letters.
  catchLetter(golden = false) {
    this._tone(golden ? 880 : 620, 0.09, 'triangle', 0.22, 0, golden ? 1320 : 840);
  }

  // Invalid word: a low dull buzz.
  invalid() {
    this._tone(140, 0.16, 'sawtooth', 0.12, 0, 90);
    this._tone(110, 0.18, 'square', 0.08, 0.02, 70);
  }

  // Valid word: a rising arpeggio; the longer the combo, the higher it climbs.
  validWord(combo = 0) {
    const base = 440 + Math.min(combo, 6) * 40;
    this._tone(base, 0.1, 'triangle', 0.2);
    this._tone(base * 1.25, 0.1, 'triangle', 0.2, 0.07);
    this._tone(base * 1.5, 0.16, 'triangle', 0.22, 0.14);
  }

  // A golden letter caught or in a scored word: a sparkle.
  golden() {
    this._tone(1174, 0.1, 'sine', 0.16);
    this._tone(1568, 0.14, 'sine', 0.16, 0.06);
    this._tone(2093, 0.2, 'sine', 0.12, 0.12);
  }

  // A letter hit the floor: a soft thud.
  drop() {
    this._tone(180, 0.18, 'sine', 0.25, 0, 60);
  }

  // Last ten seconds: one tick per second.
  tick() {
    this._tone(980, 0.05, 'square', 0.06);
  }

  // Round won: a happy little fanfare.
  win() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) => this._tone(f, 0.22, 'triangle', 0.2, i * 0.11));
    this._tone(1318, 0.4, 'triangle', 0.2, 0.48);
  }

  // Round lost: a short descending sigh.
  lose() {
    this._tone(392, 0.2, 'triangle', 0.18, 0, 330);
    this._tone(330, 0.2, 'triangle', 0.18, 0.16, 262);
    this._tone(262, 0.4, 'triangle', 0.18, 0.32, 196);
  }

  // Plain UI click.
  click() {
    this._tone(520, 0.05, 'sine', 0.1);
  }
}
