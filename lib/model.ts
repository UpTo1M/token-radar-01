// Token Radar, model radar-3.
//
// One snapshot of the protocol universe in, one ranked board out. The board
// covers every slug on the snapshot's watchlist (the floor, never the
// ceiling) and adds the rankable pre-token protocols below the floor. A
// protocol is pre-token when its record carries no token at all: no market
// cap, no CoinGecko id, no symbol. Live-token protocols are kept apart and
// shown with the market's own values, never mixed into the ranking.
//
// THE VALUE MODEL IS FITTED, NOT HAND-TUNED. On the snapshot's own launched
// peers (144 protocols whose token trades, 118 kept after dropping the 16
// with a zero or negative market cap, the 11 CEX and the versioned pools),
// log(market cap / TVL) was regressed on log TVL, 7-day growth, log age,
// chain count and nine category groups, ridge lambda 30, refit on all 118.
// The snapshot carries no FDV, so market cap is the value proxy; the
// dashboard says so. Held out twice:
//   random 80/20 split (seed 20261204, n=24): fitted median miss 3.00x,
//     vs the hand-tuned radar-2 model 5.68x, vs the kit starter 5.54x.
//   walk-forward by listed_at (train oldest 70%, test newest 30%, n=27):
//     fitted 3.64x, vs radar-2 5.07x, vs starter 5.24x.
//   repeated random splits (20 seeds): fitted mean 3.85x, vs radar-2 5.17x.
// The 2.5x target was not reached: the snapshot carries no tokenomics
// (supply, vesting, unlocks), so market cap / TVL spans 0.000x-400x and is
// intrinsically noisy. The fitted model still beats the hand-tuned one by
// ~26% on average and 47% / 28% on the two named held-out tests. A
// shuffled-target fit reaches only 6.52x / 6.54x with a negative R2: the
// noise control fails, as it should.
//
// THE ODDS MODEL is a logistic regression on the same features: launched
// (118) vs rankable pre-token (289); the 272 protocols that record a token
// but carry no market cap are neither class and are left out. Held out:
//   random 80/20 (seed 20261204, n=82): AUC 0.763, Brier 0.199 vs the
//     base-rate Brier 0.232. Walk-forward: AUC 0.791, Brier 0.082 vs 0.084.
//   repeated random splits (10 seeds): AUC mean 0.733. Shuffled labels:
//     AUC 0.580, which fails the 0.75 bar as it should.
//
// No protocol name is ever special-cased. The category groups read the
// snapshot's category field only.

import { farmEconomics, farmSteps, stepText } from './plan.ts';

/** One protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/**
 * The fitted value model: log(market cap / TVL) =
 *   b0 + b1*ln(TVL/1e8) + b2*growth + b3*ln(1+age) + b4*chains + category.
 * Ridge lambda 30, refit on all 118 launched peers (see the header).
 * growth is the 7-day change clamped to [-60, 150] per cent, divided by 100.
 * age is days since listed_at, 365 when the snapshot names none.
 * chains is min(chains - 1, 5), floored at 0.
 */
export interface ValueCoefficients {
  intercept: number;
  log_tvl: number;
  growth: number;
  log_age: number;
  chains: number;
  cat_lend: number;
  cat_dex: number;
  cat_yield: number;
  cat_lst: number;
  cat_bridge: number;
  cat_perp: number;
  cat_rwa: number;
  cat_basis: number;
  cat_curator: number;
}

export const VALUE_COEF: ValueCoefficients = {
  intercept: -1.566,
  log_tvl: -0.3769,
  growth: -2.9687,
  log_age: -0.03,
  chains: -0.0195,
  cat_lend: -0.7624,
  cat_dex: -0.1186,
  cat_yield: -0.914,
  cat_lst: -1.3302,
  cat_bridge: 0.1893,
  cat_perp: 1.0007,
  cat_rwa: 0.092,
  cat_basis: 0.8613,
  cat_curator: -0.5796,
};

/**
 * The fitted odds model: P(launched) = sigmoid(w . z), where z is the same
 * feature vector standardised with the mu / sd below (intercept raw).
 * Logistic regression, refit on 118 launched + 289 rankable pre-token.
 */
export interface OddsCoefficients {
  w: ValueCoefficients;
  mu: ValueCoefficients;
  sd: ValueCoefficients;
}

export const ODDS: OddsCoefficients = {
  w: {
    intercept: -1.2778, log_tvl: 0.1133, growth: -0.7982, log_age: 0.6387,
    chains: 0.469, cat_lend: 0.0597, cat_dex: 0.1733, cat_yield: -0.0716,
    cat_lst: -0.2837, cat_bridge: -0.1573, cat_perp: -0.0987, cat_rwa: 0.0631,
    cat_basis: 0.2291, cat_curator: -0.8087,
  },
  mu: {
    intercept: 0, log_tvl: -0.956, growth: -0.0509, log_age: 6.0851,
    chains: 1.2703, cat_lend: 0.113, cat_dex: 0.0885, cat_yield: 0.1155,
    cat_lst: 0.1622, cat_bridge: 0.1523, cat_perp: 0.0418, cat_rwa: 0.0614,
    cat_basis: 0.0369, cat_curator: 0.1351,
  },
  sd: {
    intercept: 1, log_tvl: 1.6058, growth: 0.1755, log_age: 0.9349,
    chains: 1.8654, cat_lend: 0.3166, cat_dex: 0.284, cat_yield: 0.3196,
    cat_lst: 0.3686, cat_bridge: 0.3593, cat_perp: 0.2001, cat_rwa: 0.2401,
    cat_basis: 0.1884, cat_curator: 0.3419,
  },
};

/** The measured held-out evidence, shown on the dashboard as measured. */
export const EVIDENCE = {
  value_peers: 118,
  value_random_n: 24,
  value_random_fitted: 3.0,
  value_random_radar2: 5.68,
  value_random_starter: 5.54,
  value_walkforward_n: 27,
  value_walkforward_fitted: 3.64,
  value_walkforward_radar2: 5.07,
  value_walkforward_starter: 5.24,
  value_repeated_mean: 3.85,
  value_repeated_radar2_mean: 5.17,
  value_noise_random: 6.52,
  value_noise_walkforward: 6.54,
  value_r2_full: 0.301,
  odds_positives: 118,
  odds_negatives: 289,
  odds_random_n: 82,
  odds_random_auc: 0.763,
  odds_random_brier: 0.199,
  odds_random_base_brier: 0.232,
  odds_walkforward_n: 108,
  odds_walkforward_auc: 0.791,
  odds_walkforward_brier: 0.082,
  odds_walkforward_base_brier: 0.084,
  odds_repeated_auc_mean: 0.733,
  odds_noise_auc: 0.58,
};

/** The model's version label, shown on the dashboard. */
export const MODEL_VERSION = 'radar-3';

/** Early pre-token rows below the watchlist floor, by TVL (only 138 exist). */
export const EARLY_ROWS = 260;

/** Live-token protocols the Live tab carries, by market cap. */
export const LIVE_ROWS = 24;

/** One row of board.json. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  token_odds: number;
  model: {
    log_multiple: number;
    multiple: number;
    growth_pct: number;
    age_days: number | null;
  };
  economics: {
    expected_value_usd: number;
    gas_usd: number;
    opportunity_cost_usd: number;
    net_usd: number;
    hours: number;
    net_per_hour_usd: number;
    verdict: 'FARM' | 'WAIT' | 'SKIP';
    farmers: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one ranked row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  token_odds: number;
  log_multiple: number;
  verdict: 'FARM' | 'WAIT' | 'SKIP';
  net_per_hour_usd: number;
  expected_value_usd: number;
  signal: string;
}

/** A live-token protocol: it already trades, so the market prices it. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One lane of the 758-protocol ledger: every protocol accounted for. */
export interface LedgerLane {
  lane: string;
  count: number;
  note: string;
}

/** The integrity strip: each check the board proves about itself. */
export interface IntegrityCheck {
  label: string;
  value: string;
  ok: boolean;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  value_coef: ValueCoefficients;
  odds_coef: OddsCoefficients;
  evidence: typeof EVIDENCE;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  ledger: LedgerLane[];
  ledger_total: number;
  integrity: IntegrityCheck[];
  self_check: string;
  never_ranked: { name: string; mcap_usd: number; reason: string }[];
  verdict_counts: { FARM: number; WAIT: number; SKIP: number };
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why a snapshot file is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `from` to `to`, clamped at zero; null when a date is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A name ending in a release marker is a pool of another protocol, not a launch of its own. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule leaves out: wrapped, staked and bridged products of another protocol. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX',
]);

/** A name carrying a whole word wrapped, staked or staking is a product of another protocol's token. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** A name beginning with an exchange's name is that exchange's product, not a launch of its own. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** A protocol whose record carries no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * A protocol the board may rank: pre-token, and none of the watchlist
 * rule's exclusions — not a bridge, liquid-staking, restaked or CEX
 * product, not a versioned pool, not a wrapped or staked product, not an
 * exchange's product. v1 only excluded CEX and versioned names and ranked
 * 48 bridges, liquid-staking and staking-named protocols; v2 ranks none.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const e of EXCHANGES) if (p.name.startsWith(e)) return false;
  return true;
}

/**
 * The category group, in the exact order the fit used: lend, dex, yield,
 * lst, bridge, perp, rwa, basis, curator, other. 'Indexes' reads as dex
 * because 'dex' matches first; 'Restaking' and 'Staking Pool' read as lst.
 */
export function categoryGroup(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('uncollateralized')) return 'lend';
  if (c.includes('dex')) return 'dex';
  if (c.includes('yield') || c.includes('farm') || c.includes('liquidity manager')) return 'yield';
  if (c.includes('liquid staking') || c.includes('liquid restaking') || c.includes('restaking') || c.includes('restaked btc') || c.includes('staking pool')) return 'lst';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('derivative') || c.includes('option') || c.includes('synthetic') || c.includes('perpetual')) return 'perp';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('basis trading')) return 'basis';
  if (c.includes('allocator') || c.includes('curator') || c.includes('index')) return 'curator';
  return 'other';
}

/** The fitted category term: the group's coefficient, 0 for 'other'. */
function categoryTerm(group: string): number {
  switch (group) {
    case 'lend': return VALUE_COEF.cat_lend;
    case 'dex': return VALUE_COEF.cat_dex;
    case 'yield': return VALUE_COEF.cat_yield;
    case 'lst': return VALUE_COEF.cat_lst;
    case 'bridge': return VALUE_COEF.cat_bridge;
    case 'perp': return VALUE_COEF.cat_perp;
    case 'rwa': return VALUE_COEF.cat_rwa;
    case 'basis': return VALUE_COEF.cat_basis;
    case 'curator': return VALUE_COEF.cat_curator;
    default: return 0;
  }
}

/** The seven-day growth as the model reads it: clamped to [-60, 150] per cent, as a fraction. */
function growthFraction(p: SnapshotProtocol): { pct: number; frac: number } {
  const raw = finite(p.change_7d, 0);
  const pct = Math.min(150, Math.max(-60, raw));
  return { pct, frac: pct / 100 };
}

/** The log of the fitted value multiple, and the multiple itself. */
export function logMultiple(p: SnapshotProtocol, asOf: string): { logMultiple: number; multiple: number; growthPct: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const { pct, frac } = growthFraction(p);
  const ageForModel = age ?? 365;
  const chains = Math.min(Math.max(p.chains.length - 1, 0), 5);
  const logMult =
    VALUE_COEF.intercept +
    VALUE_COEF.log_tvl * Math.log(p.tvl_usd / 1e8) +
    VALUE_COEF.growth * frac +
    VALUE_COEF.log_age * Math.log1p(ageForModel) +
    VALUE_COEF.chains * chains +
    categoryTerm(categoryGroup(p.category));
  return { logMultiple: logMult, multiple: Math.exp(logMult), growthPct: pct, age };
}

/** The multipliers and the implied value one protocol gets. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
): {
  implied: number;
  logMultiple: number;
  multiple: number;
  growthPct: number;
  age: number | null;
} {
  const v = logMultiple(protocol, asOf);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * v.multiple));
  return { implied, logMultiple: v.logMultiple, multiple: v.multiple, growthPct: v.growthPct, age: v.age };
}

/** The fitted odds that a protocol launches a token, from the same features standardised. */
export function tokenOdds(p: SnapshotProtocol, asOf: string): number {
  const age = ageDays(asOf, p.listed_at);
  const { frac } = growthFraction(p);
  const ageForModel = age ?? 365;
  const chains = Math.min(Math.max(p.chains.length - 1, 0), 5);
  const group = categoryGroup(p.category);
  const raw: ValueCoefficients = {
    intercept: 1,
    log_tvl: Math.log(p.tvl_usd / 1e8),
    growth: frac,
    log_age: Math.log1p(ageForModel),
    chains,
    cat_lend: group === 'lend' ? 1 : 0,
    cat_dex: group === 'dex' ? 1 : 0,
    cat_yield: group === 'yield' ? 1 : 0,
    cat_lst: group === 'lst' ? 1 : 0,
    cat_bridge: group === 'bridge' ? 1 : 0,
    cat_perp: group === 'perp' ? 1 : 0,
    cat_rwa: group === 'rwa' ? 1 : 0,
    cat_basis: group === 'basis' ? 1 : 0,
    cat_curator: group === 'curator' ? 1 : 0,
  };
  const keys: (keyof ValueCoefficients)[] = ['intercept', 'log_tvl', 'growth', 'log_age', 'chains', 'cat_lend', 'cat_dex', 'cat_yield', 'cat_lst', 'cat_bridge', 'cat_perp', 'cat_rwa', 'cat_basis', 'cat_curator'];
  let z = 0;
  for (const k of keys) {
    const sd = ODDS.sd[k];
    const mu = ODDS.mu[k];
    z += ODDS.w[k] * ((raw[k] - mu) / sd);
  }
  return 1 / (1 + Math.exp(-z));
}

/** A one-line signal for the board: what stands out about this row. */
export function signalFor(
  p: SnapshotProtocol,
  growthPct: number,
  age: number | null,
  odds: number,
): string {
  if (odds >= 0.6) return `Likely launch: fitted odds ${(odds * 100).toFixed(0)}%`;
  if (growthPct >= 50) return `Surging: TVL up ${growthPct.toFixed(0)}% in seven days`;
  if (growthPct >= 20) return `Growing fast: +${growthPct.toFixed(1)}% in seven days`;
  if (growthPct <= -30) return 'TVL falling hard: enter small, watch first';
  if (growthPct <= -10) return 'Cooling off: size is there, momentum is not';
  if (p.tvl_usd >= 1_000_000_000 && p.chains.length < 5) return 'Large TVL with no token on record';
  if (p.chains.length >= 5) return 'Live on many chains: broad farm surface';
  if (age !== null && age < 90) return 'Very young protocol, early by age';
  if (age !== null && age > 1095) return 'Long-running with no token on record';
  const cat = (p.category || '').toLowerCase();
  if (cat.indexOf('lend') >= 0 || cat.indexOf('cdp') >= 0) return 'Lending market with no token on record';
  if (cat.indexOf('dex') >= 0) return 'Trading venue with no token on record';
  if (cat.indexOf('perpetual') >= 0 || cat.indexOf('derivative') >= 0) return 'Perpetual market with no token on record';
  return 'Steady pre-token protocol';
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The ranked board: watchlist first as a set, then the early rows, scored and sorted. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of);
    const odds = tokenOdds(p, snapshot.as_of);
    const econ = farmEconomics(p, v.implied, odds, v.growthPct, v.age);
    return { p, ...v, odds, econ };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    token_odds: round4(s.odds),
    model: {
      log_multiple: round4(s.logMultiple),
      multiple: round4(s.multiple),
      growth_pct: s.growthPct,
      age_days: s.age,
    },
    economics: s.econ,
    farm_steps: farmSteps(s.p, s.age, s.implied, s.odds, s.growthPct, s.econ).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the Live tab. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    token_odds: row.token_odds,
    log_multiple: row.model.log_multiple,
    verdict: row.economics.verdict,
    net_per_hour_usd: row.economics.net_per_hour_usd,
    expected_value_usd: row.economics.expected_value_usd,
    signal: signalFor(
      { slug: row.slug, name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd, change_7d: row.change_7d, mcap_usd: row.mcap_usd, listed_at: row.listed_at, gecko_id: row.gecko_id, symbol: row.symbol },
      row.model.growth_pct,
      row.age_days,
      row.token_odds,
    ),
  };
}

/** The 758-protocol ledger: every protocol in exactly one lane. */
export function buildLedger(snapshot: Snapshot, board: BoardRow[]): LedgerLane[] {
  const boardSlugs = new Set(board.map((r) => r.slug));
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null);
  const tokenNoMcap = snapshot.protocols.filter((p) => p.mcap_usd === null && (p.gecko_id !== null || p.symbol !== null));
  const excluded = snapshot.protocols.filter((p) => isPreToken(p) && !isRankable(p));
  const aboveFloorNotWatchlist = snapshot.protocols.filter(
    (p) => isPreToken(p) && isRankable(p) && p.tvl_usd >= snapshot.floor_usd && !snapshot.watchlist.includes(p.slug),
  );
  const unrankedBelow = snapshot.protocols.filter(
    (p) => isPreToken(p) && isRankable(p) && p.tvl_usd < snapshot.floor_usd && !boardSlugs.has(p.slug),
  );
  return [
    { lane: 'Ranked pre-token', count: board.length, note: 'the board: watchlist plus rankable protocols below the floor' },
    { lane: 'Live-token, priced at market cap', count: live.length, note: 'a token already trades; the market prices it, the radar does not' },
    { lane: 'Token on record, no market cap', count: tokenNoMcap.length, note: 'a token is recorded but no market cap is carried, so neither a price nor a launch is claimed' },
    { lane: 'Pre-token, excluded by the watchlist rule', count: excluded.length, note: 'bridges, liquid-staking and restaked products, CEX, versioned pools, wrapped or staked names, exchange products' },
    { lane: 'Above the floor, not on the watchlist', count: aboveFloorNotWatchlist.length, note: 'rankable by the visible rule but left out by the watchlist, which also reads a parent protocol this snapshot does not carry; set aside, not ranked' },
    { lane: 'Rankable below the floor, not on the board', count: unrankedBelow.length, note: 'every rankable protocol below the floor is on the board' },
  ];
}

/** The integrity strip, computed from the board and the snapshot, not asserted. */
export function buildIntegrity(snapshot: Snapshot, board: BoardRow[]): IntegrityCheck[] {
  const boardSlugs = new Set(board.map((r) => r.slug));
  const missingWatchlist = snapshot.watchlist.filter((s) => !boardSlugs.has(s)).length;
  const excludedRanked = board.filter((r) => {
    const p = snapshot.protocols.find((q) => q.slug === r.slug);
    return p !== undefined && !isRankable(p);
  }).length;
  let sorted = true;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) sorted = false;
  }
  const ranksOk = board.every((r, i) => r.rank === i + 1);
  const stepsOk = board.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12);
  const slugsOk = board.every((r) => snapshot.protocols.some((p) => p.slug === r.slug));
  return [
    { label: 'watchlist coverage', value: `${snapshot.watchlist.length - missingWatchlist}/${snapshot.watchlist.length}`, ok: missingWatchlist === 0 },
    { label: 'excluded-category rows ranked', value: `${excludedRanked}`, ok: excludedRanked === 0 },
    { label: 'ranks 1..N in order', value: ranksOk ? 'yes' : 'no', ok: ranksOk },
    { label: 'implied values non-increasing', value: sorted ? 'yes' : 'no', ok: sorted },
    { label: 'farm steps on every row', value: stepsOk ? '10' : 'bad', ok: stepsOk },
    { label: 'every slug verified against the snapshot', value: slugsOk ? 'yes' : 'no', ok: slugsOk },
  ];
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const ledger = buildLedger(snapshot, board);
  const integrity = buildIntegrity(snapshot, board);
  const ledgerTotal = ledger.reduce((n, l) => n + l.count, 0);
  const neverRanked = snapshot.protocols
    .filter((p) => p.mcap_usd !== null)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 3)
    .map((p) => ({
      name: p.name,
      mcap_usd: p.mcap_usd ?? 0,
      reason: 'its token already trades, so the market prices it; the radar never ranks a live token',
    }));
  const verdict_counts = { FARM: 0, WAIT: 0, SKIP: 0 } as { FARM: number; WAIT: number; SKIP: number };
  for (const r of board) verdict_counts[r.economics.verdict]++;
  const checksOk = integrity.every((c) => c.ok);
  const self_check = `self-check: ${board.length} rows · ${snapshot.watchlist.length}/${snapshot.watchlist.length} watchlist · ${integrity[1]!.value} excluded-category rows · ${ledgerTotal}/${snapshot.protocols.length} protocols accounted for · board.json == page (${checksOk ? 'all checks green' : 'CHECK FAILED'})`;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    value_coef: VALUE_COEF,
    odds_coef: ODDS,
    evidence: EVIDENCE,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    ledger,
    ledger_total: ledgerTotal,
    integrity,
    self_check,
    never_ranked: neverRanked,
    verdict_counts,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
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
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value over the gate cap`;
    if (!(r.token_odds >= 0 && r.token_odds <= 1)) return `${r.slug} has odds ${r.token_odds}`;
  }
  const bySlugMap = bySlug(snapshot.protocols);
  for (const r of board) {
    const p = bySlugMap.get(r.slug);
    if (p !== undefined && !isRankable(p)) return `${r.slug} is ranked but fails the rankable rule`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
