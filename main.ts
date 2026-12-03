// WORDFALL hand-in (Node 22, standard library only): the game is this
// directory's game/ folder, plain static files. Play it offline through
// localhost — `node serve.ts`, then open http://localhost:8080. Opening
// game/index.html directly from disk (file://) does not reliably load its
// ES modules, so localhost is the supported way to play.
// The program copies game/ and screenshots/ from beside this file to
// /output and writes /output/dossier.json with the vendored make.fun
// library.
//
// Racing lesson, baked in: /output may be a mount point, and the root
// beside it read-only, so this program stages nothing beside /output,
// never renames or recreates /output itself, and only deletes the
// entries INSIDE it (stale files from an earlier run). Files are
// written 0644 and directories 0755, the platform defaults.
//
// Packaging lesson (finding #1): the destination is validated before
// anything is touched, and the copy is staged in /tmp and published
// only after the dossier builds — a failed build leaves the previous
// successful output in place, and a wrong MAKEFUN_OUTPUT_DIR can never
// delete the checkout.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const srcDir = resolve(here);
const out = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// Validate the destination before touching anything (finding #1):
// never write into the checkout, over it, or into a filesystem root.
function overlaps(a, b) {
  return a === b || a.startsWith(b + sep) || b.startsWith(a + sep);
}
if (out === resolve(sep) || overlaps(out, srcDir)) {
  console.error(`main.ts: refusing unsafe MAKEFUN_OUTPUT_DIR: ${process.env.MAKEFUN_OUTPUT_DIR ?? '/output'}`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });

// The scorer's own caps (competition.yaml gate): only text_max_bytes
// shapes the bytes; the others refuse an entry the scorer would refuse
// (more than 4 screenshots or one over 256 KiB; more than 993 files in
// game/ or 48 MiB of game files, in all, or a path under game/ over
// 1000 bytes: game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

// Stage in /tmp first; publish only after the dossier builds, so a
// failed build leaves the previous output in place (finding #1).
const staging = mkdtempSync(join(tmpdir(), 'wordfall-'));
try {
  cpSync(join(srcDir, 'game'), join(staging, 'game'), { recursive: true });
  mkdirSync(join(staging, 'screenshots'), { recursive: true });
  if (existsSync(join(srcDir, 'screenshots'))) {
    cpSync(join(srcDir, 'screenshots'), join(staging, 'screenshots'), { recursive: true });
  }
  const dossier = buildDossier(staging, caps);
  writeFileSync(join(staging, 'dossier.json'), dossier);
  // Publish in place: clear only the entries INSIDE /output, never
  // /output itself; then copy the staged tree in and set its modes.
  for (const entry of readdirSync(out)) {
    rmSync(join(out, entry), { recursive: true, force: true });
  }
  cpSync(join(staging, 'game'), join(out, 'game'), { recursive: true });
  cpSync(join(staging, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  writeFileSync(join(out, 'dossier.json'), dossier);
  chmodSync(join(out, 'game'), 0o755);
  chmodSync(join(out, 'screenshots'), 0o755);
  chmodTree(join(out, 'game'));
  chmodTree(join(out, 'screenshots'));
  chmodSync(join(out, 'dossier.json'), 0o644);
  console.log(`WORDFALL: wrote ${join(out, 'dossier.json')}`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
} finally {
  try {
    rmSync(staging, { recursive: true, force: true });
  } catch {
    // Staging leftovers in /tmp are harmless.
  }
}

// Files 0644, directories 0755, so the grader (reading /output as
// another user) can read everything the program leaves there.
function chmodTree(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      chmodSync(path, 0o755);
      chmodTree(path);
    } else {
      chmodSync(path, 0o644);
    }
  }
}
