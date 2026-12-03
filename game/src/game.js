// WORDFALL core — pure game logic, no DOM, no audio.
// The renderer (render.js) reads these fields and draws them;
// main.js wires input to these methods.
import { CONFIG } from './config.js';
import { isWord, letterValue, pickLetter, mulberry32 } from './words.js';

export const PHASE = { TITLE: 'title', PLAYING: 'playing', END: 'end' };

let nextId = 1;

export class Game {
  constructor({ seed = null, onEvent = () => {} } = {}) {
    this.rng = seed == null ? Math.random : mulberry32(seed);
    this.onEvent = onEvent;
    this.reset();
  }

  reset() {
    this.phase = PHASE.TITLE;
    this.score = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.wordsScored = 0;
    this.bestWord = '';
    this.bestWordScore = 0;
    this.lives = CONFIG.lives;
    this.timeLeft = CONFIG.roundSeconds;
    this.elapsed = 0;
    this.letters = []; // falling: { id, ch, col, y, speed, golden }
    this.tray = []; // caught: { id, ch, golden }
    this.spawnIn = 0.6;
    this.freezeUntil = 0; // elapsed-clock; falling pauses while elapsed < freezeUntil
    this.paused = false;
    this.endReason = null; // 'win' | 'lose'
    this.stars = 0;
    this._lastTickSecond = -1;
  }

  // The word the tray currently spells, in catch order.
  get word() {
    return this.tray.map((t) => t.ch).join('');
  }

  // 0 at the start of the round, 1 at the end; drives difficulty.
  get progress() {
    return Math.min(1, this.elapsed / CONFIG.roundSeconds);
  }

  // Falling is paused for a moment after every scored word.
  get frozen() {
    return this.elapsed < this.freezeUntil;
  }

  get trayFull() {
    return this.tray.length >= CONFIG.trayMax;
  }

  start() {
    this.reset();
    this.phase = PHASE.PLAYING;
    this.onEvent('start');
  }

  setPaused(paused) {
    this.paused = paused;
  }

  _fallSpeed() {
    return Math.min(
      CONFIG.fallSpeedMax,
      CONFIG.fallSpeedStart + CONFIG.fallSpeedGainPerSecond * this.elapsed,
    );
  }

  _spawnInterval() {
    return (
      Math.max(
        CONFIG.spawnIntervalMinMs,
        CONFIG.spawnIntervalStartMs - CONFIG.spawnIntervalGainPerSecond * this.elapsed,
      ) / 1000
    );
  }

  update(dt) {
    if (this.phase !== PHASE.PLAYING || this.paused) return;
    dt = Math.min(dt, 0.05);
    this.elapsed += dt;
    this.timeLeft = Math.max(0, CONFIG.roundSeconds - this.elapsed);

    const second = Math.ceil(this.timeLeft);
    if (this.timeLeft <= 10.5 && this.timeLeft > 0 && second !== this._lastTickSecond) {
      this._lastTickSecond = second;
      this.onEvent('tick');
    }
    if (this.timeLeft <= 0) {
      this._end('win');
      return;
    }
    if (this.frozen) return;

    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      this.spawnIn = this._spawnInterval();
      this._spawn();
    }

    const floorY = CONFIG.fieldHeight - CONFIG.tileSize;
    const dropped = [];
    for (const letter of this.letters) {
      letter.y += letter.speed * dt;
      if (letter.y >= floorY) dropped.push(letter);
    }
    for (const letter of dropped) {
      this.letters.splice(this.letters.indexOf(letter), 1);
      this.lives -= 1;
      this.combo = 0;
      this.onEvent('drop', { ch: letter.ch, lives: this.lives });
      if (this.lives <= 0) {
        this._end('lose');
        return;
      }
    }
  }

  _spawn() {
    // Avoid stacking a new letter right on top of one in the same column.
    let col = -1;
    for (let tries = 0; tries < 4; tries++) {
      const c = Math.floor(this.rng() * CONFIG.columns);
      const blocked = this.letters.some((l) => l.col === c && l.y < 70);
      if (!blocked) {
        col = c;
        break;
      }
    }
    if (col < 0) return;
    const ch = pickLetter(this.rng);
    const golden = this.rng() < CONFIG.goldenChance;
    const speed = this._fallSpeed() * (0.9 + this.rng() * 0.25);
    this.letters.push({ id: nextId++, ch, col, y: -CONFIG.tileSize, speed, golden });
  }

  // Click a falling letter to catch it into the tray.
  catchLetterById(id) {
    const i = this.letters.findIndex((l) => l.id === id);
    if (i < 0 || this.trayFull) return null;
    const [letter] = this.letters.splice(i, 1);
    this.tray.push({ id: letter.id, ch: letter.ch, golden: letter.golden });
    this.onEvent('catch', { ch: letter.ch, golden: letter.golden, traySize: this.tray.length });
    if (letter.golden) this.onEvent('golden', { ch: letter.ch });
    return letter;
  }

  // Press a letter key: catch the lowest falling tile of that letter.
  catchLetterByChar(ch) {
    let best = null;
    for (const letter of this.letters) {
      if (letter.ch !== ch) continue;
      if (!best || letter.y > best.y) best = letter;
    }
    if (!best) return null;
    return this.catchLetterById(best.id);
  }

  // Click a tray tile to drop that letter back out of the word.
  removeFromTray(index) {
    if (index < 0 || index >= this.tray.length) return null;
    const [tile] = this.tray.splice(index, 1);
    this.onEvent('tray-remove', { ch: tile.ch });
    return tile;
  }

  clearTray() {
    if (this.tray.length === 0) return;
    this.tray = [];
    this.onEvent('clear');
  }

  // Enter / Submit: score the tray word, or buzz if it is not a word.
  submit() {
    const word = this.word;
    if (word.length < CONFIG.minWordLength) {
      this.onEvent('too-short', { word });
      return { ok: false, reason: 'too-short', word };
    }
    if (!isWord(word)) {
      this.onEvent('invalid', { word });
      return { ok: false, reason: 'invalid', word };
    }
    let base = 0;
    let hasGolden = false;
    for (const tile of this.tray) {
      base += letterValue(tile.ch) * (tile.golden ? 3 : 1);
      if (tile.golden) hasGolden = true;
    }
    const lengthMult = 1 + CONFIG.lengthBonusStep * Math.max(0, word.length - 3);
    const comboMult = Math.min(CONFIG.comboMax, 1 + CONFIG.comboStep * this.combo);
    const points = Math.round(base * lengthMult * comboMult);
    this.score += points;
    this.wordsScored += 1;
    if (points > this.bestWordScore) {
      this.bestWordScore = points;
      this.bestWord = word;
    }
    this.combo += 1;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    // A scored word freezes the fall: 1.5 s, or 3 s when a golden letter was in it.
    this.freezeUntil =
      this.elapsed + (hasGolden ? CONFIG.goldenFreezeMs : CONFIG.freezeAfterWordMs) / 1000;
    this.tray = [];
    this.onEvent('valid', { word, points, combo: this.combo, golden: hasGolden });
    return { ok: true, word, points, combo: this.combo };
  }

  // Points the current tray word would score, without submitting it.
  // Null while the tray is not a word yet.
  previewScore() {
    const word = this.word;
    if (word.length < CONFIG.minWordLength || !isWord(word)) return null;
    let base = 0;
    let hasGolden = false;
    for (const tile of this.tray) {
      base += letterValue(tile.ch) * (tile.golden ? 3 : 1);
      if (tile.golden) hasGolden = true;
    }
    const lengthMult = 1 + CONFIG.lengthBonusStep * Math.max(0, word.length - 3);
    const comboMult = Math.min(CONFIG.comboMax, 1 + CONFIG.comboStep * this.combo);
    return { points: Math.round(base * lengthMult * comboMult), golden: hasGolden };
  }

  _end(reason) {
    this.phase = PHASE.END;
    this.endReason = reason;
    if (reason === 'win') {
      this.stars = this.score >= CONFIG.targetScore ? 3 : this.score >= CONFIG.targetScore / 2 ? 2 : 1;
    } else {
      this.stars = 0;
    }
    this.onEvent('end', {
      reason,
      score: this.score,
      stars: this.stars,
      wordsScored: this.wordsScored,
      bestWord: this.bestWord,
      bestWordScore: this.bestWordScore,
      bestCombo: this.bestCombo,
    });
  }

  // Test hook: put a letter straight into the tray (used by Playwright).
  debugAddToTray(ch) {
    if (this.trayFull) return false;
    this.tray.push({ id: nextId++, ch, golden: false });
    return true;
  }
}
