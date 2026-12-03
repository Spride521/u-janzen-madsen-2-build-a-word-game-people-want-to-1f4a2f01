// WORDFALL — tunables in one place: timing, speeds, scoring, targets.
// A round lasts ROUND_SECONDS; survive it with lives left to win.
export const CONFIG = {
  // Columns the letters fall down (7 across the playfield).
  columns: 7,
  // Letters a player can hold at once.
  trayMax: 7,
  // A round's length in seconds (overridable with ?time=N for tests).
  roundSeconds: 150,
  // Lives lost when a letter reaches the floor (overridable with ?lives=N).
  lives: 3,
  // Score a player should reach for the "target beaten" line on the end screen.
  targetScore: 150,
  // A word needs at least this many letters to score (finding #9).
  minWordLength: 3,
  // Playfield height in px (style.css #field must match) and tile size in px.
  fieldHeight: 560,
  tileSize: 44,
  // Height in px of the red floor strip at the bottom of the field
  // (style.css #floor must match); a letter lands when its bottom edge
  // touches the top of this strip (finding #6).
  floorStripHeight: 46,
  // Falling speed in px/s at the start, and how much faster it gets.
  fallSpeedStart: 52,
  fallSpeedMax: 148,
  fallSpeedGainPerSecond: 0.85,
  // How often a new letter spawns, in ms; tightens as the round goes on.
  spawnIntervalStartMs: 950,
  spawnIntervalMinMs: 540,
  spawnIntervalGainPerSecond: 3.2,
  // A scored word freezes the fall briefly, so the player can breathe.
  freezeAfterWordMs: 1500,
  // Catching a golden letter freezes everything for this long.
  goldenFreezeMs: 3000,
  // Chance a spawned letter is golden (worth 3x, freezes the fall).
  goldenChance: 0.08,
  // Chance a spawned letter is a vowel (keeps words spellable).
  vowelChance: 0.38,
  // Letter values, Scrabble-style: common letters are cheap, rare ones pay.
  letterValues: {
    A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5,
    L: 1, M: 3, N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1,
    V: 4, W: 4, X: 8, Y: 4, Z: 10,
  },
  // Spawn weights follow English letter frequency (vowels get their own floor).
  spawnWeights: {
    A: 8, B: 2, C: 3, D: 4, E: 12, F: 2, G: 3, H: 6, I: 7, J: 1, K: 1,
    L: 4, M: 3, N: 7, O: 8, P: 2, Q: 1, R: 6, S: 6, T: 9, U: 3,
    V: 1, W: 2, X: 1, Y: 2, Z: 1,
  },
  // Combo: each valid word in a row without a drop adds +25% score, capped here.
  comboStep: 0.25,
  comboMax: 2.0,
  // A word's length bonus: +25% per letter past 3.
  lengthBonusStep: 0.25,
};
