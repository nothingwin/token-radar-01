// Token Launch Radar — proof runs. Executes main.ts twice on the sealed kit snapshot and
// asserts the gate's shape and byte-for-byte determinism, then scans the dashboard source.
//   node test.mjs [path-to-snapshot.json]
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const here = new URL('.', import.meta.url).pathname;
const snapshotPath = process.argv[2] ?? join(here, '../../kits/token-radar-01/token-radar-01-kit/input/snapshot.json');
const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

function run(outDir) {
  execFileSync('node', [join(here, 'main.ts'), '--input', snapshotPath], {
    env: { ...process.env, MAKEFUN_OUTPUT_DIR: outDir },
    stdio: 'pipe',
  });
  return {
    board: readFileSync(join(outDir, 'board.json')),
    dossier: readFileSync(join(outDir, 'dossier.json')),
    data: readFileSync(join(outDir, 'data.js'), 'utf8'),
  };
}

const a = run(join(here, 'out-test-1'));
const b = run(join(here, 'out-test-2'));
check('two runs: board.json byte-identical', a.board.equals(b.board));
check('two runs: dossier.json byte-identical', a.dossier.equals(b.dossier));
check('two runs: data.js byte-identical', a.data === b.data);

const board = JSON.parse(a.board.toString('utf8'));
const rows = board.rows;
check('board rows within 100..4000', rows.length >= 100 && rows.length <= 4000, `${rows.length} rows`);
const watchlist = new Set(snapshot.watchlist);
const covered = rows.filter((r) => watchlist.has(r.slug)).length;
check('watchlist fully covered', covered === snapshot.watchlist.length, `${covered}/${snapshot.watchlist.length}`);
check('ranks exactly 1..N', rows.every((r, i) => r.rank === i + 1));
check('implied value never rises with rank', rows.every((r, i) => i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd));
check('implied values not all equal', new Set(rows.map((r) => r.implied_value_usd)).size > 1);
check('every slug is a snapshot protocol', rows.every((r) => snapshot.protocols.some((p) => p.slug === r.slug)));
check('no slug twice', new Set(rows.map((r) => r.slug)).size === rows.length);
check(
  'farm steps: 3..12 steps of 20..600 chars on every row',
  rows.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => s.trim().length >= 20 && s.trim().length <= 600)),
);
check(
  'every farm step names a cost and a time',
  rows.every((r) => r.farm_steps.every((s) => s.includes('Cost:') && s.includes('Time:'))),
);
const contained = rows.filter((r) => r.rank_range.low <= r.rank && r.rank <= r.rank_range.high).length;
check('rank ranges valid; the 90% bootstrap range holds the board rank for most rows',
  rows.every((r) => r.rank_range.low >= 1 && r.rank_range.low <= r.rank_range.high && r.rank_range.high <= rows.length) && contained / rows.length >= 0.7,
  `${contained}/${rows.length} contained`);
check('token odds within 0..1', rows.every((r) => r.token_odds >= 0 && r.token_odds <= 1));

const dashDir = join(here, 'dashboard');
let dashBytes = 0;
let networkRefs = [];
for (const name of readdirSync(dashDir)) {
  const path = join(dashDir, name);
  if (!statSync(path).isFile()) continue;
  const text = readFileSync(path, 'utf8');
  dashBytes += Buffer.byteLength(text);
  if (/https?:\/\//.test(text)) networkRefs.push(name);
}
check('dashboard source under the 65,536-byte dossier text cap', dashBytes <= 65_536, `${dashBytes} bytes`);
check('dashboard names no network address', networkRefs.length === 0, networkRefs.join(','));

const radar = JSON.parse(a.data.replace(/^window\.RADAR = /, '').replace(/;\n$/, ''));
check('all 758 protocols accounted', radar.stats.ranked + radar.stats.set_aside + radar.stats.live === radar.stats.protocols,
  `${radar.stats.ranked} ranked + ${radar.stats.set_aside} aside + ${radar.stats.live} live = ${radar.stats.protocols}`);
console.log(`\nmodel evidence: peers=${radar.stats.peers} R2=${radar.stats.value.r_squared} resid_sd=${radar.stats.value.residual_sd} ` +
  `heldout RMSE base=${radar.stats.value.heldout_base} full=${radar.stats.value.heldout_full} growth_admitted=${radar.stats.value.growth_admitted} ` +
  `age_admitted=${radar.stats.value.age_admitted} odds AUC=${radar.stats.odds.auc}`);
console.log('top 5:');
for (const r of rows.slice(0, 5)) console.log(`  #${r.rank} ${r.name} — TVL $${(r.tvl_usd / 1e9).toFixed(2)}B → implied $${(r.implied_value_usd / 1e6).toFixed(1)}M, odds ${r.token_odds}, range #${r.rank_range.low}–${r.rank_range.high}${r.watchlist ? ' ★' : ''}`);

console.log(failures === 0 ? '\nALL CHECKS PASS' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
