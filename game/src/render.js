// Renderer — turns Game state into DOM. It never changes the game,
// it only draws it. Called every animation frame from main.js.
import { CONFIG } from './config.js';
import { letterValue } from './words.js';
import { PHASE } from './game.js';

function fmtTime(seconds) {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class Renderer {
  constructor(game) {
    this.game = game;
    const $ = (id) => document.getElementById(id);
    this.els = {
      field: $('field'),
      letters: $('letters'),
      freezeBanner: $('freeze-banner'),
      tray: $('tray'),
      preview: $('word-preview'),
      message: $('message'),
      submitBtn: $('submit-btn'),
      howto: $('howto'),
      end: $('end'),
      endTitle: $('end-title'),
      endSubtitle: $('end-subtitle'),
      endStars: $('end-stars'),
      endStats: $('end-stats'),
      hudScore: $('hud-score'),
      hudTarget: $('hud-target'),
      hudLives: $('hud-lives'),
      hudTime: $('hud-time'),
      hudCombo: $('hud-combo'),
    };
    this.letterEls = new Map(); // falling letter id -> element
    this.howtoOpen = true; // the title screen starts open
    this._messageTimer = null;
    this._lastTraySig = null;
    this._lastHud = {};
    this._lastPhase = null;
    this._lastFrozen = null;
  }

  // Geometry in the letters' own coordinate space (finding #6): the field
  // height and the top edge of the visible floor strip, measured from the
  // live DOM so a CSS change flows through to the collision line.
  measureGeometry() {
    const fieldRect = this.els.field.getBoundingClientRect();
    const lettersRect = this.els.letters.getBoundingClientRect();
    const floorRect = document.getElementById('floor').getBoundingClientRect();
    return {
      fieldHeight: fieldRect.height,
      floorTop: floorRect.top - lettersRect.top,
    };
  }

  setHowto(open) {
    this.howtoOpen = open;
    this.render();
  }

  showMessage(text, bad = false) {
    this.els.message.textContent = text;
    this.els.message.classList.toggle('bad', bad);
    clearTimeout(this._messageTimer);
    this._messageTimer = setTimeout(() => {
      this.els.message.textContent = '';
    }, 2600);
  }

  shakeTray() {
    const tray = this.els.tray;
    tray.classList.remove('shake');
    void tray.offsetWidth; // restart the animation
    tray.classList.add('shake');
  }

  render() {
    const g = this.game;
    this._renderHud();
    this._renderLetters();
    this._renderTray();
    this._renderFreeze();
    this._renderOverlays();
  }

  _setText(pill, value, key) {
    if (this._lastHud[key] === value) return;
    this._lastHud[key] = value;
    pill.querySelector('b').textContent = value;
  }

  _renderHud() {
    const g = this.game;
    this._setText(this.els.hudScore, String(g.score), 'score');
    this._setText(this.els.hudTarget, String(CONFIG.targetScore), 'target');
    this._setText(this.els.hudLives, '♥'.repeat(Math.max(0, g.lives)) + '♡'.repeat(Math.max(0, CONFIG.lives - g.lives)), 'lives');
    this._setText(this.els.hudTime, fmtTime(g.timeLeft), 'time');
    const comboMult = g.comboMult();
    this._setText(this.els.hudCombo, `×${comboMult.toFixed(2).replace(/0$/, '')}`, 'combo');
    this.els.hudTime.classList.toggle('urgent', g.phase === PHASE.PLAYING && g.timeLeft <= 10);
    this.els.hudCombo.classList.toggle('hot', g.combo >= 2);
    this.els.submitBtn.disabled = g.phase !== PHASE.PLAYING || g.tray.length < CONFIG.minWordLength;
  }

  _renderLetters() {
    const g = this.game;
    const seen = new Set();
    for (const letter of g.letters) {
      seen.add(letter.id);
      let el = this.letterEls.get(letter.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'letter';
        el.dataset.id = String(letter.id);
        // Gold tiles show their effective value (3x), not the base
        // points (finding #11).
        const pts = letterValue(letter.ch) * (letter.golden ? 3 : 1);
        el.innerHTML = `<span class="ch">${letter.ch}</span><span class="pts">${pts}</span>`;
        this.els.letters.appendChild(el);
        this.letterEls.set(letter.id, el);
      }
      el.style.left = `${((letter.col + 0.5) / CONFIG.columns) * 100}%`;
      el.style.top = `${letter.y}px`;
      el.classList.toggle('golden', letter.golden);
      el.querySelector('.ch').textContent = letter.ch;
    }
    for (const [id, el] of this.letterEls) {
      if (!seen.has(id)) {
        el.remove();
        this.letterEls.delete(id);
      }
    }
  }

  _renderTray() {
    const g = this.game;
    // The cache key includes the combo (finding #11): a landing resets
    // the combo without changing the tray, and the preview must follow.
    const sig =
      g.tray.map((t) => `${t.id}:${t.ch}${t.golden ? '*' : ''}`).join('|') + `|c${g.combo}`;
    if (sig === this._lastTraySig) return;
    this._lastTraySig = sig;
    const tray = this.els.tray;
    tray.innerHTML = '';
    for (let i = 0; i < CONFIG.trayMax; i++) {
      const slot = document.createElement('div');
      slot.className = 'tray-slot';
      const tile = g.tray[i];
      if (tile) {
        const el = document.createElement('div');
        el.className = `tray-tile${tile.golden ? ' golden' : ''}`;
        el.dataset.index = String(i);
        el.title = 'Click to drop this letter';
        // Gold tiles show their effective value (3x), not the base
        // points (finding #11).
        const pts = letterValue(tile.ch) * (tile.golden ? 3 : 1);
        el.innerHTML = `<span class="ch">${tile.ch}</span><span class="pts">${pts}</span>`;
        slot.appendChild(el);
      }
      tray.appendChild(slot);
    }
    // Word preview: the word, its points, or why it is not a word yet.
    const word = g.word;
    const preview = this.els.preview;
    const status = g.wordStatus(word);
    if (status === 'empty') {
      preview.innerHTML = '<span class="short">Catch letters to spell a word…</span>';
    } else if (status === 'too-short') {
      preview.innerHTML = `<span class="short">${word} — need ${CONFIG.minWordLength}+ letters</span>`;
    } else {
      const scored = g.previewScore();
      if (scored) {
        preview.innerHTML = `<span class="valid">✓ ${word} · ${scored.points} pts${scored.golden ? ' ★ golden' : ''}</span>`;
      } else {
        preview.innerHTML = `<span class="invalid">✗ ${word} — not a word</span>`;
      }
    }
  }

  _renderFreeze() {
    const g = this.game;
    const frozen = g.phase === PHASE.PLAYING && g.frozen;
    if (frozen === this._lastFrozen) return;
    this._lastFrozen = frozen;
    this.els.freezeBanner.hidden = !frozen;
  }

  _renderOverlays() {
    const g = this.game;
    this.els.howto.hidden = !this.howtoOpen;
    const ended = g.phase === PHASE.END;
    this.els.end.hidden = !ended;
    if (ended && this._lastPhase !== PHASE.END) {
      const won = g.endReason === 'win';
      this.els.endTitle.textContent = won ? 'You win!' : 'Out of lives!';
      this.els.endSubtitle.textContent = won
        ? g.stars === 0
          ? 'You survived the full 150 seconds — but spell at least one word to earn a star.'
          : 'You survived the full 150 seconds.'
        : 'The floor swallowed your last life.';
      this.els.endStars.textContent = '★'.repeat(g.stars) + '☆'.repeat(3 - g.stars);
      this.els.endStats.innerHTML =
        `<div>Score <b>${g.score}</b></div>` +
        `<div>Target <b>${CONFIG.targetScore}</b></div>` +
        `<div>Words spelled <b>${g.wordsScored}</b></div>` +
        `<div>Best word <b>${g.bestWord || '—'}${g.bestWord ? ` (+${g.bestWordScore})` : ''}</b></div>` +
        // The multiplier is capped at comboMax; the streak length is
        // shown separately, not as a multiplier (finding #11).
        `<div>Best combo <b>×${g.comboMultFor(g.bestCombo).toFixed(2).replace(/0$/, '')} (${g.bestCombo} words in a row)</b></div>`;
    }
    this._lastPhase = g.phase;
  }
}
