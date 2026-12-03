// WORDFALL core — pure game logic, no DOM, no audio.
// The renderer (render.js) reads these fields and draws them;
// main.js wires input to these methods.
import { CONFIG } from './config.js';
import { isWord, letterValue, pickLetter, mulberry32, canSpellShortWord, findRescueLetter } from './words.js';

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
    // Top edge of the visible floor strip, in field px; the renderer
    // measures it from the live DOM (finding #6). Keep a measurement
    // made before the round started: reset() must not clobber it back
    // to the config default. Defaults to the config values when no
    // measurement has been supplied yet.
    this._floorTop = this._floorTop ?? (CONFIG.fieldHeight - CONFIG.floorStripHeight);
    // True when the field + tray cannot spell any 3-letter word: the
    // next spawn then drops a letter that completes one (finding #12).
    this._needRescue = false;
  }

  // The collision line: a letter lands when its bottom edge touches the
  // top of the visible floor strip (finding #6).
  get floorY() {
    return this._floorTop - CONFIG.tileSize;
  }

  // Live geometry from the renderer (finding #6): the floor line follows
  // the actual floor strip, including after a resize.
  setGeometry({ floorTop } = {}) {
    if (typeof floorTop === 'number' && floorTop > 0) this._floorTop = floorTop;
  }

  // Combo multiplier for a streak of n words, capped at comboMax.
  // One shared rule for scoring, preview and the HUD (finding #11).
  comboMultFor(n) {
    return Math.min(CONFIG.comboMax, 1 + CONFIG.comboStep * n);
  }

  comboMult() {
    return this.comboMultFor(this.combo);
  }

  // Shared word-eligibility check (finding #9): one rule for submit,
  // preview and the submit button.
  // 'empty' | 'too-short' | 'invalid' | 'valid'
  wordStatus(word = this.word) {
    if (word.length === 0) return 'empty';
    if (word.length < CONFIG.minWordLength) return 'too-short';
    if (!isWord(word)) return 'invalid';
    return 'valid';
  }

  // The word the tray currently spells, in catch order.
  get word() {
    return this.tray.map((t) => t.ch).join('');
  }

  // 0 at the start of the round, 1 at the end; drives difficulty.
  get progress() {
    return Math.min(1, this.elapsed / CONFIG.roundSeconds);
  }

  // Falling is paused for a moment after every scored word. The epsilon
  // keeps the expiry exact against float error in the accumulated clock.
  get frozen() {
    return this.elapsed < this.freezeUntil - 1e-9;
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
    // Consume the full real dt in bounded sub-steps (finding #3): the
    // old code capped each frame's dt at 50 ms and threw the rest away,
    // so at 10 FPS a 150-second round lasted ~300 real seconds. The
    // round clock now advances in real time at any frame rate; only the
    // movement inside a step is bounded, for stable physics.
    let remaining = dt;
    while (remaining > 0 && this.phase === PHASE.PLAYING) {
      const step = Math.min(remaining, 0.05);
      this._step(step);
      remaining -= step;
    }
  }

  // One bounded simulation step. Landings are resolved in the order they
  // happen, and a step never runs past the round's deadline (finding #2):
  // a letter that lands at or before the deadline costs its life first,
  // and the win is only declared after that step's landings. An exact
  // tie at the deadline therefore counts as a landing, not a win.
  _step(dt) {
    const toEnd = CONFIG.roundSeconds - this.elapsed;
    const step = Math.min(dt, Math.max(0, toEnd));
    if (step <= 0) {
      if (this.timeLeft <= 0 && this.lives > 0) this._end('win');
      return;
    }
    this.elapsed += step;
    this.timeLeft = Math.max(0, CONFIG.roundSeconds - this.elapsed);

    const second = Math.ceil(this.timeLeft);
    if (this.timeLeft <= 10.5 && this.timeLeft > 0 && second !== this._lastTickSecond) {
      this._lastTickSecond = second;
      this.onEvent('tick');
    }
    if (this.frozen) {
      // The clock ran, but nothing falls or spawns while frozen.
      if (this.timeLeft <= 0 && this.lives > 0) this._end('win');
      return;
    }

    this.spawnIn -= step;
    if (this.spawnIn <= 0) {
      this.spawnIn = this._spawnInterval();
      this._spawn();
    }

    const dropped = [];
    for (const letter of this.letters) {
      letter.y += letter.speed * step;
      if (letter.y >= this.floorY) dropped.push(letter);
    }
    this._enforceColumnGaps();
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
    if (this.timeLeft <= 0) this._end('win');
  }

  // Keep tiles in each column ordered with a minimum gap (finding #5):
  // if a faster tile ever catches the one ahead, hold it behind at one
  // tile + 2 px and match the slower speed. With spawn-time speed
  // capping this is a safety net, not the main mechanism.
  _enforceColumnGaps() {
    const byCol = new Map();
    for (const letter of this.letters) {
      if (!byCol.has(letter.col)) byCol.set(letter.col, []);
      byCol.get(letter.col).push(letter);
    }
    for (const column of byCol.values()) {
      column.sort((a, b) => a.y - b.y);
      for (let i = 0; i + 1 < column.length; i++) {
        const upper = column[i];
        const lower = column[i + 1];
        const minGap = CONFIG.tileSize + 2;
        if (upper.y + minGap > lower.y) {
          upper.y = lower.y - minGap;
          upper.speed = Math.min(upper.speed, lower.speed);
        }
      }
    }
  }

  // Letters currently on the field plus the tray: the pool a word can be
  // spelled from (finding #12).
  _availableLetters() {
    return [...this.letters.map((l) => l.ch), ...this.tray.map((t) => t.ch)];
  }

  _spawn() {
    // Pick directly from the columns whose spawn zone is clear
    // (finding #5): the old four random tries could skip a spawn even
    // when a column was open.
    const open = [];
    for (let c = 0; c < CONFIG.columns; c++) {
      if (!this.letters.some((l) => l.col === c && l.y < 70)) open.push(c);
    }
    if (open.length === 0) return;
    const col = open[Math.floor(this.rng() * open.length)];
    // Rescue letter (finding #12): after a dry spell with no spellable
    // 3-letter word on the field + tray, drop a letter that completes one.
    let ch = null;
    if (this._needRescue) {
      ch = findRescueLetter(this.rng, this._availableLetters());
      this._needRescue = false;
    }
    if (!ch) ch = pickLetter(this.rng);
    const golden = this.rng() < CONFIG.goldenChance;
    // A new tile never outruns the slowest tile already in its column,
    // so tiles in a column can never overtake and overlap (finding #5).
    let speed = this._fallSpeed() * (0.9 + this.rng() * 0.25);
    for (const l of this.letters) {
      if (l.col === col && l.speed < speed) speed = l.speed;
    }
    this.letters.push({ id: nextId++, ch, col, y: -CONFIG.tileSize, speed, golden });
    // After the spawn, check whether any 3-letter word is spellable from
    // the field + tray; if not (and there is enough to judge), the next
    // spawn rescues (finding #12).
    if (this._availableLetters().length >= 3 && !canSpellShortWord(this._availableLetters())) {
      this._needRescue = true;
    }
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
  // Only tiles with some part already visible can be caught, matching
  // what the pointer can hit (finding #8). With Shift, catch the lowest
  // GOLDEN tile of that letter instead, so a gold duplicate is reachable
  // without giving up the lowest-tile shortcut (finding #12).
  catchLetterByChar(ch, preferGolden = false) {
    let best = null;
    for (const letter of this.letters) {
      if (letter.ch !== ch) continue;
      if (letter.y + CONFIG.tileSize <= 0) continue; // not visible yet
      if (preferGolden && !letter.golden) continue;
      if (!best || letter.y > best.y) best = letter;
    }
    if (!best && preferGolden) return this.catchLetterByChar(ch, false);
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
    const status = this.wordStatus(word);
    if (status === 'too-short' || status === 'empty') {
      this.onEvent('too-short', { word });
      return { ok: false, reason: 'too-short', word };
    }
    if (status === 'invalid') {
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
    const comboMult = this.comboMult();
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
    // Scoring never cuts a freeze short: keep the later deadline (finding #10).
    const freezeMs = hasGolden ? CONFIG.goldenFreezeMs : CONFIG.freezeAfterWordMs;
    this.freezeUntil = Math.max(this.freezeUntil, this.elapsed + freezeMs / 1000);
    const freezeSecs = this.freezeUntil - this.elapsed;
    this.tray = [];
    this.onEvent('valid', { word, points, combo: this.combo, golden: hasGolden, freezeSecs });
    return { ok: true, word, points, combo: this.combo };
  }

  // Points the current tray word would score, without submitting it.
  // Null while the tray is not a word yet.
  previewScore() {
    if (this.wordStatus() !== 'valid') return null;
    const word = this.word;
    let base = 0;
    let hasGolden = false;
    for (const tile of this.tray) {
      base += letterValue(tile.ch) * (tile.golden ? 3 : 1);
      if (tile.golden) hasGolden = true;
    }
    const lengthMult = 1 + CONFIG.lengthBonusStep * Math.max(0, word.length - 3);
    const comboMult = this.comboMult();
    return { points: Math.round(base * lengthMult * comboMult), golden: hasGolden };
  }

  _end(reason) {
    this.phase = PHASE.END;
    this.endReason = reason;
    if (reason === 'win') {
      // Surviving alone is still a win, but a star needs at least one
      // scored word (finding #4): catching and discarding everything
      // must not earn a star at zero points.
      this.stars =
        this.wordsScored === 0
          ? 0
          : this.score >= CONFIG.targetScore
            ? 3
            : this.score >= CONFIG.targetScore / 2
              ? 2
              : 1;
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
