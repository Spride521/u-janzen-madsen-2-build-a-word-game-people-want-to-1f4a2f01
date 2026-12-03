// main.js — wires the game to the page: input, sound, shot modes, the frame loop.
import { CONFIG } from './config.js';
import { Game, PHASE } from './game.js';
import { SoundBank } from './audio.js';
import { Renderer } from './render.js';

const params = new URLSearchParams(location.search);
const seed = params.has('seed') ? Number(params.get('seed')) : null;

const sound = new SoundBank();
const game = new Game({ seed, onEvent: handleEvent });
const renderer = new Renderer(game);

function handleEvent(type, data = {}) {
  switch (type) {
    case 'start':
      sound.click();
      break;
    case 'catch':
      sound.catchLetter(data.golden);
      break;
    case 'golden':
      sound.golden();
      break;
    case 'valid':
      sound.validWord(data.combo);
      renderer.showMessage(
        `+${data.points} — ${data.word}!${data.golden ? ' ★ Golden word, frozen 3s!' : ' Frozen 1.5s.'}`,
      );
      break;
    case 'invalid':
      sound.invalid();
      renderer.shakeTray();
      renderer.showMessage(`"${data.word}" is not a word — try again.`, true);
      break;
    case 'too-short':
      sound.invalid();
      renderer.showMessage('Need at least 3 letters to spell a word.', true);
      break;
    case 'drop':
      sound.drop();
      renderer.showMessage(
        `A ${data.ch} hit the floor — ${data.lives > 0 ? `${data.lives} ${data.lives === 1 ? 'life' : 'lives'} left` : 'no lives left'}!`,
        true,
      );
      break;
    case 'tick':
      sound.tick();
      break;
    case 'end':
      if (data.reason === 'win') sound.win();
      else sound.lose();
      break;
    case 'clear':
    case 'tray-remove':
      sound.click();
      break;
    default:
      break;
  }
}

// ---- how-to overlay (pauses a running round while open) ----

function openHowto() {
  if (game.phase === PHASE.PLAYING) game.setPaused(true);
  renderer.setHowto(true);
}

function closeHowto() {
  renderer.setHowto(false);
  game.setPaused(false);
}

function startRound() {
  closeHowto();
  game.start();
  renderer.render();
}

// ---- input ----

// Audio unlocks on the first gesture anywhere on the page.
for (const evt of ['pointerdown', 'keydown']) {
  document.addEventListener(evt, () => sound.ensure(), { passive: true });
}

// Click a falling letter to catch it.
document.getElementById('field').addEventListener('pointerdown', (e) => {
  if (game.phase !== PHASE.PLAYING || renderer.howtoOpen) return;
  const tile = e.target.closest('.letter');
  if (tile) game.catchLetterById(Number(tile.dataset.id));
});

// Click a tray tile to drop that letter out of the word.
document.getElementById('tray').addEventListener('pointerdown', (e) => {
  const tile = e.target.closest('.tray-tile');
  if (tile) game.removeFromTray(Number(tile.dataset.index));
});

document.addEventListener('keydown', (e) => {
  if (renderer.howtoOpen) {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      if (game.phase === PHASE.TITLE) startRound();
      else closeHowto();
    }
    return;
  }
  if (game.phase === PHASE.END) {
    if (e.key === 'Enter') {
      e.preventDefault();
      startRound();
    }
    return;
  }
  if (game.phase !== PHASE.PLAYING) return;
  if (/^[a-zA-Z]$/.test(e.key)) {
    game.catchLetterByChar(e.key.toUpperCase());
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    game.submit();
  } else if (e.key === 'Backspace') {
    e.preventDefault();
    if (game.tray.length > 0) game.removeFromTray(game.tray.length - 1);
  } else if (e.key === 'Escape') {
    game.clearTray();
  }
});

function wireButton(id, fn) {
  const btn = document.getElementById(id);
  btn.addEventListener('click', (e) => {
    sound.ensure();
    fn();
    e.currentTarget.blur();
  });
}

wireButton('submit-btn', () => {
  if (game.phase === PHASE.PLAYING) game.submit();
});
wireButton('clear-btn', () => {
  if (game.phase === PHASE.PLAYING) game.clearTray();
});
wireButton('howto-btn', openHowto);
wireButton('start-btn', startRound);
wireButton('restart-btn', startRound);
wireButton('sound-btn', (e) => {
  const on = sound.toggle();
  document.getElementById('sound-btn').textContent = on ? '🔊 Sound: on' : '🔇 Sound: off';
});

// ---- screenshot / test shot modes (?shot=howto | playing | end) ----

function setupShot() {
  const shot = params.get('shot');
  if (shot === 'playing') {
    renderer.setHowto(false);
    game.start();
    // Fast-forward a seeded round so the field is busy, then freeze it
    // for a stable screenshot. (update() clamps each step to 0.05 s,
    // so 200 steps is 10 s of game time.)
    for (let i = 0; i < 200; i++) game.update(0.05);
    // Spread the falling letters down the field (and make one golden)
    // so the shot reads as a round in progress, not a fresh start.
    game.letters.slice(0, 6).forEach((letter, i) => {
      letter.y = 90 + i * 75;
    });
    if (game.letters[1]) game.letters[1].golden = true;
    game.score = 42;
    game.combo = 2;
    game.debugAddToTray('C');
    game.debugAddToTray('A');
    game.debugAddToTray('T');
    if (params.has('time')) game.elapsed = CONFIG.roundSeconds - Number(params.get('time'));
    if (params.has('lives')) game.lives = Number(params.get('lives'));
    game.timeLeft = Math.max(0, CONFIG.roundSeconds - game.elapsed);
    game.setPaused(true);
  } else if (shot === 'end') {
    renderer.setHowto(false);
    game.start();
    game.score = 168;
    game.wordsScored = 9;
    game.bestWord = 'GOLDEN';
    game.bestWordScore = 54;
    game.bestCombo = 4;
    game._end(params.get('result') === 'lose' ? 'lose' : 'win');
    if (params.get('result') === 'lose') {
      game.score = 87;
      game.lives = 0;
    }
  }
  // shot=howto (or none) is the default: title screen with the how-to open.
}

setupShot();

// Test hook for Playwright: drive the game without touching the DOM.
window.__wordfall = { game, renderer, sound, CONFIG };

// ---- frame loop ----

let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  game.update(dt);
  renderer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
renderer.render();
