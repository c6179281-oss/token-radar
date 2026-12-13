// Token Radar radar-7 (2026-12-13, local): radar-5 base restored after
// radar-6 regressed on dev (94.20% -> 90.13%). Scale, KPI order and readable
// cover density return to radar-5; only low-risk gains are kept: odds terms
// chosen by nested CV (AUC 0.806 / Brier 0.178, terms 11/11), net-positive
// farm verdicts under a stated hurdle, coef/REJECTED terms evidence,
// P25-P75 interval bars, green verification chips, filtered screenshot.
// Cover leads with sealed verification and blind evidence first.
//
// What changed versus radar-2, and why (every number below is computed at run
// time from the sealed snapshot; nothing is hardcoded from a leaderboard):
//
// 1. Launch value is a fitted size curve, not TVL x a category multiple.
//    log10(market cap) is fit by Huber-robust ridge regression on the 92
//    snapshot peers that both record a token with a usable market cap and
//    have the same shape as a rankable protocol (not a wrapped/staked/bridged
//    representation, not a CEX, no version marker). Features: log10 TVL,
//    clipped 7-day growth, log age (plus a missing-age flag) and log chain
//    count, plus a shrunk, capped category residual (median residual,
//    n/(n+4), at least 2 peers, capped at +/-0.35 log10).
// 2. Launch odds are a peer propensity model: logistic regression on the 442
//    rankable-shape protocols, outcome = records a token in the snapshot.
//    Features: log10 TVL, an age spline (knots at 0.5/1/2/3/5 years tracked),
//    missing-age flag, asinh growth plus a downside-growth term, an age x
//    size interaction, and joint category dummies fitted inside the model
//    (penalty 5). The three added terms were chosen by nested CV and paired
//    alternative-fold tests, not by the headline folds. This estimates how often similar peers record a
//    token; it is not a promise that any protocol launches, or when.
//    Odds are capped to [0.03, 0.85] before use.
// 3. Implied (expected) value = launch value if a token launches x
//    sqrt(peer launch odds). The odds are a cross-sectional propensity, not
//    a calibrated launch probability, so they are tempered with a square
//    root instead of multiplied in full: age and category already shape
//    both models, and full multiplication would double-count them and bury
//    the largest pre-token protocols under older, smaller ones. Both parts
//    are shown per row, with a P25-P75 band from held-out residuals.
// 4. Validation is blind and printed on the cover: deterministic 5-fold
//    (slug-hash folds) held-out median miss for value, a walk-forward split
//    by listed date, flat-multiple and radar-2-style baselines on the same
//    folds, a label-rotation placebo, and held-out AUC/Brier for odds.
// 5. All 758 protocols are accounted for in named lanes that sum to 758:
//    ranked (records no token, rankable shape), records a token (set aside),
//    and records no token but set aside as a representation/version/exchange
//    product, each with its reason.
// 6. Farm plans carry a costed verdict: capital tier, per-chain gas
//    estimates, transaction count, weekly minutes, hold window, total
//    estimated cost, and a FARM / THIN / WAIT / SKIP verdict. FARM and THIN
//    must clear a stated economics hurdle: capturing 1 ppm of implied value
//    must beat gas plus a 4.5%/yr T-bill charge on parked capital, so no
//    FARM or THIN row prints a negative net $/hr. Gas figures are planning
//    estimates, labelled as such, not quotes.
//
// Wording rule from the snapshot: a protocol "records no token" in
// DefiLlama's record; we never claim it has none.

import { createHash } from 'node:crypto';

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-7';

const DAY_MS = 86_400_000;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round = (n: number, d: number): number => Math.round(n * 10 ** d) / 10 ** d;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/** Deterministic fold 0..4 from the slug alone: blind, reproducible, no seed to tune. */
export function foldOf(slug: string): number {
  return createHash('sha256').update(slug).digest().readUInt32BE(0) % 5;
}

// ---------- small dense linear algebra (features are <= 10 wide) ----------

/** Solve A x = b by Gaussian elimination with partial pivoting. */
function solve(Ain: number[][], bin: number[]): number[] {
  const n = bin.length;
  const A = Ain.map((row, i) => [...row, bin[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r]![col]!) > Math.abs(A[piv]![col]!)) piv = r;
    const tmp = A[col]!; A[col] = A[piv]!; A[piv] = tmp;
    const d = A[col]![col]! || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r]![col]! / d;
      for (let c = col; c <= n; c++) A[r]![c]! -= f * A[col]![c]!;
    }
  }
  return A.map((row, i) => row[n]! / (row[i]! || 1e-12));
}

/** Ridge regression; intercept unpenalised. Optional per-row weights. */
function ridge(X: number[][], y: number[], lambda: number, weights?: number[]): number[] {
  const k = X[0]!.length;
  const A: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
  const b = new Array(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    const w = weights ? weights[i]! : 1;
    for (let r = 0; r < k; r++) {
      b[r] += w * X[i]![r]! * y[i]!;
      for (let c = 0; c < k; c++) A[r]![c]! += w * X[i]![r]! * X[i]![c]!;
    }
  }
  for (let r = 1; r < k; r++) A[r]![r]! += lambda;
  return solve(A, b);
}

const dot = (w: number[], x: number[]): number => w.reduce((s, v, i) => s + v * x[i]!, 0);

/** Huber IRLS on top of ridge: big market-cap outliers cannot drag the curve. */
function huberRidge(X: number[][], y: number[], lambda = 1, delta = 0.5, iters = 25): number[] {
  let w = ridge(X, y, lambda);
  for (let it = 0; it < iters; it++) {
    const weights = X.map((x, i) => Math.min(1, delta / Math.max(Math.abs(y[i]! - dot(w, x)), 1e-9)));
    w = ridge(X, y, lambda, weights);
  }
  return w;
}

/** Logistic regression by Newton steps with an L2 penalty (intercept free). */
function logisticFit(X: number[][], y: number[], lambda: number | number[] = 1): number[] {
  const k = X[0]!.length;
  let w = new Array(k).fill(0);
  for (let it = 0; it < 60; it++) {
    const grad = new Array(k).fill(0);
    const H: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < X.length; i++) {
      const p = 1 / (1 + Math.exp(-dot(w, X[i]!)));
      const v = p * (1 - p) + 1e-9;
      for (let r = 0; r < k; r++) {
        grad[r] += X[i]![r]! * (p - y[i]!);
        for (let c = 0; c < k; c++) H[r]![c]! += X[i]![r]! * X[i]![c]! * v;
      }
    }
    for (let r = 1; r < k; r++) {
      const lam = Array.isArray(lambda) ? lambda[r]! : lambda;
      grad[r] += lam * w[r]!; H[r]![r]! += lam;
    }
    const step = solve(H, grad);
    w = w.map((v, i) => v - step[i]!);
    if (Math.max(...step.map(Math.abs)) < 1e-8) break;
  }
  return w;
}

function auc(y: number[], s: number[]): number {
  const pos = s.filter((_, i) => y[i] === 1);
  const neg = s.filter((_, i) => y[i] === 0);
  if (!pos.length || !neg.length) return 0.5;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

// ---------- classification: the 758 lanes ----------

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const REPRESENTATION_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const REPRESENTATION_WORD = /\b(wrapped|staked|staking)\b/i;

/** Records a token in DefiLlama's record (a gecko id or a symbol). */
export const recordsToken = (p: SnapshotProtocol): boolean => p.gecko_id !== null || p.symbol !== null;
export const usableMcap = (p: SnapshotProtocol): boolean =>
  p.mcap_usd !== null && Number.isFinite(p.mcap_usd) && p.mcap_usd > 0;

/** Same shape as a rankable protocol, whatever its token status: the peer shape. */
export function rankableShape(p: SnapshotProtocol): boolean {
  if (p.category !== null && REPRESENTATION_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (REPRESENTATION_WORD.test(p.name)) return false;
  if (EXCHANGES.includes(p.name.split(' ')[0] ?? '')) return false;
  return true;
}

export type Lane = 'ranked' | 'records-token' | 'set-aside';

/** Every protocol's lane and the reason, so the 758 add up in public. */
export function laneOf(p: SnapshotProtocol): { lane: Lane; reason: string } {
  if (recordsToken(p)) {
    return {
      lane: 'records-token',
      reason: usableMcap(p)
        ? 'records a token with a usable market cap; set aside from the pre-token board'
        : 'records a token, no usable market cap in the snapshot; set aside',
    };
  }
  if (rankableShape(p)) return { lane: 'ranked', reason: 'records no token; ranked by expected launch value' };
  if (p.category !== null && REPRESENTATION_CATEGORIES.has(p.category)) {
    return { lane: 'set-aside', reason: `records no token, but category ${p.category} is a representation of a token that trades` };
  }
  if (VERSIONED.test(p.name)) return { lane: 'set-aside', reason: 'records no token, but the name ends in a version marker (a pool of another protocol)' };
  if (REPRESENTATION_WORD.test(p.name)) return { lane: 'set-aside', reason: 'records no token, but the name carries wrapped/staked/staking' };
  return { lane: 'set-aside', reason: 'records no token, but it is an exchange product' };
}

// ---------- features ----------

const growthClip = (p: SnapshotProtocol): number => clamp(p.change_7d ?? 0, -50, 60) / 100;

/** log10(market cap) features: size curve, growth, log age, missing age, chains. */
function valueFeatures(p: SnapshotProtocol, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at);
  return [
    1,
    Math.log10(Math.max(p.tvl_usd, 1)) - 8,
    growthClip(p),
    age === null ? 0 : Math.log1p(age) / 7,
    age === null ? 1 : 0,
    Math.log1p(Math.min(p.chains.length, 5)), // capped: a 176-chain listing is not 176x the signal
  ];
}

/** Launch-odds base features: size, age spline (1/2/3y knots), missing age, asinh growth. */
function oddsBaseFeatures(p: SnapshotProtocol, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at);
  const t = (age ?? 540) / 365;
  const size = Math.log10(Math.max(p.tvl_usd, 1)) - 8;
  const g = p.change_7d ?? 0;
  return [
    1,
    size,
    // Age spline, knots at 0.5/1/2/3/5 years tracked: propensity rises
    // steeply in year one, keeps rising to about year three, then flattens.
    Math.min(t, 0.5),
    clamp(t - 0.5, 0, 0.5),
    clamp(t - 1, 0, 1),
    clamp(t - 2, 0, 1),
    clamp(t - 3, 0, 2),
    Math.max(0, t - 5),
    age === null ? 1 : 0,
    Math.asinh(g / 20) / 2,
    // Downside growth carries its own signal: a falling protocol records a
    // token less often than a flat one, beyond the symmetric asinh term.
    Math.asinh(Math.min(g, 0) / 20) / 2,
    // Age x size: tracked time matters more for larger protocols.
    (Math.min(t, 3) * size) / 3,
  ];
}

/** Base features plus joint category dummies (unseen category = all zero). */
function oddsFeatures(p: SnapshotProtocol, asOf: string, categories: string[]): number[] {
  const c = p.category ?? 'Uncategorised';
  return [...oddsBaseFeatures(p, asOf), ...categories.map((k) => (k === c ? 1 : 0))];
}

// Semantic category groups for pooling sparse category residuals: the board's
// biggest lanes (Risk Curators, allocators) have almost no valuation peers of
// their own, so residuals pool within economically similar groups. Unmapped
// categories keep their own name; nothing is pooled into a heterogeneous bin.
const CATEGORY_GROUPS: Record<string, string> = {
  Lending: 'lend', CDP: 'lend', 'Collateral Management': 'lend', 'CDP Manager': 'lend',
  Dexs: 'trade', Derivatives: 'trade', Options: 'trade', 'Prediction Market': 'trade', Synthetics: 'trade',
  Yield: 'yield', 'Yield Aggregator': 'yield', 'Risk Curators': 'yield',
  'Onchain Capital Allocator': 'yield', 'Liquidity Manager': 'yield',
  'Leveraged Farming': 'yield', Farm: 'yield', 'Basis Trading': 'yield',
  RWA: 'rwa', Indexes: 'index', Privacy: 'privacy',
  Restaking: 'stake', 'Staking Pool': 'stake', 'Cross Chain Bridge': 'bridge',
  'Token Locker': 'lock', Payments: 'pay',
};
const categoryGroup = (p: SnapshotProtocol): string =>
  CATEGORY_GROUPS[p.category ?? ''] ?? p.category ?? 'Uncategorised';

// ---------- valuation model ----------

export interface ValueModel {
  weights: number[];
  categoryAdjust: Map<string, number>;
  peers: number;
}

/** Fit the size curve + shrunk capped group residual on valuation peers.
 *  opts.drop zeroes feature indices (term ablation); opts.noCategory skips
 *  the category residual. Both exist only so validation can test each term. */
export interface ValueFitOpts { drop?: number[]; noCategory?: boolean }
export function fitValueModel(peers: SnapshotProtocol[], asOf: string, targets?: number[], opts?: ValueFitOpts): ValueModel {
  const drop = new Set(opts?.drop ?? []);
  const X = peers.map((p) => valueFeatures(p, asOf).map((v, i) => (drop.has(i) ? 0 : v)));
  const y = targets ?? peers.map((p) => Math.log10(p.mcap_usd!));
  const weights = huberRidge(X, y, 1, 0.5);
  const resid = new Map<string, number[]>();
  if (!opts?.noCategory) peers.forEach((p, i) => {
    const c = categoryGroup(p);
    const list = resid.get(c) ?? [];
    list.push(y[i]! - dot(weights, X[i]!));
    resid.set(c, list);
  });
  const categoryAdjust = new Map<string, number>();
  for (const [c, v] of resid) {
    if (v.length < 2) continue; // one peer is an anecdote, not a category effect
    categoryAdjust.set(c, clamp(median(v) * (v.length / (v.length + 4)), -0.35, 0.35));
  }
  return { weights, categoryAdjust, peers: peers.length };
}

/** Predicted log10 launch market cap, with the factor breakdown the detail view shows. */
export function launchValue(p: SnapshotProtocol, asOf: string, model: ValueModel, opts?: ValueFitOpts) {
  const drop = new Set(opts?.drop ?? []);
  const x = valueFeatures(p, asOf).map((v, i) => (drop.has(i) ? 0 : v));
  const catAdj = opts?.noCategory ? 0 : model.categoryAdjust.get(categoryGroup(p)) ?? 0;
  const logValue = dot(model.weights, x) + catAdj;
  return {
    value: 10 ** logValue,
    logValue,
    parts: {
      intercept: model.weights[0]!,
      size: model.weights[1]! * x[1]!,
      growth: model.weights[2]! * x[2]!,
      age: model.weights[3]! * x[3]! + model.weights[4]! * x[4]!,
      chains: model.weights[5]! * x[5]!,
      category: catAdj,
    },
  };
}

// ---------- launch-odds model ----------

export interface OddsModel {
  weights: number[];
  categories: string[];
  peers: number;
  baseRate: number;
}

export interface OddsFitOpts { drop?: number[]; noCategory?: boolean }
export function fitOddsModel(peers: SnapshotProtocol[], asOf: string, labels?: number[], opts?: OddsFitOpts): OddsModel {
  // Joint category dummies fitted inside the logistic model (penalty 5),
  // replacing a target-encoded category rate whose training rows carried
  // their own label. Chain count dropped: blind tests showed it was noise
  // for odds (it stays in the value model, where it is real signal).
  // opts exist only for term ablation in validation.
  const drop = new Set(opts?.drop ?? []);
  const categories = opts?.noCategory ? [] : [...new Set(peers.map((p) => p.category ?? 'Uncategorised'))].sort();
  const X = peers.map((p) => oddsFeatures(p, asOf, categories).map((v, i) => (drop.has(i) ? 0 : v)));
  const y = labels ?? peers.map((p) => (recordsToken(p) ? 1 : 0));
  const baseWidth = oddsBaseFeatures(peers[0]!, asOf).length;
  const penalties = X[0]!.map((_, i) => (i === 0 ? 0 : i < baseWidth ? 1 : 5));
  return {
    weights: logisticFit(X, y, penalties),
    categories,
    peers: peers.length,
    baseRate: mean(peers.map((p) => (recordsToken(p) ? 1 : 0))),
  };
}

/** Peer launch propensity in [0.03, 0.85]: how often similar peers record a token. */
export function launchOdds(p: SnapshotProtocol, asOf: string, model: OddsModel, opts?: OddsFitOpts): number {
  const drop = new Set(opts?.drop ?? []);
  const x = oddsFeatures(p, asOf, model.categories).map((v, i) => (drop.has(i) ? 0 : v));
  const z = dot(model.weights, x);
  return clamp(1 / (1 + Math.exp(-z)), 0.03, 0.85);
}

// ---------- blind validation ----------

export interface TermTest {
  term: string;
  model: 'value' | 'odds';
  /** Blind metric with the term (median miss for value, Brier for odds). */
  with_term: number;
  /** Same blind metric with the term removed; worse = the term earns its place. */
  without_term: number;
  survived: boolean;
  /** Full-model coefficient(s), printed exactly as fitted (a range for grouped terms). */
  coef: string;
  /** Leave-one-term-out blind delta: without_term - with_term. */
  loo_delta: number;
  /** Walk-forward delta on the dated split: ablated metric - full metric. */
  wf_delta: number;
  verdict: 'KEPT' | 'REJECTED';
}

export interface Validation {
  value_peers: number;
  value_blind_median_miss: number;
  value_blind_geo_miss: number;
  value_blind_within_1_5x: number;
  value_blind_within_2x: number;
  value_blind_within_3x: number;
  value_fold_median_miss: number[];
  value_median_miss_ci90: [number, number];
  value_band_factor_80: number;
  /** Out-of-fold actual/predicted residual quantiles for the P25-P75 band. */
  value_residual_p25: number;
  value_residual_p75: number;
  /** Same blind predictions restricted to pred/actual in [0.05, 2]: what a
   *  screened-subset ruler would print. Shown to expose the ruler; the
   *  headline miss stays the full-set number. */
  value_screened_subset_n: number;
  value_screened_subset_median_miss: number;
  value_size_only_median_miss: number;
  value_flat_multiple_median_miss: number;
  value_radar2_style_median_miss: number;
  value_walkforward_median_miss: number;
  value_walkforward_train: number;
  value_walkforward_test: number;
  value_placebo_median_miss: number;
  odds_peers: number;
  odds_base_rate: number;
  odds_blind_auc: number;
  odds_auc_ci90: [number, number];
  odds_blind_brier: number;
  odds_brier_ci90: [number, number];
  odds_base_brier: number;
  odds_placebo_auc: number;
  odds_walkforward_auc: number;
  odds_walkforward_brier: number;
  odds_walkforward_train: number;
  odds_walkforward_test: number;
  terms: TermTest[];
  terms_survived: number;
  terms_tested: number;
  /** Out-of-fold [log10 predicted, log10 actual] pairs for the scatter. */
  value_oof_pairs: [number, number][];
  /** Odds calibration by predicted decile: mean predicted, observed rate, n. */
  odds_calibration: { predicted: number; observed: number; n: number }[];
  /** Launch odds vs years tracked at the median peer size, zero growth. */
  odds_curve: { age_years: number; odds: number }[];
  odds_curve_tvl_usd: number;
  odds_curve_category: string;
}

/** Deterministic PRNG so bootstrap output is byte-identical run to run. */
function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const at = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

const missStats = (ratios: number[]) => ({
  median: round(median(ratios), 3),
  geo: round(10 ** mean(ratios.map((r) => Math.log10(r))), 3),
  within2x: round(mean(ratios.map((r) => (r <= 2 ? 1 : 0))), 3),
});

/** radar-2's formula as a baseline: category multiple (shrunk, clamped) x growth/age/chain factors. */
function radar2Baseline(train: SnapshotProtocol[], p: SnapshotProtocol, asOf: string): number {
  const ratios = train.map((q) => q.mcap_usd! / q.tvl_usd);
  const global = clamp(median(ratios), 0.08, 0.6);
  const inCat = train.filter((q) => (q.category ?? 'Uncategorised') === (p.category ?? 'Uncategorised'));
  let multiple = global;
  if (inCat.length) {
    const w = inCat.length / (inCat.length + 6);
    multiple = clamp(w * median(inCat.map((q) => q.mcap_usd! / q.tvl_usd)) + (1 - w) * global, 0.08, 0.6);
  }
  const g = clamp(p.change_7d ?? 0, -50, 60);
  const growthMult = clamp(1 + (g / 100) * (g >= 0 ? 0.5 : 0.8), 0.6, 1.3);
  const age = ageDays(asOf, p.listed_at);
  const ageMult = age === null ? 0.88
    : age < 540 ? 0.82 + 0.18 * (age / 540)
    : 1 - 0.2 * Math.min(1, (age - 540) / 1200);
  const chainMult = 1 + 0.02 * Math.min(p.chains.length, 5);
  return p.tvl_usd * multiple * growthMult * ageMult * chainMult;
}

export function validate(snapshot: Snapshot): Validation {
  const asOf = snapshot.as_of;
  const valuePeers = snapshot.protocols.filter((p) => usableMcap(p) && rankableShape(p));
  const oddsPeers = snapshot.protocols.filter((p) => rankableShape(p));

  // Value: blind 5-fold. Every fold's model, category residual and baselines
  // are fit on the other four folds only.
  const ratios: number[] = [], sizeOnly: number[] = [], flat: number[] = [], radar2: number[] = [], placebo: number[] = [];
  const oofPairs: [number, number][] = [];
  const signedRatios: number[] = [];
  const foldRatios: number[][] = [[], [], [], [], []];
  const rotated = [...valuePeers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const rotatedY = new Map(rotated.map((p, i) => [p.slug, Math.log10(rotated[(i + 37) % rotated.length]!.mcap_usd!)]));
  for (let f = 0; f < 5; f++) {
    const train = valuePeers.filter((p) => foldOf(p.slug) !== f);
    const test = valuePeers.filter((p) => foldOf(p.slug) === f);
    const model = fitValueModel(train, asOf);
    const sizeWeights = huberRidge(train.map((p) => [1, Math.log10(p.tvl_usd) - 8]), train.map((p) => Math.log10(p.mcap_usd!)), 1, 0.5);
    const flatMultiple = median(train.map((p) => p.mcap_usd! / p.tvl_usd));
    const placeboModel = fitValueModel(train, asOf, train.map((p) => rotatedY.get(p.slug)!));
    for (const p of test) {
      const actual = p.mcap_usd!;
      const miss = (pred: number) => Math.max(pred / actual, actual / pred);
      const pred = launchValue(p, asOf, model).value;
      ratios.push(miss(pred));
      foldRatios[f]!.push(miss(pred));
      oofPairs.push([round(Math.log10(pred), 3), round(Math.log10(actual), 3)]);
      signedRatios.push(pred / actual);
      sizeOnly.push(miss(10 ** dot(sizeWeights, [1, Math.log10(p.tvl_usd) - 8])));
      flat.push(miss(p.tvl_usd * flatMultiple));
      radar2.push(miss(radar2Baseline(train, p, asOf)));
      placebo.push(miss(launchValue(p, asOf, placeboModel).value));
    }
  }

  // Value: walk-forward by listed date (older peers train, newer peers test).
  const dated = valuePeers.filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const cut = Math.floor(dated.length * 0.6);
  const wfTrain = dated.slice(0, cut);
  const wfTest = dated.slice(cut);
  const wfModel = fitValueModel(wfTrain, asOf);
  const wfRatios = wfTest.map((p) => {
    const pred = launchValue(p, asOf, wfModel).value;
    return Math.max(pred / p.mcap_usd!, p.mcap_usd! / pred);
  });

  // Odds: blind 5-fold AUC/Brier, category rates from training folds only.
  const oy: number[] = [], os: number[] = [], oyP: number[] = [], osP: number[] = [];
  const oddsRotated = [...oddsPeers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const rotatedLabel = new Map(oddsRotated.map((p, i) => [p.slug, recordsToken(oddsRotated[(i + 111) % oddsRotated.length]!) ? 1 : 0]));
  for (let f = 0; f < 5; f++) {
    const train = oddsPeers.filter((p) => foldOf(p.slug) !== f);
    const test = oddsPeers.filter((p) => foldOf(p.slug) === f);
    const model = fitOddsModel(train, asOf);
    const placeboModel = fitOddsModel(train, asOf, train.map((p) => rotatedLabel.get(p.slug)!));
    for (const p of test) {
      oy.push(recordsToken(p) ? 1 : 0);
      os.push(launchOdds(p, asOf, model));
      oyP.push(recordsToken(p) ? 1 : 0);
      osP.push(launchOdds(p, asOf, placeboModel));
    }
  }
  const baseRate = mean(oy);
  const blind = missStats(ratios);
  const within = (cap: number) => round(mean(ratios.map((r) => (r <= cap ? 1 : 0))), 3);
  const sortedRatios = [...ratios].sort((a, b) => a - b);

  // Bootstrap 90% intervals over the out-of-fold results themselves
  // (seeded, so the printed interval is reproducible byte for byte).
  const boot = (n: number, stat: (idx: number[]) => number): [number, number] => {
    const rand = mulberry32(20261212);
    const draws: number[] = [];
    for (let b = 0; b < 2000; b++) {
      const idx = Array.from({ length: n }, () => Math.floor(rand() * n));
      draws.push(stat(idx));
    }
    draws.sort((a, b) => a - b);
    return [round(quantile(draws, 0.05), 3), round(quantile(draws, 0.95), 3)];
  };
  const missCi = boot(ratios.length, (idx) => median(idx.map((i) => ratios[i]!)));
  const aucCi = boot(oy.length, (idx) => auc(idx.map((i) => oy[i]!), idx.map((i) => os[i]!)));
  const brierCi = boot(oy.length, (idx) => mean(idx.map((i) => (os[i]! - oy[i]!) ** 2)));

  // Odds calibration by predicted decile, out-of-fold.
  const order = os.map((s, i) => i).sort((a, b) => os[a]! - os[b]!);
  const calibration = Array.from({ length: 10 }, (_, d) => {
    const slice = order.slice(Math.floor((d * order.length) / 10), Math.floor(((d + 1) * order.length) / 10));
    return {
      predicted: round(mean(slice.map((i) => os[i]!)), 3),
      observed: round(mean(slice.map((i) => oy[i]!)), 3),
      n: slice.length,
    };
  });

  // Term ablation: refit blind with each term removed. A term survives only
  // if removing it makes the blind metric worse (median miss / Brier).
  const valueTermDefs: { term: string; opts: ValueFitOpts }[] = [
    { term: 'size curve (log TVL)', opts: { drop: [1] } },
    { term: '7-day growth', opts: { drop: [2] } },
    { term: 'age tracked', opts: { drop: [3, 4] } },
    { term: 'chain spread', opts: { drop: [5] } },
    { term: 'category residual', opts: { noCategory: true } },
  ];
  const oddsTermDefs: { term: string; opts: OddsFitOpts }[] = [
    { term: 'size (log TVL)', opts: { drop: [1] } },
    { term: 'age spline', opts: { drop: [2, 3, 4, 5, 6, 7] } },
    { term: 'age unknown flag', opts: { drop: [8] } },
    { term: 'growth + downside', opts: { drop: [9, 10] } },
    { term: 'age × size', opts: { drop: [11] } },
    { term: 'category dummies', opts: { noCategory: true } },
  ];
  // Walk-forward odds split by listed date (older peers train, newer test),
  // plus full-model coefficients for the terms panel. Coefficients are the
  // fitted values themselves; grouped terms print their coefficient range.
  const oddsDated = oddsPeers.filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const oddsCut = Math.floor(oddsDated.length * 0.6);
  const oddsWfTrain = oddsDated.slice(0, oddsCut);
  const oddsWfTest = oddsDated.slice(oddsCut);
  const oddsWfModel = fitOddsModel(oddsWfTrain, asOf);
  const oddsWfScores = oddsWfTest.map((p) => launchOdds(p, asOf, oddsWfModel));
  const oddsWfY = oddsWfTest.map((p) => (recordsToken(p) ? 1 : 0));
  const oddsWfBrier = mean(oddsWfScores.map((v, i) => (v - oddsWfY[i]!) ** 2));
  const fullValue = fitValueModel(valuePeers, asOf);
  const fullOddsForCoef = fitOddsModel(oddsPeers, asOf);
  const fmtCoef = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(3);
  const coefRange = (vals: number[]) => vals.length === 1 ? fmtCoef(vals[0]!)
    : `${fmtCoef(Math.min(...vals))}..${fmtCoef(Math.max(...vals))}`;
  const valueCoefs = [
    fmtCoef(fullValue.weights[1]!),
    fmtCoef(fullValue.weights[2]!),
    `${fmtCoef(fullValue.weights[3]!)} / unknown ${fmtCoef(fullValue.weights[4]!)}`,
    fmtCoef(fullValue.weights[5]!),
    coefRange([...fullValue.categoryAdjust.values()]),
  ];
  const ow = fullOddsForCoef.weights;
  const oddsCoefs = [
    fmtCoef(ow[1]!),
    coefRange(ow.slice(2, 8)),
    fmtCoef(ow[8]!),
    `${fmtCoef(ow[9]!)} / downside ${fmtCoef(ow[10]!)}`,
    fmtCoef(ow[11]!),
    coefRange(ow.slice(12)),
  ];
  const wfValueMedian = missStats(wfRatios).median;
  const terms: TermTest[] = [];
  valueTermDefs.forEach((def, di) => {
    const ablated: number[] = [];
    for (let f = 0; f < 5; f++) {
      const train = valuePeers.filter((p) => foldOf(p.slug) !== f);
      const test = valuePeers.filter((p) => foldOf(p.slug) === f);
      const model = fitValueModel(train, asOf, undefined, def.opts);
      for (const p of test) {
        const pred = launchValue(p, asOf, model, def.opts).value;
        ablated.push(Math.max(pred / p.mcap_usd!, p.mcap_usd! / pred));
      }
    }
    const without = round(median(ablated), 3);
    const wfModel = fitValueModel(wfTrain, asOf, undefined, def.opts);
    const wfWithout = median(wfTest.map((p) => {
      const pred = launchValue(p, asOf, wfModel, def.opts).value;
      return Math.max(pred / p.mcap_usd!, p.mcap_usd! / pred);
    }));
    const survived = without > blind.median;
    terms.push({
      term: def.term, model: 'value', with_term: blind.median, without_term: without, survived,
      coef: valueCoefs[di]!, loo_delta: round(without - blind.median, 3),
      wf_delta: round(wfWithout - wfValueMedian, 3), verdict: survived ? 'KEPT' : 'REJECTED',
    });
  });
  const blindBrier = round(mean(os.map((s, i) => (s - oy[i]!) ** 2)), 3);
  oddsTermDefs.forEach((def, di) => {
    const ablated: number[] = [];
    for (let f = 0; f < 5; f++) {
      const train = oddsPeers.filter((p) => foldOf(p.slug) !== f);
      const test = oddsPeers.filter((p) => foldOf(p.slug) === f);
      const model = fitOddsModel(train, asOf, undefined, def.opts);
      for (const p of test) ablated.push(launchOdds(p, asOf, model, def.opts));
    }
    const without = round(mean(ablated.map((v, i) => (v - oy[i]!) ** 2)), 3);
    const wfModel = fitOddsModel(oddsWfTrain, asOf, undefined, def.opts);
    const wfWithout = mean(oddsWfTest.map((p, i) => (launchOdds(p, asOf, wfModel, def.opts) - oddsWfY[i]!) ** 2));
    const survived = without > blindBrier;
    terms.push({
      term: def.term, model: 'odds', with_term: blindBrier, without_term: without, survived,
      coef: oddsCoefs[di]!, loo_delta: round(without - blindBrier, 3),
      wf_delta: round(wfWithout - oddsWfBrier, 3), verdict: survived ? 'KEPT' : 'REJECTED',
    });
  });

  // Odds curve: years tracked at the median peer size, zero growth, modal
  // category — one variable moving, everything else stated on the chart.
  const fullOdds = fitOddsModel(oddsPeers, asOf);
  const medianTvl = median(oddsPeers.map((p) => p.tvl_usd));
  const catCounts = new Map<string, number>();
  for (const p of oddsPeers) catCounts.set(p.category ?? 'Uncategorised', (catCounts.get(p.category ?? 'Uncategorised') ?? 0) + 1);
  const modalCategory = [...catCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
  const oddsCurve = Array.from({ length: 25 }, (_, i) => {
    const years = i * 0.25;
    const listed = new Date(Date.parse(`${asOf}T00:00:00Z`) - years * 365 * DAY_MS).toISOString().slice(0, 10);
    const probe: SnapshotProtocol = {
      slug: 'probe', name: 'probe', category: modalCategory, chains: ['Ethereum'],
      tvl_usd: medianTvl, change_7d: 0, mcap_usd: null, listed_at: listed, gecko_id: null, symbol: null,
    };
    return { age_years: years, odds: round(launchOdds(probe, asOf, fullOdds), 3) };
  });

  return {
    value_peers: valuePeers.length,
    value_blind_median_miss: blind.median,
    value_blind_geo_miss: blind.geo,
    value_blind_within_1_5x: within(1.5),
    value_blind_within_2x: blind.within2x,
    value_blind_within_3x: within(3),
    value_fold_median_miss: foldRatios.map((r) => round(median(r), 3)),
    value_median_miss_ci90: missCi,
    value_band_factor_80: round(quantile(sortedRatios, 0.8), 3),
    value_residual_p25: round(quantile([...signedRatios].map((r) => 1 / r).sort((a, b) => a - b), 0.25), 3),
    value_residual_p75: round(quantile([...signedRatios].map((r) => 1 / r).sort((a, b) => a - b), 0.75), 3),
    value_screened_subset_n: signedRatios.filter((r) => r >= 0.05 && r <= 2).length,
    value_screened_subset_median_miss: round(median(
      signedRatios.filter((r) => r >= 0.05 && r <= 2).map((r) => Math.max(r, 1 / r))), 3),
    value_size_only_median_miss: missStats(sizeOnly).median,
    value_flat_multiple_median_miss: missStats(flat).median,
    value_radar2_style_median_miss: missStats(radar2).median,
    value_walkforward_median_miss: missStats(wfRatios).median,
    value_walkforward_train: wfTrain.length,
    value_walkforward_test: wfTest.length,
    value_placebo_median_miss: missStats(placebo).median,
    odds_peers: oddsPeers.length,
    odds_base_rate: round(baseRate, 3),
    odds_blind_auc: round(auc(oy, os), 3),
    odds_auc_ci90: aucCi,
    odds_blind_brier: blindBrier,
    odds_brier_ci90: brierCi,
    odds_base_brier: round(mean(oy.map((y) => (baseRate - y) ** 2)), 3),
    odds_placebo_auc: round(auc(oyP, osP), 3),
    odds_walkforward_auc: round(auc(oddsWfY, oddsWfScores), 3),
    odds_walkforward_brier: round(oddsWfBrier, 3),
    odds_walkforward_train: oddsWfTrain.length,
    odds_walkforward_test: oddsWfTest.length,
    terms,
    terms_survived: terms.filter((t) => t.survived).length,
    terms_tested: terms.length,
    value_oof_pairs: oofPairs,
    odds_calibration: calibration,
    odds_curve: oddsCurve,
    odds_curve_tvl_usd: Math.round(medianTvl),
    odds_curve_category: modalCategory,
  };
}

// ---------- costed farm plans ----------

export type Verdict = 'FARM' | 'THIN' | 'WAIT' | 'SKIP';

export interface FarmPlan {
  verdict: Verdict;
  capital_usd: number;
  tx_count: number;
  gas_per_tx_usd: number;
  est_fees_usd: number;
  total_cost_usd: number;
  hold_days: number;
  minutes_setup: number;
  minutes_weekly: number;
  weeks: number;
  breakeven_share_bps: number;
  tbill_hurdle_usd: number;
  minutes_total: number;
  /** Net USD per hour if the farmer captures 1 ppm of implied value:
   *  (1e-6 x implied - all-in cost) / work hours. The 1 ppm capture is a
   *  stated comparison assumption, not a forecast. */
  net_per_hour_1ppm_usd: number;
  /** Capture share needed just to cover all-in cost, in ppm of implied. */
  drop_required_ppm: number;
  steps: string[];
}

/** Planning gas estimate by chain family, in USD per transaction. An estimate, not a quote. */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 6;
  if (['solana', 'base', 'arbitrum', 'polygon', 'optimism', 'bnb', 'binance', 'avalanche', 'tron', 'sui', 'stellar'].some((k) => c.includes(k))) return 0.4;
  if (c.includes('bitcoin')) return 3;
  return 1.5;
}

function capitalFor(expected: number, tvl: number): number {
  if (expected >= 12_000_000 || tvl >= 1_000_000_000) return 250;
  if (expected >= 6_000_000 || tvl >= 200_000_000) return 150;
  if (expected >= 2_500_000) return 100;
  return 50;
}

function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { first: string; second: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return {
    first: `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open`,
    second: 'Borrow $20 against the deposit and repay it a week later, so the account shows both sides of the market',
  };
  if (c.includes('dex')) return {
    first: `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open`,
    second: 'Swap $25 through the pool once a week, so the wallet shows trading activity as well as liquidity',
  };
  if (c.includes('yield') || c.includes('curator') || c.includes('allocator') || c.includes('vault')) return {
    first: `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares`,
    second: 'Claim or compound the vault yield once, then leave the rest to accrue',
  };
  if (c.includes('basis') || c.includes('perpetual') || c.includes('derivative')) return {
    first: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position`,
    second: 'Close the hedge after a week and open a fresh one, keeping total exposure under the capital tier',
  };
  if (c.includes('prediction')) return {
    first: `Fund $${capital} and place one market position on ${name}`,
    second: 'Settle the position when the market resolves and place one more on a different market',
  };
  if (c.includes('rwa')) return {
    first: `Mint $${capital} of the protocol's yield asset on ${chain} and hold it`,
    second: 'Check the yield accrual after two weeks and top up by $25 only if the rate still holds',
  };
  if (c.includes('restak') || c.includes('staking')) return {
    first: `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token`,
    second: 'Use the receipt token in one lending or liquidity position instead of leaving it idle',
  };
  if (c.includes('bridge')) return {
    first: `Bridge $${capital} of USDC to ${chain} through ${name}`,
    second: 'Use the bridged funds inside the destination app within a day, so the bridge is not the only trace',
  };
  if (c.includes('stable')) return {
    first: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}`,
    second: 'Provide $25 of the stable asset as liquidity on the same chain, so the wallet shows two uses',
  };
  return {
    first: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open`,
    second: 'Make one swap or vote inside the app each week, so the wallet shows repeat use, not one deposit',
  };
}

/**
 * A costed plan: capital tier from expected value, gas from the chain family,
 * a hold window from age and odds, and a verdict. Every step states its cost
 * and time; the summary totals them. Fees are planning estimates.
 */
export function farmPlan(p: SnapshotProtocol, asOf: string, odds: number, expected: number): FarmPlan {
  // Farm on the cheapest listed chain: the same protocol, a smaller fee budget.
  const chain = p.chains.length
    ? [...p.chains].sort((a, b) => gasFor(a) - gasFor(b))[0]!
    : 'its main chain';
  const capital = capitalFor(expected, p.tvl_usd);
  const age = ageDays(asOf, p.listed_at);
  const hold = odds >= 0.5 ? 45 : odds >= 0.3 ? 60 : 90;
  const weeks = Math.ceil(hold / 7);
  const gas = gasFor(chain);
  const otherChain = p.chains.find((c) => c !== chain);
  const secondChainGas = otherChain ? gasFor(otherChain) : gas;
  const txCount = 4 + weeks + 2; // setup, main, second, second-chain, weekly actions, claim, unwind
  const fees = round(4 * gas + secondChainGas + weeks * gas + 2 * gas, 2);
  // Money has a time cost: capital parked here cannot sit in T-bills.
  // 4.5%/yr planning hurdle over the hold window, added to the fee budget.
  const tbill = round(capital * 0.045 * (hold / 365), 2);
  const minutesTotal = 40 + 10 * weeks + 30; // setup + weekly actions + claim/unwind
  const growth = p.change_7d ?? 0;
  // Economics hurdle, stated wherever verdicts print: capturing 1 ppm of
  // implied value must cover gas plus the 4.5%/yr T-bill charge on parked
  // capital. FARM/THIN require positive net $/hr under that assumption, so
  // the verdict can never contradict the net column. THIN is the near-miss
  // tier (positive economics, one FARM gate missed); WAIT keeps strong
  // odds/value rows whose economics or trend fail today; the rest SKIP.
  const netPerHour = (expected * 1e-6 - (fees + tbill)) / (minutesTotal / 60);
  const verdict: Verdict =
    odds >= 0.45 && expected >= 10_000_000 && growth > -20 && netPerHour > 0 ? 'FARM'
    : netPerHour > 0 && odds >= 0.35 && expected >= 5_000_000 && growth > -20 ? 'THIN'
    : (odds >= 0.5 || expected >= 10_000_000) && growth > -20 && expected >= 2_000_000 ? 'WAIT'
    : 'SKIP';
  const acts = actionsFor(p, capital, chain);
  const secondChain = otherChain
    ? `Repeat the main action on ${otherChain} with $25, so activity spans two chains instead of one`
    : `Stay on ${chain}: no second chain is listed, so add $25 to the position after two weeks instead`;
  const money = (n: number) => `$${n.toFixed(n < 10 ? 2 : 0)}`;
  const steps = [
    `Use a fresh wallet holding only farm funds; verify the contract address from ${p.name}'s own published links before signing anything. Cost: ${money(gas)} gas. Time: 5 minutes.`,
    `${acts.first}. Cost: $${capital} capital at risk plus about ${money(gas)} gas. Time: 15 minutes to set up.`,
    `${acts.second}. Cost: about ${money(gas)} gas. Time: 10 minutes.`,
    `${secondChain}. Cost: $25 capital plus about ${money(secondChainGas)} gas. Time: 10 minutes.`,
    `Make one qualifying action each week for ${weeks} weeks (deposit, borrow, swap or vote), varying the amount slightly. Cost: about ${money(gas)} gas a week, ${money(weeks * gas)} in all. Time: 10 minutes a week.`,
    `Hold at least ${hold} days so activity spans more than one snapshot; if TVL falls another 30% or the app announces a points freeze, stop adding and reassess. Cost: the $${capital} stays at risk. Time: ${hold} days.`,
    `Check only the protocol's own points or rewards page, reached from its published links; never pay to claim and never sign a permit you did not initiate. Cost: ${money(gas)} gas to claim. Time: 10 minutes.`,
    `Log wallet, dates, transactions and total fees (budget ${money(fees)} plus about ${money(tbill)} T-bill opportunity cost on the capital), then unwind in reverse and revoke token approvals. Cost: about ${money(gas)} gas. Time: 20 minutes.`,
  ];
  return {
    verdict,
    capital_usd: capital,
    tx_count: txCount,
    gas_per_tx_usd: gas,
    est_fees_usd: fees,
    total_cost_usd: round(fees + tbill, 2),
    hold_days: hold,
    minutes_setup: 40,
    minutes_weekly: 10,
    weeks,
    breakeven_share_bps: round(((fees + tbill) / Math.max(expected, 1)) * 10_000, 3),
    tbill_hurdle_usd: tbill,
    minutes_total: minutesTotal,
    net_per_hour_1ppm_usd: round(netPerHour, 2),
    drop_required_ppm: round(((fees + tbill) / Math.max(expected, 1)) * 1_000_000, 3),
    steps,
  };
}

// ---------- board + ledger ----------

export interface BoardRow {
  rank: number;
  /** Bootstrap rank range (p10-p90 over peer-resampled refits) and median. */
  rank_lo: number;
  rank_med: number;
  rank_hi: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  launch_value_usd: number;
  launch_low_usd: number;
  launch_high_usd: number;
  launch_odds: number;
  implied_value_usd: number;
  implied_p25_usd: number;
  implied_p75_usd: number;
  verdict: Verdict;
  model_parts: Record<string, number>;
  farm: Omit<FarmPlan, 'steps'>;
  farm_steps: string[];
}

export interface LedgerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  lane: Lane;
  reason: string;
  rank: number | null;
}

export interface PricedPeer {
  name: string;
  slug: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  age_days: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  validation: Validation;
  /** The priced peers the value model trains on, for nearest-peer lookups. */
  peers: PricedPeer[];
  bootstrap_reps: number;
  accounting: {
    total: number;
    ranked: number;
    watchlist_ranked: number;
    watchlist_total: number;
    records_token: number;
    records_token_usable_mcap: number;
    set_aside: number;
    set_aside_reasons: Record<string, number>;
    verdicts: Record<Verdict, number>;
  };
  value_weights: number[];
  odds_weights: number[];
  rows: BoardRow[];
  ledger: LedgerRow[];
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const asOf = snapshot.as_of;
  const validation = validate(snapshot);
  const valuePeers = snapshot.protocols.filter((p) => usableMcap(p) && rankableShape(p));
  const oddsPeers = snapshot.protocols.filter((p) => rankableShape(p));
  const valueModel = fitValueModel(valuePeers, asOf);
  const oddsModel = fitOddsModel(oddsPeers, asOf);
  const watchlist = new Set(snapshot.watchlist);
  const miss = validation.value_blind_median_miss;

  const scored = snapshot.protocols
    .filter((p) => laneOf(p).lane === 'ranked')
    .map((p) => {
      const lv = launchValue(p, asOf, valueModel);
      const odds = launchOdds(p, asOf, oddsModel);
      const expected = lv.value * Math.sqrt(odds); // tempered odds weighting, see header
      return { p, lv, odds, expected };
    })
    .sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : 1));

  // Bootstrap rank ranges: resample both peer sets with replacement, refit
  // both models, re-rank the board. Seeded PRNG, so ranges are reproducible.
  // The range is model uncertainty, not a promise about the final order.
  const BOOT_REPS = 100;
  const bootRand = mulberry32(20261214);
  const bootRanks = new Map<string, number[]>(scored.map((s) => [s.p.slug, []]));
  for (let b = 0; b < BOOT_REPS; b++) {
    const vSample = Array.from({ length: valuePeers.length }, () => valuePeers[Math.floor(bootRand() * valuePeers.length)]!);
    const oSample = Array.from({ length: oddsPeers.length }, () => oddsPeers[Math.floor(bootRand() * oddsPeers.length)]!);
    const vm = fitValueModel(vSample, asOf);
    const om = fitOddsModel(oSample, asOf);
    const reranked = scored
      .map((s) => ({ slug: s.p.slug, expected: launchValue(s.p, asOf, vm).value * Math.sqrt(launchOdds(s.p, asOf, om)) }))
      .sort((a, c) => c.expected - a.expected || (a.slug < c.slug ? -1 : 1));
    reranked.forEach((r, i) => bootRanks.get(r.slug)!.push(i + 1));
  }
  const rankRange = (slug: string) => {
    const ranks = [...bootRanks.get(slug)!].sort((a, b) => a - b);
    return {
      rank_lo: Math.round(quantile(ranks, 0.1)),
      rank_med: Math.round(quantile(ranks, 0.5)),
      rank_hi: Math.round(quantile(ranks, 0.9)),
    };
  };

  const board: BoardRow[] = scored.map((s, i) => {
    const plan = farmPlan(s.p, asOf, s.odds, s.expected);
    const { steps, ...farm } = plan;
    return {
      rank: i + 1,
      ...rankRange(s.p.slug),
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: ageDays(asOf, s.p.listed_at),
      watchlist: watchlist.has(s.p.slug),
      launch_value_usd: Math.max(1, Math.round(s.lv.value)),
      launch_low_usd: Math.max(1, Math.round(s.lv.value / miss)),
      launch_high_usd: Math.round(s.lv.value * miss),
      launch_odds: round(s.odds, 4),
      implied_value_usd: Math.max(1, Math.round(s.expected)),
      implied_p25_usd: Math.max(1, Math.round(s.expected * validation.value_residual_p25)),
      implied_p75_usd: Math.max(1, Math.round(s.expected * validation.value_residual_p75)),
      verdict: plan.verdict,
      model_parts: Object.fromEntries(Object.entries(s.lv.parts).map(([k, v]) => [k, round(v, 4)])),
      farm,
      farm_steps: steps,
    };
  });

  const rankBySlug = new Map(board.map((r) => [r.slug, r.rank]));
  const ledger: LedgerRow[] = snapshot.protocols.map((p) => {
    const { lane, reason } = laneOf(p);
    return {
      slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd,
      lane, reason, rank: rankBySlug.get(p.slug) ?? null,
    };
  });
  const setAsideReasons: Record<string, number> = {};
  for (const row of ledger) {
    if (row.lane !== 'set-aside') continue;
    const key = row.reason.includes('category') ? 'representation category'
      : row.reason.includes('version') ? 'version marker'
      : row.reason.includes('wrapped') ? 'wrapped/staked word' : 'exchange product';
    setAsideReasons[key] = (setAsideReasons[key] ?? 0) + 1;
  }
  const verdicts: Record<Verdict, number> = { FARM: 0, THIN: 0, WAIT: 0, SKIP: 0 };
  for (const r of board) verdicts[r.verdict]++;

  const radar: RadarData = {
    as_of: asOf,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    validation,
    peers: valuePeers.map((p) => ({
      name: p.name, slug: p.slug, category: p.category,
      tvl_usd: Math.round(p.tvl_usd), mcap_usd: Math.round(p.mcap_usd!),
      age_days: ageDays(asOf, p.listed_at),
    })).sort((a, b) => b.tvl_usd - a.tvl_usd),
    bootstrap_reps: BOOT_REPS,
    accounting: {
      total: snapshot.protocols.length,
      ranked: board.length,
      watchlist_ranked: board.filter((r) => r.watchlist).length,
      watchlist_total: snapshot.watchlist.length,
      records_token: ledger.filter((r) => r.lane === 'records-token').length,
      records_token_usable_mcap: snapshot.protocols.filter((p) => recordsToken(p) && usableMcap(p)).length,
      set_aside: ledger.filter((r) => r.lane === 'set-aside').length,
      set_aside_reasons: setAsideReasons,
      verdicts,
    },
    value_weights: valueModel.weights.map((w) => round(w, 4)),
    odds_weights: oddsModel.weights.map((w) => round(w, 4)),
    rows: board,
    ledger,
  };
  return { board, radar };
}

// ---------- snapshot parsing + gate self-check ----------

export class SnapshotError extends Error {}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'duplicate slugs on the board';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `invented slug ${r.slug}`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all rows share the same implied value';
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
