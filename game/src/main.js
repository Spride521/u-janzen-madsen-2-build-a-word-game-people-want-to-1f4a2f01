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
      // Show the actual remaining freeze, not the nominal one: a word
      // scored during a gold freeze keeps the later deadline (finding #10).
      renderer.showMessage(
        `+${data.points} — ${data.word}!${data.golden ? ` ★ Golden word, frozen ${data.freezeSecs.toFixed(1)}s!` : ` Frozen ${data.freezeSecs.toFixed(1)}s.`}`,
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

// The overlay's primary button says "Resume" while a round is paused,
// and every resume path goes through resumeRound (finding #7): the old
// code let "Start playing" reset a round in progress.
const startBtn = document.getElementById('start-btn');
let lastFocused = null;

function updateStartBtn() {
  startBtn.textContent = game.phase === PHASE.PLAYING ? '▶ Resume' : '▶ Start playing';
}

function openHowto() {
  lastFocused = document.activeElement;
  if (game.phase === PHASE.PLAYING) game.setPaused(true);
  renderer.setHowto(true);
  updateStartBtn();
  // Background controls stay inactive while the overlay is open, and
  // focus moves into the overlay (finding #7).
  document.getElementById('app').inert = true;
  startBtn.focus();
}

function closeHowto() {
  renderer.setHowto(false);
  game.setPaused(false);
  document.getElementById('app').inert = false;
  updateStartBtn();
}

function resumeRound() {
  closeHowto();
  if (lastFocused && document.contains(lastFocused)) lastFocused.focus();
}

function startRound() {
  if (game.phase === PHASE.PLAYING) {
    resumeRound();
    return;
  }
  closeHowto();
  game.start();
  // The start button is hidden now; move focus off it so gameplay keys
  // reach the page instead of a hidden button.
  startBtn.blur();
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
  // Escape always leaves the how-to, even from a focused button.
  if (renderer.howtoOpen) {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (game.phase === PHASE.TITLE) startRound();
      else resumeRound();
      return;
    }
    // Enter resumes too, unless a button has focus: then the button's
    // own click does it (finding #8).
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (game.phase === PHASE.TITLE) startRound();
      else resumeRound();
    }
    return;
  }
  // A focused button handles its own keys (finding #8): Enter/Space
  // activate the button natively, and the game must not also catch a
  // letter or submit the word.
  if (e.target instanceof HTMLButtonElement) return;
  // Shortcuts and held keys are not catches (finding #8).
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.repeat) return;
  if (game.phase === PHASE.END) {
    if (e.key === 'Enter') {
      e.preventDefault();
      startRound();
    }
    return;
  }
  if (game.phase !== PHASE.PLAYING) return;
  if (/^[a-zA-Z]$/.test(e.key)) {
    // Shift + letter catches the lowest golden tile of that letter
    // instead of the lowest tile (finding #12).
    game.catchLetterByChar(e.key.toUpperCase(), e.shiftKey);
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

function wireButton(id, fn, keepFocus = false) {
  const btn = document.getElementById(id);
  btn.addEventListener('click', (e) => {
    sound.ensure();
    fn();
    if (!keepFocus) e.currentTarget.blur();
  });
}

wireButton('submit-btn', () => {
  if (game.phase === PHASE.PLAYING) game.submit();
});
wireButton('clear-btn', () => {
  if (game.phase === PHASE.PLAYING) game.clearTray();
});
wireButton('howto-btn', openHowto);
wireButton('start-btn', startRound, true); // keep focus: resumeRound restores it (finding #7)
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

// ---- floor geometry (finding #6): the collision line follows the
// measured floor strip, including after a resize. ----

function syncGeometry() {
  game.setGeometry(renderer.measureGeometry());
}
syncGeometry();
window.addEventListener('resize', syncGeometry);

// ---- hidden-tab pause (finding #3): the round clock runs in real time,
// so a hidden tab must pause deliberately instead of banking a huge
// frame delta. Returning resumes where the round left off.

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (game.phase === PHASE.PLAYING && !game.paused) {
      game.setPaused(true);
      renderer.showMessage('Paused — tab hidden. Come back to keep playing.');
    }
  } else {
    last = performance.now(); // no giant dt on return
    if (game.phase === PHASE.PLAYING && game.paused && !renderer.howtoOpen) {
      game.setPaused(false);
    }
  }
});

// ---- frame loop ----

let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  // A gap this big means the tab was hidden or throttled; the visibility
  // pause owns long gaps, so cap the step as a safety net.
  if (dt > 0.5) dt = 0.5;
  game.update(dt);
  renderer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
renderer.render();
