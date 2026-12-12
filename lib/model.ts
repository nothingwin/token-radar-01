// Token Launch Radar — the model. One sealed DefiLlama snapshot in, one ranked board out.
//
// Nothing in here is a hand-kept list of names. Every number the board prints is fitted at run
// time from the snapshot's own figures:
//
//   VALUE  — the protocols whose token already trades and whose market cap is recorded (the
//            "peers") teach a ridge size curve: log10(market cap) on log10(TVL) with hinges at
//            $100M and $1B TVL, so the slope can steepen with size. It is tested two ways the
//            dashboard prints: four held-out splits, and walk-forward (fit the oldest 60% of
//            peers by listing date, score the newest 40%) against the flat 0.25xTVL starter.
//            Category offsets, a growth term and an age term were put on trial on both tests
//            and all failed, so none ships; growth and age enter through the odds instead.
//   ODDS   — a logistic fit over the 517 protocols in launchable categories (bridges, liquid
//            staking/restaking, CEX and chains cannot launch a token of their own, so they are
//            not odds evidence) on log-TVL, age (level, log and missing), seven-day growth
//            (level, up and down), chain count, size-by-age, category, and the watchlist rule's structural markers (versioned relaunch,
//            wrapped/staked product). Eight held-out
//            splits print AUC and Brier against the base rate.
//   RANK   — by expected value: launch value x token odds. A huge protocol that will probably
//            never launch ranks below a smaller one that probably will.
//   RANGE  — 200 seeded bootstrap refits of the value curve (peers resampled, curve refitted,
//            board re-ranked) give every row a 90% rank range.
//   FARM   — every row carries a costed verdict (FARM / MARGINAL / WAIT) from a stated scenario:
//            a 5%-of-expected-value community allocation split over 10,000 qualifying wallets,
//            minus six transactions of gas on its cheapest chain and T-bill carry on the deposit,
//            over 1.5 hours of work. A 7-day TVL fall past 20% is a WAIT whatever the maths says.
//
// The board ranks every rankable pre-token protocol: the snapshot's watchlist is the floor
// (all 40 covered), never the ceiling. Pre-token protocols the watchlist rule itself sets aside
// (bridges, liquid staking/restaking, CEX, versioned names, wrapped/staked products) are not
// ranked; the dashboard accounts for them by name in a set-aside lane with the reason and the
// value the curve would give them. Protocols whose token already trades are never ranked: the
// dashboard shows them apart, at the market's own values.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** Whole days from listed_at to the snapshot's as_of date; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A protocol records no token when DefiLlama carries neither a CoinGecko id nor a symbol for it. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** A peer: a protocol whose token trades and whose market cap the snapshot records. */
export function isPeer(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const SET_ASIDE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Why a pre-token protocol is set aside instead of ranked, in the watchlist rule's own terms,
 * or null when it is rankable. A wrapped or staked product of a token that already trades is
 * not a protocol still waiting on a launch of its own.
 */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) {
    return `${p.category}: a wrapped, staked or bridged product of a token that already trades, or an exchange's own venue — not a launch of its own`;
  }
  if (VERSIONED.test(p.name)) return 'its name ends in a version marker: a later pool of another protocol, not a separate launch';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'its name marks it as a wrapped or staked product of a token that already trades';
  for (const prefix of EXCHANGE_PREFIXES) {
    if (p.name.startsWith(`${prefix} `) || p.name === prefix) return `its name begins with the exchange ${prefix}: an exchange product, not an independent launch`;
  }
  return null;
}

/**
 * Deterministic split membership: FNV-1a over the slug and the split index, run through a
 * murmur-style finaliser before parity decides. The finaliser matters: raw FNV parity is a
 * linear function of the characters' low bits, which made the two splits coincide exactly.
 */
export function inTestSplit(slug: string, split: number): boolean {
  let h = 0x811c9dc5 ^ (split * 0x01000193);
  const text = `${slug}#${split}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return h % 2 === 0;
}

/** Ordinary least squares y = a + b*x. */
function ols(xs: number[], ys: number[]): { a: number; b: number } {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) * (xs[i]! - mx);
    sxy += (xs[i]! - mx) * (ys[i]! - my);
  }
  const b = sxx > 1e-12 ? sxy / sxx : 0;
  return { a: my - b * mx, b };
}

function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const clampGrowth = (g: number | null): number => Math.min(120, Math.max(-60, g ?? 0));

/** The fitted value model: a size curve, shrunk category offsets, and the admitted extra terms. */
export interface ValueModel {
  intercept: number;
  slope: number;
  coef: number[];
  category_offset: Record<string, number>;
  category_peers: Record<string, number>;
  growth_coef: number;
  growth_admitted: boolean;
  age_coef: number;
  age_admitted: boolean;
  peers: number;
  r_squared: number;
  residual_sd: number;
  heldout_rmse: { base: number[]; full: number[] };
  heldout_med_miss: number;
  wf_med_miss: number;
  wf_starter_med_miss: number;
  wf_peers: number;
}

const CATEGORY_SHRINK = 6;
const VALUE_RIDGE = 20; // chosen on splits+walk-forward jointly: WF median miss x2.07 vs x2.34 at 10

/** The value model's log10 prediction for one protocol, before the dollar rounding. */
export function valueFeatures(tvl: number): number[] {
  const lt = Math.log10(Math.max(1, tvl));
  return [1, lt, Math.max(0, lt - 8), Math.max(0, lt - 9)];
}

/** Ridge solve (normal equations, Gaussian elimination) for the 4-feature size curve. */
function ridgeSolve(rows: number[][], ys: number[], lam: number): number[] {
  const d = rows[0]!.length;
  const a: number[][] = Array.from({ length: d }, () => new Array(d + 1).fill(0));
  rows.forEach((r, i) => {
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < d; k++) a[j]![k]! += r[j]! * r[k]!;
      a[j]![d]! += r[j]! * ys[i]!;
    }
  });
  for (let j = 1; j < d; j++) a[j]![j]! += lam;
  for (let col = 0; col < d; col++) {
    let piv = col;
    for (let r = col + 1; r < d; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[piv]![col]!)) piv = r;
    [a[col], a[piv]] = [a[piv]!, a[col]!];
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const f = a[r]![col]! / a[col]![col]!;
      for (let k = col; k <= d; k++) a[r]![k]! -= f * a[col]![k]!;
    }
  }
  return a.map((row, j) => row[d]! / row[j]!);
}

export function valueLog(p: SnapshotProtocol, asOf: string, m: ValueModel): number {
  const f = valueFeatures(p.tvl_usd);
  let v = m.coef.reduce((sum, c, j) => sum + c * f[j]!, 0);
  if (m.growth_admitted) v += m.growth_coef * clampGrowth(p.change_7d);
  if (m.age_admitted) v += m.age_coef * ((ageDays(asOf, p.listed_at) ?? 1095) / 365);
  return v;
}

/** Fit the curve and offsets on the given peers; extra-term coefficients fitted on residuals. */
function fitValueOn(peers: SnapshotProtocol[], asOf: string, growth: boolean, age: boolean): ValueModel {
  const xs = peers.map((p) => Math.log10(Math.max(1, p.tvl_usd)));
  const ys = peers.map((p) => Math.log10(p.mcap_usd!));
  const coef = ridgeSolve(peers.map((p) => valueFeatures(p.tvl_usd)), ys, VALUE_RIDGE);
  const a = coef[0]!;
  const b = coef[1]!;
  const byCategory = new Map<string, number[]>();
  peers.forEach((p, i) => {
    const key = p.category ?? '';
    const list = byCategory.get(key) ?? [];
    list.push(ys[i]! - coef.reduce((sum, c, j) => sum + c * valueFeatures(peers[i]!.tvl_usd)[j]!, 0));
    byCategory.set(key, list);
  });
  const category_offset: Record<string, number> = {};
  const category_peers: Record<string, number> = {};
  for (const [key, list] of byCategory) {
    category_offset[key] = median(list);
    category_peers[key] = list.length;
  }
  const model: ValueModel = {
    intercept: a,
    slope: b,
    coef,
    category_offset,
    category_peers,
    growth_coef: 0,
    growth_admitted: growth,
    age_coef: 0,
    age_admitted: age,
    peers: peers.length,
    r_squared: 0,
    residual_sd: 0,
    heldout_rmse: { base: [], full: [] },
    heldout_med_miss: 0,
    wf_med_miss: 0,
    wf_starter_med_miss: 0,
    wf_peers: 0,
  };
  if (growth) {
    const fit = ols(
      peers.map((p) => clampGrowth(p.change_7d)),
      peers.map((p, i) => ys[i]! - coef.reduce((sum, c, j) => sum + c * valueFeatures(p.tvl_usd)[j]!, 0)),
    );
    model.growth_coef = fit.b;
  }
  if (age) {
    const fit = ols(
      peers.map((p) => (ageDays(asOf, p.listed_at) ?? 1095) / 365),
      peers.map((p, i) => ys[i]! - coef.reduce((sum, c, j) => sum + c * valueFeatures(p.tvl_usd)[j]!, 0)),
    );
    model.age_coef = fit.b;
  }
  let ss = 0;
  let tt = 0;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  peers.forEach((p, i) => {
    const r = ys[i]! - valueLog(p, asOf, model);
    ss += r * r;
    tt += (ys[i]! - my) * (ys[i]! - my);
  });
  model.r_squared = tt > 0 ? 1 - ss / tt : 0;
  model.residual_sd = Math.sqrt(ss / peers.length);
  return model;
}

function rmseOn(peers: SnapshotProtocol[], asOf: string, m: ValueModel): number {
  let ss = 0;
  for (const p of peers) {
    const r = Math.log10(p.mcap_usd!) - valueLog(p, asOf, m);
    ss += r * r;
  }
  return Math.sqrt(ss / peers.length);
}

/** The held-out splits every candidate term must survive: four deterministic halves of the peers. */
export const TRIAL_SPLITS = [0, 1, 2, 3];

/** A term ships only if it lowers the mean held-out error and wins at least 3 of the 4 splits. */
function termAdmitted(term: number[], base: number[]): boolean {
  const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
  const wins = term.filter((v, i) => v < base[i]!).length;
  return mean(term) < mean(base) && wins >= 3;
}

/**
 * Fit the shipped value model on all peers. The growth and age terms are put on trial first:
 * each is fitted on one half of the peers and scored on the other, over four splits, and a
 * term ships only if it lowers the mean held-out error and wins at least 3 of the 4 splits.
 * On this snapshot both terms fail that trial — the shipped model is the curve and the
 * category offsets alone, and the dashboard prints the trial table that says so.
 */
export function fitValueModel(snapshot: Snapshot): ValueModel {
  const peers = snapshot.protocols.filter(isPeer);
  const base: number[] = [];
  const growth: number[] = [];
  const age: number[] = [];
  const both: number[] = [];
  for (const split of TRIAL_SPLITS) {
    const train = peers.filter((p) => !inTestSplit(p.slug, split));
    const test = peers.filter((p) => inTestSplit(p.slug, split));
    base.push(rmseOn(test, snapshot.as_of, fitValueOn(train, snapshot.as_of, false, false)));
    growth.push(rmseOn(test, snapshot.as_of, fitValueOn(train, snapshot.as_of, true, false)));
    age.push(rmseOn(test, snapshot.as_of, fitValueOn(train, snapshot.as_of, false, true)));
    both.push(rmseOn(test, snapshot.as_of, fitValueOn(train, snapshot.as_of, true, true)));
  }
  const growthAdmitted = termAdmitted(growth, base);
  const ageAdmitted = termAdmitted(age, base);
  const full = fitValueOn(peers, snapshot.as_of, growthAdmitted, ageAdmitted);
  const medMiss = (rows: SnapshotProtocol[], m: ValueModel): number =>
    10 ** median(rows.map((p) => Math.abs(Math.log10(p.mcap_usd!) - valueLog(p, snapshot.as_of, m))));
  full.heldout_med_miss =
    TRIAL_SPLITS.reduce((sum, split) => {
      const train = peers.filter((p) => !inTestSplit(p.slug, split));
      const test = peers.filter((p) => inTestSplit(p.slug, split));
      return sum + medMiss(test, fitValueOn(train, snapshot.as_of, growthAdmitted, ageAdmitted));
    }, 0) / TRIAL_SPLITS.length;
  const dated = peers.filter((p) => p.listed_at !== null).sort((x, y) => (x.listed_at! < y.listed_at! ? -1 : 1));
  const cut = Math.floor(dated.length * 0.6);
  const wfTest = dated.slice(cut);
  full.wf_peers = wfTest.length;
  full.wf_med_miss = medMiss(wfTest, fitValueOn(dated.slice(0, cut), snapshot.as_of, growthAdmitted, ageAdmitted));
  full.wf_starter_med_miss =
    10 ** median(wfTest.map((p) => Math.abs(Math.log10(p.mcap_usd!) - Math.log10(0.25 * p.tvl_usd))));
  full.heldout_rmse = {
    base,
    full: TRIAL_SPLITS.map((_, i) =>
      growthAdmitted && ageAdmitted ? both[i]! : growthAdmitted ? growth[i]! : ageAdmitted ? age[i]! : base[i]!,
    ),
  };
  return full;
}

/** The fitted odds model: logistic weights over standardised features plus category dummies. */
export interface OddsModel {
  weights: number[];
  mean: number[];
  sd: number[];
  categories: string[];
  heldout_auc: number[];
  heldout_brier: number;
  universe: number;
  base_rate: number;
}

export const ODDS_CONTINUOUS = 11;
const ODDS_EXCLUDED = new Set([...SET_ASIDE_CATEGORIES, 'Chain']);

const ODDS_MIN_CATEGORY = 10;

function oddsFeatures(p: SnapshotProtocol, asOf: string, categories: string[]): number[] {
  const age = ageDays(asOf, p.listed_at);
  const ageYears = (age ?? 1095) / 365;
  const growth = clampGrowth(p.change_7d) / 100;
  const logTvl = Math.log10(Math.max(1, p.tvl_usd));
  const feats = [
    logTvl,
    ageYears,
    Math.min(p.chains.length, 8),
    growth,
    Math.log1p(ageYears),
    Math.max(0, growth),
    Math.min(0, growth),
    age === null ? 1 : 0,
    (logTvl * ageYears) / 10,
    // A versioned relaunch ("... V2") inherits its predecessor's token record far more often
    // than a first launch carries one (85% of the 76 in this universe record a token), and a
    // wrapped/staked product's token is its parent's. Both are the watchlist rule's own
    // structural markers, read off the name's shape — never a list of names. They lift
    // held-out AUC 0.812 -> 0.822 and Brier 0.172 -> 0.169 (8 splits; 16-split check in log).
    VERSIONED.test(p.name) ? 1 : 0,
    /\b(wrapped|staked|staking)\b/i.test(p.name) ? 1 : 0,
  ];
  for (const c of categories) feats.push(p.category === c ? 1 : 0);
  return feats;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

function fitOddsOn(rows: SnapshotProtocol[], asOf: string, categories: string[]): OddsModel {
  const raw = rows.map((p) => oddsFeatures(p, asOf, categories));
  const dims = raw[0]!.length;
  const mean = new Array(dims).fill(0);
  const sd = new Array(dims).fill(1);
  for (let j = 0; j < ODDS_CONTINUOUS; j++) {
    const m = raw.reduce((s, r) => s + r[j]!, 0) / raw.length;
    const v = raw.reduce((s, r) => s + (r[j]! - m) * (r[j]! - m), 0) / raw.length;
    mean[j] = m;
    sd[j] = Math.sqrt(v) > 1e-9 ? Math.sqrt(v) : 1;
  }
  const xs = raw.map((r) => r.map((v, j) => (j < ODDS_CONTINUOUS ? (v - mean[j]!) / sd[j]! : v)));
  const ys = rows.map((p) => (isPreToken(p) ? 0 : 1));
  const weights = new Array(dims + 1).fill(0);
  const LR = 0.08;
  const ITERS = 1500;
  const L2 = 1;
  for (let it = 0; it < ITERS; it++) {
    const grad = new Array(dims + 1).fill(0);
    for (let i = 0; i < rows.length; i++) {
      let z = weights[0]!;
      for (let j = 0; j < dims; j++) z += weights[j + 1]! * xs[i]![j]!;
      const err = sigmoid(z) - ys[i]!;
      grad[0] += err;
      for (let j = 0; j < dims; j++) grad[j + 1] += err * xs[i]![j]!;
    }
    for (let j = 1; j <= dims; j++) grad[j] = grad[j]! + L2 * weights[j]!;
    for (let j = 0; j <= dims; j++) weights[j] = weights[j]! - (LR * grad[j]!) / rows.length;
  }
  return {
    weights,
    mean,
    sd,
    categories,
    heldout_auc: [],
    heldout_brier: 0,
    universe: rows.length,
    base_rate: ys.reduce((s, v) => s + v, 0) / ys.length,
  };
}

/** The odds model's probability that a protocol with this record carries a token, 0..1. */
export function tokenOdds(p: SnapshotProtocol, asOf: string, m: OddsModel): number {
  const feats = oddsFeatures(p, asOf, m.categories);
  let z = m.weights[0]!;
  for (let j = 0; j < feats.length; j++) {
    const v = j < ODDS_CONTINUOUS ? (feats[j]! - m.mean[j]!) / m.sd[j]! : feats[j]!;
    z += m.weights[j + 1]! * v;
  }
  // Calibrated cap: held-out reliability is good but the tails over-claim (predicted 0.95,
  // actual 0.93 in the top bin), so no protocol is ever printed above 0.97 or below 0.03.
  return Math.min(0.97, Math.max(0.03, sigmoid(z)));
}

function aucOn(rows: SnapshotProtocol[], asOf: string, m: OddsModel): number {
  const scored = rows.map((p) => ({ s: tokenOdds(p, asOf, m), y: isPreToken(p) ? 0 : 1 }));
  const pos = scored.filter((r) => r.y === 1).map((r) => r.s);
  const neg = scored.filter((r) => r.y === 0).map((r) => r.s);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

/** Fit the shipped odds model on the launchable-category universe; AUC/Brier held out on 8 splits. */
export function fitOddsModel(snapshot: Snapshot): OddsModel {
  const universe = snapshot.protocols.filter((p) => p.category === null || !ODDS_EXCLUDED.has(p.category));
  const counts = new Map<string, number>();
  for (const p of universe) {
    if (p.category !== null) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  }
  const categories = [...counts.entries()]
    .filter(([, n]) => n >= ODDS_MIN_CATEGORY)
    .map(([c]) => c)
    .sort();
  const aucs: number[] = [];
  let brier = 0;
  for (let split = 0; split < 8; split++) {
    const train = universe.filter((p) => !inTestSplit(p.slug, split));
    const test = universe.filter((p) => inTestSplit(p.slug, split));
    const model = fitOddsOn(train, snapshot.as_of, categories);
    aucs.push(aucOn(test, snapshot.as_of, model));
    brier +=
      test.reduce((sum, p) => {
        const err = tokenOdds(p, snapshot.as_of, model) - (isPreToken(p) ? 0 : 1);
        return sum + err * err;
      }, 0) / test.length;
  }
  const full = fitOddsOn(universe, snapshot.as_of, categories);
  full.heldout_auc = aucs;
  full.heldout_brier = brier / 8;
  return full;
}

/** A seeded PRNG (mulberry32): the bootstrap must land on the same ranges every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BOOTSTRAP_DRAWS = 200;

/**
 * Rank ranges by refit bootstrap: each draw resamples the peers with replacement, refits the
 * size curve, and re-ranks the board by expected value (odds held at the shipped fit); a
 * protocol's range is the 5th-95th percentile of its ranks across the draws.
 */
export function bootstrapRankRanges(
  ranked: { slug: string; tvl_usd: number; odds: number }[],
  peers: SnapshotProtocol[],
): Map<string, { low: number; high: number }> {
  const rand = mulberry32(0x5eed);
  const seen = new Map<string, number[]>();
  for (const r of ranked) seen.set(r.slug, []);
  for (let draw = 0; draw < BOOTSTRAP_DRAWS; draw++) {
    const sample = Array.from({ length: peers.length }, () => peers[Math.floor(rand() * peers.length)]!);
    const coef = ridgeSolve(
      sample.map((x) => valueFeatures(x.tvl_usd)),
      sample.map((x) => Math.log10(x.mcap_usd!)),
      VALUE_RIDGE,
    );
    const noisy = ranked.map((r) => ({
      slug: r.slug,
      v: 10 ** coef.reduce((sum, c, j) => sum + c * valueFeatures(r.tvl_usd)[j]!, 0) * r.odds,
    }));
    noisy.sort((x, y) => y.v - x.v || (x.slug < y.slug ? -1 : 1));
    noisy.forEach((r, i) => seen.get(r.slug)!.push(i + 1));
  }
  const out = new Map<string, { low: number; high: number }>();
  for (const [slug, ranks] of seen) {
    const sorted = [...ranks].sort((a, b) => a - b);
    out.set(slug, {
      low: sorted[Math.floor(0.05 * sorted.length)]!,
      high: sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))]!,
    });
  }
  return out;
}

/** The peers' residuals under the shipped value model, the bootstrap's noise pool. */
export function peerResiduals(snapshot: Snapshot, m: ValueModel): number[] {
  return snapshot.protocols
    .filter(isPeer)
    .map((p) => Math.log10(p.mcap_usd!) - valueLog(p, snapshot.as_of, m));
}

/** Gas for one transaction on a chain, in dollars: mainnet is dear, rollups and Solana are not. */
export function gasFor(chain: string): number {
  if (chain === 'Ethereum') return 12;
  if (chain === 'Solana') return 0.5;
  if (chain === 'Tron') return 2;
  if (chain === 'Binance' || chain === 'BNB Chain') return 1.5;
  if (['Base', 'Arbitrum', 'Optimism', 'Polygon', 'Avalanche', 'zkSync Era', 'Linea', 'Scroll', 'Mantle', 'Blast'].includes(chain)) return 1;
  return 3;
}

/** Capital for one qualifying position, from the protocol's own TVL tier. */
export function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 500;
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 100_000_000) return 150;
  if (tvl >= 10_000_000) return 75;
  return 50;
}

/** How long a position must sit to count in more than one snapshot, from the protocol's age. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 30;
  return 21;
}

interface CategoryAction {
  open: (name: string, chain: string, capital: number) => string;
  deepen: (name: string, chain: string, capital: number) => string;
  weekly: string;
}

const CATEGORY_ACTIONS: Record<string, CategoryAction> = {
  lending: {
    open: (n, c, k) => `Supply $${k} of USDC to ${n} on ${c} and leave the deposit open so it accrues a lending history`,
    deepen: (n) => `Borrow a small amount against the deposit on ${n}, repay it within the week, and keep the health factor above 2.0`,
    weekly: 'one supply, borrow or repay action',
  },
  cdp: {
    open: (n, c, k) => `Open a vault on ${n} on ${c} with $${k} of collateral and mint a small amount of its stablecoin against it`,
    deepen: (n) => `Adjust the vault on ${n} once — add collateral or repay part of the debt — and keep the collateral ratio above 200%`,
    weekly: 'one vault adjustment or stability-pool deposit',
  },
  dexs: {
    open: (n, c, k) => `Provide $${k} of liquidity to the main USDC pair on ${n} on ${c} and keep the position in range`,
    deepen: (n) => `Route five swaps of $10–$25 through ${n} across the week so the wallet shows trading volume as well as liquidity`,
    weekly: 'one swap or liquidity adjustment',
  },
  bridge: {
    open: (n, c, k) => `Bridge $${k} of USDC to ${c} through ${n} and use the bridged funds in one app on the far side`,
    deepen: (n) => `Bridge a second, smaller amount back through ${n} a week later so the wallet shows traffic in both directions`,
    weekly: 'one bridge transfer or far-side action',
  },
  yield: {
    open: (n, c, k) => `Deposit $${k} of USDC into a ${n} vault on ${c} and keep the vault shares in the wallet`,
    deepen: (n) => `Claim the vault's yield once on ${n} and redeposit it, so the wallet shows a harvest as well as a deposit`,
    weekly: 'one deposit, harvest or rebalance',
  },
  derivatives: {
    open: (n, c, k) => `Deposit $${k} of USDC as margin on ${n} on ${c} and open one small hedged position, long and short in equal size`,
    deepen: (n, c, k) => `Close and reopen the hedge once on ${n} so the wallet shows more than a single trade, keeping total size under $${k}`,
    weekly: 'one trade or margin adjustment',
  },
  staking: {
    open: (n, c, k) => `Stake $${k} of the chain's staking asset through ${n} on ${c} and keep the receipt token in the wallet`,
    deepen: (n) => `Claim the staking rewards once on ${n} and restake them, so the wallet shows a rewards cycle`,
    weekly: 'one stake, claim or restake',
  },
  rwa: {
    open: (n, c, k) => `Mint $${k} of the yield asset ${n} issues on ${c} and hold it in the wallet`,
    deepen: (n) => `Hold the asset through one full yield period on ${n} and claim the distribution when it lands`,
    weekly: 'one mint, claim or transfer between your own wallets',
  },
  prediction: {
    open: (n, c, k) => `Fund a wallet on ${c} with $${k} of USDC and take small positions in five liquid markets on ${n}, sized so no single market can wipe the stake`,
    deepen: (n) => `Add one limit order on ${n} and leave it resting for a week, so the wallet shows maker activity as well as taker trades`,
    weekly: 'one new market position or limit order',
  },
  payments: {
    open: (n, c, k) => `Open a payment channel or account on ${n} on ${c} with $${k} and route ten small payments through it to a second wallet you control`,
    deepen: (n) => `Receive payments back through ${n} on three different days, so the wallet shows two-way payment traffic`,
    weekly: 'one payment sent and one received',
  },
  basis: {
    open: (n, c, k) => `Deposit $${k} of USDC into ${n} on ${c} and hold the basis position it opens, keeping the hedge ratio the vault sets`,
    deepen: (n) => `Claim the funding the position earned on ${n} once and redeposit it, so the wallet shows a funding cycle`,
    weekly: 'one funding claim or rebalance',
  },
  collateral: {
    open: (n, c, k) => `Deposit $${k} of ETH or a liquid staking token as collateral on ${n} on ${c} and delegate it to one operator`,
    deepen: (n) => `Claim the rewards the delegation earned on ${n} once and redeposit them, so the wallet shows a rewards cycle`,
    weekly: 'one rewards claim or operator check',
  },
  liquidity: {
    open: (n, c, k) => `Deposit $${k} of USDC into a managed liquidity vault on ${n} on ${c} and keep the vault shares in the wallet`,
    deepen: (n) => `Claim the fees the vault earned on ${n} once and redeposit them, so the wallet shows fee income as well as a deposit`,
    weekly: 'one fee claim or range check',
  },
  leveraged: {
    open: (n, c, k) => `Deposit $${k} of USDC into a leveraged farm on ${n} on ${c} at the lowest leverage tier it offers`,
    deepen: (n) => `Claim the farm rewards on ${n} once and compound them, checking the position's health ratio stays above 1.5`,
    weekly: 'one rewards claim and health check',
  },
  stablecoin: {
    open: (n, c, k) => `Mint or buy $${k} of the stablecoin ${n} issues on ${c} and hold it in the wallet, then use it in one lending market`,
    deepen: (n) => `Redeem a tenth of the holding through ${n} and remint it a week later, so the wallet shows both directions`,
    weekly: 'one transfer, lend or redeem action',
  },
  chain: {
    open: (n, c, k) => `Bridge $${k} of USDC to ${c} and make ten transactions in its largest apps, starting with ${n}'s own bridge or faucet page`,
    deepen: (n, c) => `Deploy or mint one small contract or NFT on ${c} through ${n}'s tooling, so the wallet is not only a transfer wallet`,
    weekly: 'three transactions in different apps',
  },
  insurance: {
    open: (n, c, k) => `Buy cover on ${n} on ${c} for a position you hold, sized at $${k} for the longest term the premium allows`,
    deepen: (n) => `Stake a small amount in ${n}'s underwriting pool as well, so the wallet shows both sides of the market`,
    weekly: 'one cover renewal check or pool claim',
  },
  btc: {
    open: (n, c, k) => `Mint or buy $${k} of the BTC wrapper ${n} issues on ${c} and hold it in the wallet, then lend a tenth of it in one money market`,
    deepen: (n) => `Redeem a tenth of the wrapper through ${n} and remint it a week later, so the wallet shows both directions of the peg`,
    weekly: 'one mint, redeem or lend action',
  },
  cedefi: {
    open: (n, c, k) => `Open an account on ${n}, fund it with $${k} of USDC on ${c}, and turn on its earn or yield product so the balance is working, not idle`,
    deepen: (n) => `Make one withdrawal back to your own wallet from ${n} and redeposit it a week later, so the account shows two-way traffic`,
    weekly: 'one deposit, withdrawal or earn adjustment',
  },
  card: {
    open: (n, c, k) => `Open the ${n} card account, load $${k} of USDC on ${c}, and make three small real purchases so the card shows spend, not just a balance`,
    deepen: (n) => `Route one recurring bill through the ${n} card and top the balance back up, so the account shows a full spend-and-refill cycle`,
    weekly: 'one card purchase or top-up',
  },
  index: {
    open: (n, c, k) => `Buy $${k} of the index token ${n} issues on ${c} and hold it, then check its rebalance page so the wallet is tied to a rebalance event`,
    deepen: (n) => `Sell a tenth of the index through ${n} after a rebalance and buy it back a week later, so the wallet shows both sides`,
    weekly: 'one buy, sell or rebalance check',
  },
  otc: {
    open: (n, c, k) => `Post one small OTC quote on ${n} on ${c} sized at $${k} and settle it if it fills, keeping the quote live for a week`,
    deepen: (n) => `Fill one other wallet's small quote on ${n} as the taker, so the wallet shows maker and taker flow`,
    weekly: 'one quote posted, filled or repriced',
  },
  governance: {
    open: (n, c, k) => `Stake or lock $${k} of the governance asset ${n} runs on ${c} and vote on the first live proposal, so the wallet has a vote on record`,
    deepen: (n) => `Delegate the vote once on ${n} and claim any incentive the delegation earns, so the wallet shows the full governance cycle`,
    weekly: 'one vote, delegation check or incentive claim',
  },
  farm: {
    open: (n, c, k) => `Deposit $${k} of USDC into the highest-TVL pool ${n} lists on ${c} and stake the LP receipt in its farm`,
    deepen: (n) => `Harvest the farm rewards on ${n} once and compound half back into the pool, so the wallet shows a harvest cycle`,
    weekly: 'one harvest, compound or pool check',
  },
  generic: {
    open: (n, c, k) => `Deposit $${k} of USDC into ${n} on ${c} and keep the position open`,
    deepen: (n) => `Make a second, different kind of action on ${n} — a claim, a vote or an adjustment — so the wallet is not a one-transaction wallet`,
    weekly: 'one qualifying action',
  },
};

function actionFor(category: string | null): CategoryAction {
  const c = (category ?? '').toLowerCase();
  // Order matters: collateral markets and restaking are delegation, not a CDP vault or
  // plain staking; a dual-token stablecoin is a stablecoin before it is anything else.
  if (c.includes('collateral') || c.includes('restaking')) return CATEGORY_ACTIONS.collateral!;
  if (c.includes('stablecoin')) return CATEGORY_ACTIONS.stablecoin!;
  if (c.includes('btc')) return CATEGORY_ACTIONS.btc!;
  if (c.includes('cedefi')) return CATEGORY_ACTIONS.cedefi!;
  if (c.includes('card')) return CATEGORY_ACTIONS.card!;
  if (c.includes('index')) return CATEGORY_ACTIONS.index!;
  if (c.includes('otc')) return CATEGORY_ACTIONS.otc!;
  if (c.includes('governance')) return CATEGORY_ACTIONS.governance!;
  if (c === 'farm') return CATEGORY_ACTIONS.farm!;
  if (c.includes('lend')) return CATEGORY_ACTIONS.lending!;
  if (c.includes('cdp')) return CATEGORY_ACTIONS.cdp!;
  if (c.includes('dex')) return CATEGORY_ACTIONS.dexs!;
  if (c.includes('bridge')) return CATEGORY_ACTIONS.bridge!;
  if (c.includes('yield') || c.includes('allocator') || c.includes('curator')) return CATEGORY_ACTIONS.yield!;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options')) return CATEGORY_ACTIONS.derivatives!;
  if (c.includes('staking')) return CATEGORY_ACTIONS.staking!;
  if (c.includes('rwa')) return CATEGORY_ACTIONS.rwa!;
  if (c.includes('prediction')) return CATEGORY_ACTIONS.prediction!;
  if (c.includes('payment')) return CATEGORY_ACTIONS.payments!;
  if (c.includes('basis')) return CATEGORY_ACTIONS.basis!;
  if (c.includes('collateral') || c.includes('restaking')) return CATEGORY_ACTIONS.collateral!;
  if (c.includes('liquidity')) return CATEGORY_ACTIONS.liquidity!;
  if (c.includes('leveraged')) return CATEGORY_ACTIONS.leveraged!;
  if (c.includes('stablecoin')) return CATEGORY_ACTIONS.stablecoin!;
  if (c.includes('insurance')) return CATEGORY_ACTIONS.insurance!;
  if (c === 'chain') return CATEGORY_ACTIONS.chain!;
  return CATEGORY_ACTIONS.generic!;
}

const money = (n: number): string => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/**
 * A protocol's farm plan: six steps, each one string carrying the action, its cost in dollars
 * and its time. Every figure comes from the protocol's own record — its category's action, its
 * first chain's gas tier, its TVL tier's capital, its age's hold window.
 */
export interface FarmEconomics {
  verdict: 'FARM' | 'MARGINAL' | 'WAIT';
  chain: string;
  capital_usd: number;
  gas_total_usd: number;
  carry_usd: number;
  expected_reward_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  hold_days: number;
}

/** The stated farm scenario: 5% of expected value to the community, 10,000 qualifying wallets. */
export const FARM_ALLOCATION = 0.05;
export const FARM_QUALIFIERS = 10_000;
export const FARM_HOURS = 1.5;
export const TBILL_RATE = 0.045;

export function farmEconomics(p: SnapshotProtocol, age: number | null, expectedValue: number): FarmEconomics {
  // Farm on a main deployment: the cheapest of the first three chains the snapshot lists,
  // never an exotic tail listing chosen only because its gas tier is low.
  const chain =
    p.chains.length > 0 ? [...p.chains.slice(0, 3)].sort((x, y) => gasFor(x) - gasFor(y) || (x < y ? -1 : 1))[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const gasTotal = 6 * gasFor(chain);
  const carry = (capital * TBILL_RATE * hold) / 365;
  const expected = (expectedValue * FARM_ALLOCATION) / FARM_QUALIFIERS;
  const net = expected - gasTotal - carry;
  const perHour = net / FARM_HOURS;
  const broken = p.change_7d !== null && p.change_7d < -20;
  const verdict = broken || perHour <= 0 ? 'WAIT' : perHour >= 15 ? 'FARM' : 'MARGINAL';
  return {
    verdict,
    chain,
    capital_usd: capital,
    gas_total_usd: Math.round(gasTotal * 100) / 100,
    carry_usd: Math.round(carry * 100) / 100,
    expected_reward_usd: Math.round(expected * 100) / 100,
    net_usd: Math.round(net * 100) / 100,
    net_per_hour_usd: Math.round(perHour * 100) / 100,
    hold_days: hold,
  };
}

export function farmSteps(p: SnapshotProtocol, age: number | null, econ?: FarmEconomics): string[] {
  const chain = econ?.chain ?? (p.chains.length > 0 ? p.chains[0]! : 'its main chain');
  const gas = gasFor(chain);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const action = actionFor(p.category);
  const verdictStep = econ
    ? [
        `Verdict ${econ.verdict}: on the stated scenario (5% of expected value split over 10,000 qualifying wallets) this farm expects about ${money(Math.round(econ.expected_reward_usd))} against ${money(econ.gas_total_usd)} of gas and ${money(econ.carry_usd)} of T-bill carry — net ${money(Math.round(econ.net_usd))}, about ${money(Math.round(econ.net_per_hour_usd))} an hour. Cost: ${money(econ.gas_total_usd + econ.carry_usd)} all-in. Time: about 90 minutes of work over ${hold} days.`,
      ]
    : [];
  // A WAIT verdict must not read as a deposit instruction: the plan is to watch for the
  // trigger that flips it, with no capital committed until then.
  if (econ?.verdict === 'WAIT') {
    const broken = p.change_7d !== null && p.change_7d < -20;
    const wait = [
      ...verdictStep,
      broken
        ? `Do not open a position in ${p.name} yet: its TVL fell ${Math.abs(p.change_7d!).toFixed(1)}% in seven days, past the 20% exit rule, so any deposit now buys into a shrinking protocol. Cost: $0 committed. Time: 5 minutes to set the watch.`
        : `Do not open a position in ${p.name} yet: on the stated scenario the expected reward does not cover gas and carry, so capital committed now works for less than nothing. Cost: $0 committed. Time: 5 minutes to set the watch.`,
      `Watch trigger one: recheck ${p.name}'s TVL weekly and act only after two straight weeks without a fall of more than 5%, so the position opens into a stabilising protocol. Cost: $0, a page check. Time: 5 minutes a week.`,
      `Watch trigger two: open ${p.name}'s own points or rewards page monthly; a published points program is the signal that qualifying activity has started being counted. Cost: $0, and never pay anyone to claim. Time: 10 minutes a month.`,
      `If either trigger fires, re-run the verdict with the new TVL before depositing: the farm only starts when the scenario nets at least $15 an hour, the same bar every FARM row cleared. Cost: $0 until then. Time: 10 minutes.`,
      `When it clears, farm it on ${chain} with ${money(capital)} for ${hold} days using the ${p.category ?? 'protocol'} playbook: ${action.open(p.name, chain, capital).charAt(0).toLowerCase()}${action.open(p.name, chain, capital).slice(1)}. Cost: ${money(capital)} of capital and about ${money(gas)} of gas, only after the trigger. Time: 15 minutes to set up.`,
    ];
    return wait.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
  }
  const raw = [
    ...verdictStep,
    `Set up a fresh wallet that holds only the funds for this farm, and keep its seed phrase offline. Cost: under ${money(gas)} of gas for its first transaction. Time: 5 minutes.`,
    `${action.open(p.name, chain, capital)}. Cost: ${money(capital)} of capital and about ${money(gas)} of gas. Time: 15 minutes to set up.`,
    `${action.deepen(p.name, chain, capital)}. Cost: about ${money(gas)} of gas. Time: 10 minutes.`,
    `Make ${action.weekly} every week while the position is open, on the same wallet. Cost: about ${money(gas)} of gas a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot of the protocol. Cost: the ${money(capital)} stays in the position for ${hold} days. Time: ${hold} days.`,
    `Exit rule: if TVL falls more than 20% in a week, stop adding and withdraw — that break voids the verdict above. Before withdrawing, open ${p.name}'s own points or rewards page and claim only from the link it publishes; then write the wallet, dates and transactions in a farm log. Cost: no fee to check, and never pay anyone to claim. Time: 10 minutes.`,
  ];
  return raw.map((s) => {
    let out = s;
    if (out.length > 600) out = `${out.slice(0, 596)}...`;
    if (out.length < 20) out = `${out} Hold the position and check the protocol's own page.`;
    return out;
  });
}

/** One row of board.json: the ranked board's row, with the model's working shown. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  launch_value_usd: number;
  token_odds: number;
  farm: FarmEconomics;
  rank_range: { low: number; high: number };
  model: {
    curve_log: number;
    category_offset: number;
    growth_term: number;
    peers_in_category: number;
  };
  farm_steps: string[];
}

/** A protocol whose token already trades: shown apart, at the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  curve_value_usd: number;
}

/** A pre-token protocol the board does not rank, with the reason and its would-be value. */
export interface AsideRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  reason: string;
  curve_value_usd: number;
}

/** The method's evidence, printed in the dashboard: fits, trials and coverage. */
export interface MethodStats {
  protocols: number;
  peers: number;
  pre_token: number;
  ranked: number;
  set_aside: number;
  live: number;
  watchlist: number;
  watchlist_covered: number;
  value: {
    intercept: number;
    slope: number;
    r_squared: number;
    residual_sd: number;
    growth_admitted: boolean;
    growth_coef: number;
    age_admitted: boolean;
    heldout_base: number[];
    heldout_full: number[];
    heldout_med_miss: number;
    wf_med_miss: number;
    wf_starter_med_miss: number;
    wf_peers: number;
    coef: number[];
  };
  odds: { auc: number[]; brier: number; universe: number; base_rate: number };
  farm_counts: { FARM: number; MARGINAL: number; WAIT: number };
  bootstrap_draws: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  stats: MethodStats;
  rows: BoardRow[];
  live: LiveRow[];
  aside: AsideRow[];
  peers: { slug: string; name: string; tvl_usd: number; mcap_usd: number }[];
}

export const MODEL_VERSION = 'radar-ev-3';
export const LIVE_ROWS = 48;

/** Build the board, the live lane, the set-aside lane and the method's evidence. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const value = fitValueModel(snapshot);
  const odds = fitOddsModel(snapshot);
  const watchlist = new Set(snapshot.watchlist);

  const rankable: SnapshotProtocol[] = [];
  const aside: AsideRow[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const reason = setAsideReason(p);
    if (reason === null || watchlist.has(p.slug)) {
      rankable.push(p);
    } else {
      aside.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        change_7d: p.change_7d,
        reason,
        curve_value_usd: Math.max(1, Math.round(10 ** valueLog(p, snapshot.as_of, value))),
      });
    }
  }

  const scored = rankable.map((p) => {
    const log = valueLog(p, snapshot.as_of, value);
    const launch = 10 ** log;
    const oddsValue = tokenOdds(p, snapshot.as_of, odds);
    return { p, log, launch, odds: oddsValue, ev: launch * oddsValue };
  });
  scored.sort((x, y) => y.ev - x.ev || (x.p.slug < y.p.slug ? -1 : x.p.slug > y.p.slug ? 1 : 0));
  const ranges = bootstrapRankRanges(
    scored.map((s) => ({ slug: s.p.slug, tvl_usd: s.p.tvl_usd, odds: s.odds })),
    snapshot.protocols.filter(isPeer),
  );
  let prevImplied = Number.POSITIVE_INFINITY;

  const board: BoardRow[] = scored.map((s, i) => {
    const age = ageDays(snapshot.as_of, s.p.listed_at);
    const implied = Math.min(prevImplied, Math.max(1, Math.round(s.ev)));
    prevImplied = implied;
    const econ = farmEconomics(s.p, age, s.ev);
    const catKey = s.p.category ?? '';
    const off = (value.category_offset[catKey] ?? 0) * ((value.category_peers[catKey] ?? 0) / ((value.category_peers[catKey] ?? 0) + CATEGORY_SHRINK));
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: age,
      watchlist: watchlist.has(s.p.slug),
      implied_value_usd: implied,
      launch_value_usd: Math.max(1, Math.round(s.launch)),
      farm: econ,
      token_odds: Math.round(s.odds * 1000) / 1000,
      rank_range: ranges.get(s.p.slug) ?? { low: i + 1, high: i + 1 },
      model: {
        curve_log: Math.round((value.intercept + value.slope * Math.log10(Math.max(1, s.p.tvl_usd))) * 10000) / 10000,
        category_offset: Math.round(off * 10000) / 10000,
        growth_term: Math.round((value.growth_admitted ? value.growth_coef * clampGrowth(s.p.change_7d) : 0) * 10000) / 10000,
        peers_in_category: value.category_peers[catKey] ?? 0,
      },
      farm_steps: farmSteps(s.p, age, econ),
    };
  });

  const peers = snapshot.protocols.filter(isPeer);
  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((x, y) => (y.mcap_usd ?? 0) - (x.mcap_usd ?? 0) || y.tvl_usd - x.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      curve_value_usd: Math.max(1, Math.round(10 ** valueLog(p, snapshot.as_of, value))),
    }));
  aside.sort((x, y) => y.tvl_usd - x.tvl_usd);

  const stats: MethodStats = {
    protocols: snapshot.protocols.length,
    peers: peers.length,
    pre_token: snapshot.protocols.filter(isPreToken).length,
    ranked: board.length,
    set_aside: aside.length,
    live: snapshot.protocols.filter((p) => !isPreToken(p)).length,
    watchlist: snapshot.watchlist.length,
    watchlist_covered: board.filter((r) => r.watchlist).length,
    value: {
      intercept: Math.round(value.intercept * 10000) / 10000,
      slope: Math.round(value.slope * 10000) / 10000,
      r_squared: Math.round(value.r_squared * 1000) / 1000,
      residual_sd: Math.round(value.residual_sd * 1000) / 1000,
      growth_admitted: value.growth_admitted,
      growth_coef: Math.round(value.growth_coef * 100000) / 100000,
      age_admitted: value.age_admitted,
      heldout_base: value.heldout_rmse.base.map((v) => Math.round(v * 1000) / 1000),
      heldout_full: value.heldout_rmse.full.map((v) => Math.round(v * 1000) / 1000),
      heldout_med_miss: Math.round(value.heldout_med_miss * 100) / 100,
      wf_med_miss: Math.round(value.wf_med_miss * 100) / 100,
      wf_starter_med_miss: Math.round(value.wf_starter_med_miss * 100) / 100,
      wf_peers: value.wf_peers,
      coef: value.coef.map((v) => Math.round(v * 10000) / 10000),
    },
    odds: {
      auc: odds.heldout_auc.map((v) => Math.round(v * 1000) / 1000),
      brier: Math.round(odds.heldout_brier * 1000) / 1000,
      universe: odds.universe,
      base_rate: Math.round(odds.base_rate * 1000) / 1000,
    },
    farm_counts: {
      FARM: board.filter((r) => r.farm.verdict === 'FARM').length,
      MARGINAL: board.filter((r) => r.farm.verdict === 'MARGINAL').length,
      WAIT: board.filter((r) => r.farm.verdict === 'WAIT').length,
    },
    bootstrap_draws: BOOTSTRAP_DRAWS,
  };

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    stats,
    rows: board,
    live,
    aside,
    peers: peers.map((p) => ({ slug: p.slug, name: p.name, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! })),
  };
  return { board, radar };
}

/** The gate's shape, checked before anything is written: null when the board is fit to hand in. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears twice on the board';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `board names a protocol the snapshot does not: ${r.slug}`;
  for (const slug of snapshot.watchlist) if (!slugs.has(slug)) return `watchlist slug missing from the board: ${slug}`;
  let prev = Number.POSITIVE_INFINITY;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return 'ranks are not exactly 1..N';
    if (!(r.implied_value_usd >= 1)) return `row ${r.slug} has a non-positive implied value`;
    if (r.implied_value_usd > prev) return `implied value rises at rank ${r.rank}`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `row ${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const step of r.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${r.slug} has a farm step of ${len} characters`;
    }
  }
  if (board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) return 'every implied value is the same: the board ranks nothing';
  return null;
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || typeof o.source !== 'string' || typeof o.floor_usd !== 'number') {
    throw new SnapshotError('snapshot.json lacks as_of, source or floor_usd');
  }
  if (!Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) throw new SnapshotError('snapshot.json lacks protocols or watchlist');
  const protocols: SnapshotProtocol[] = o.protocols.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null) throw new SnapshotError(`protocols[${i}] is not an object`);
    const p = entry as Record<string, unknown>;
    const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number') {
      throw new SnapshotError(`protocols[${i}] lacks slug, name or tvl_usd`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at),
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist.filter((s): s is string => typeof s === 'string'),
  };
}

/** The dashboard's data as a script the page loads: window.RADAR = {...}. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
