// Token Radar radar-5 entry (Node 22, standard library only, no network).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>),
// fits the size-curve value model and peer launch-odds model in lib/model.ts,
// validates both blind on the same snapshot, writes /output/board.json
// (rows plus model, validation and 758-protocol accounting metadata),
// /output/data.js for the dashboard, copies dashboard/ and screenshots/ to
// /output, and writes /output/dossier.json with the vendored library.
//
// Local run:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot, MODEL_VERSION } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: board the gate refuses: ${issue}\n`);
  process.exit(1);
}
const acct = radar.accounting;
if (acct.ranked + acct.records_token + acct.set_aside !== acct.total) {
  process.stderr.write('token radar: accounting lanes do not sum to the protocol total\n');
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({
  model_version: MODEL_VERSION,
  as_of: radar.as_of,
  validation: radar.validation,
  accounting: radar.accounting,
  rows: board,
})}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: bad image name\n`);
    process.exit(1);
  }
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
}));

const v = radar.validation;
process.stdout.write(
  `token radar ${MODEL_VERSION}: ${acct.total} protocols = ${acct.ranked} ranked + ${acct.records_token} records-token + ${acct.set_aside} set aside; watchlist ${acct.watchlist_ranked}/${acct.watchlist_total}\n` +
  `validation: value blind median miss x${v.value_blind_median_miss} (${v.value_peers} peers), walk-forward x${v.value_walkforward_median_miss}, placebo x${v.value_placebo_median_miss}; odds AUC ${v.odds_blind_auc} Brier ${v.odds_blind_brier} (${v.odds_peers} peers)\n` +
  `wrote ${join(out, 'board.json')}, data.js, dashboard (${dashFiles.length} files), screenshots (${shots.length}), dossier.json\n`,
);
