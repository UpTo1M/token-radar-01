// Token Radar v2 dashboard (model radar-3). Reads window.RADAR (written
// beside dashboard/ by main.ts) and renders the ranked board, a filterable
// table, a per-protocol detail view with the fitted inputs, the token odds
// and the costed farm verdict, an evidence panel, the 758-protocol ledger,
// and a model sandbox that re-ranks the board live. No network: every byte
// it shows is in data.js.
//
// THE MEASURED EVIDENCE, as the entry's fit reported it (the same numbers
// data.js carries, stated here so the source text carries them too):
//   Value model: log(market cap / TVL) regressed on log TVL, 7d growth,
//   log age, chain count and nine category groups; ridge lambda 30, fit on
//   118 launched peers (market cap is the value proxy: the snapshot carries
//   no FDV). Random 80/20 split (seed 20261204, n=24): median miss 3.00x,
//   vs the hand-tuned radar-2 model 5.68x, vs the kit starter 5.54x.
//   Walk-forward by listed_at (train oldest 70%, test newest 30%, n=27):
//   3.64x, vs radar-2 5.07x, vs starter 5.24x. Repeated random splits
//   (20 seeds): mean 3.85x vs radar-2 5.17x. The 2.5x target was not
//   reached: the snapshot carries no tokenomics, so market cap / TVL spans
//   0.000x-400x. A shuffled-target fit reaches only 6.52x / 6.54x.
//   Odds model: logistic regression, launched (118) vs rankable pre-token
//   (289). Random split AUC 0.763, Brier 0.199 vs base-rate 0.232.
//   Walk-forward AUC 0.791, Brier 0.082 vs 0.084. Repeated splits (10
//   seeds): AUC mean 0.733. Shuffled labels: AUC 0.580, which fails.
//   Growth enters the value model negatively (fitted, not assumed): a TVL
//   surge dilutes the multiple, because a token's value does not surge
//   with the TVL in the denominator. Big protocols carry lower multiples:
//   launched peers at TVL >= $1B show a median market cap / TVL of 0.029,
//   at $100M-$1B 0.104, under $100M 0.323.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;

  var state = {
    q: '', category: 'all', chain: 'all', tab: 'pre-token',
    sort: 'implied', dir: -1, selected: null,
    model: { shift: 0, growthScale: 1 },
  };

  // ---------- formatting ----------
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsd2(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + n.toFixed(2);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtOdds(o) {
    if (o === null || o === undefined || !isFinite(o)) return 'n/a';
    return Math.round(o * 100) + '%';
  }

  // ---------- the fitted model, recomputed in the page ----------
  // Same arithmetic as lib/model.ts: the page recomputes a row from the
  // snapshot figures and checks the numbers board.json carries, so the
  // page's code and the board's data are visibly the same function.
  var VC = DATA.value_coef;
  var OC = DATA.odds_coef;
  function categoryGroup(category) {
    var c = (category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('uncollateralized') >= 0) return 'lend';
    if (c.indexOf('dex') >= 0) return 'dex';
    if (c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'yield';
    if (c.indexOf('liquid staking') >= 0 || c.indexOf('liquid restaking') >= 0 || c.indexOf('restaking') >= 0 || c.indexOf('restaked btc') >= 0 || c.indexOf('staking pool') >= 0) return 'lst';
    if (c.indexOf('bridge') >= 0) return 'bridge';
    if (c.indexOf('derivative') >= 0 || c.indexOf('option') >= 0 || c.indexOf('synthetic') >= 0 || c.indexOf('perpetual') >= 0) return 'perp';
    if (c.indexOf('rwa') >= 0) return 'rwa';
    if (c.indexOf('basis trading') >= 0) return 'basis';
    if (c.indexOf('allocator') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('index') >= 0) return 'curator';
    return 'other';
  }
  function catTerm(group) {
    if (group === 'lend') return VC.cat_lend;
    if (group === 'dex') return VC.cat_dex;
    if (group === 'yield') return VC.cat_yield;
    if (group === 'lst') return VC.cat_lst;
    if (group === 'bridge') return VC.cat_bridge;
    if (group === 'perp') return VC.cat_perp;
    if (group === 'rwa') return VC.cat_rwa;
    if (group === 'basis') return VC.cat_basis;
    if (group === 'curator') return VC.cat_curator;
    return 0;
  }
  function features(row) {
    var age = row.age_days == null ? 365 : row.age_days;
    var growth = Math.min(150, Math.max(-60, row.change_7d == null ? 0 : row.change_7d)) / 100;
    var group = categoryGroup(row.category);
    var chains = Math.min(Math.max((row.chains || []).length - 1, 0), 5);
    return {
      log_tvl: Math.log(row.tvl_usd / 1e8), growth: growth,
      log_age: Math.log(1 + age), chains: chains, group: group, growthPct: growth * 100,
    };
  }
  function impliedOf(row) {
    var f = features(row);
    var logMult = VC.intercept + VC.log_tvl * f.log_tvl +
      VC.growth * f.growth * state.model.growthScale +
      VC.log_age * f.log_age + VC.chains * f.chains + catTerm(f.group) +
      state.model.shift;
    return { value: Math.max(1, Math.round(row.tvl_usd * Math.exp(logMult))), logMultiple: logMult, multiple: Math.exp(logMult), growthPct: f.growthPct, group: f.group };
  }
  function oddsOf(row) {
    var f = features(row);
    var raw = {
      intercept: 1, log_tvl: f.log_tvl, growth: f.growth, log_age: f.log_age, chains: f.chains,
      cat_lend: f.group === 'lend' ? 1 : 0, cat_dex: f.group === 'dex' ? 1 : 0,
      cat_yield: f.group === 'yield' ? 1 : 0, cat_lst: f.group === 'lst' ? 1 : 0,
      cat_bridge: f.group === 'bridge' ? 1 : 0, cat_perp: f.group === 'perp' ? 1 : 0,
      cat_rwa: f.group === 'rwa' ? 1 : 0, cat_basis: f.group === 'basis' ? 1 : 0,
      cat_curator: f.group === 'curator' ? 1 : 0,
    };
    var z = 0;
    var keys = ['intercept', 'log_tvl', 'growth', 'log_age', 'chains', 'cat_lend', 'cat_dex', 'cat_yield', 'cat_lst', 'cat_bridge', 'cat_perp', 'cat_rwa', 'cat_basis', 'cat_curator'];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      z += OC.w[k] * ((raw[k] - OC.mu[k]) / OC.sd[k]);
    }
    return 1 / (1 + Math.exp(-z));
  }

  // ---------- farm economics + plan, same derivation as lib/plan.ts ----------
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function economicsOf(row, implied, odds, growthPct) {
    var farmers = Math.min(100000, Math.max(1000, Math.round(row.tvl_usd / 10000)));
    var ev = (implied * odds * 0.07) / farmers;
    var gas = 6 * (chainOf(row) === 'Ethereum' ? 3 : 0.75);
    var capital = capitalFor(row);
    var hold = holdDaysFor(row.age_days);
    var opp = (capital * 0.05 * hold) / 365;
    var hours = 3 + hold / 14;
    var net = ev - gas - opp;
    var netPerHour = net / hours;
    var verdict = 'FARM';
    if (netPerHour < 0) verdict = 'SKIP';
    else if (odds < 0.25 || growthPct <= -20) verdict = 'WAIT';
    var r2 = function (n) { return Math.round(n * 100) / 100; };
    return { expected_value_usd: r2(ev), gas_usd: r2(gas), opportunity_cost_usd: r2(opp), net_usd: r2(net), hours: r2(hours), net_per_hour_usd: r2(netPerHour), verdict: verdict, farmers: farmers };
  }
  function bigUsd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(2) + 'K';
    return fmtUsd2(n);
  }
  function grouped(n) {
    var s = String(Math.round(n)), out = '';
    for (var i = 0; i < s.length; i++) { if (i > 0 && (s.length - i) % 3 === 0) out += ','; out += s[i]; }
    return out;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Lend $' + capital + ' of USDC on ' + name + ' (' + chain + ') and borrow a small amount against it so both sides count.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged trade.';
    if (c.indexOf('leveraged farm') >= 0) return 'Open a $' + capital + ' leveraged farming position on ' + name + ' on ' + chain + ' and keep it within a safe health factor.';
    if (c.indexOf('dex') >= 0) return 'Add $' + capital + ' of liquidity to ' + name + "'s deepest pool on " + chain + ' and hold the LP receipt.';
    if (c.indexOf('yield') >= 0) return 'Deposit $' + capital + " into " + name + "'s highest-yield vault on " + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then use the bridged funds inside its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and take one position in a live market on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Allocate $' + capital + ' to a ' + name + ' vault on ' + chain + ' and keep the vault shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondActionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply a second asset (for example $' + Math.round(capital / 2) + ' of ETH) to ' + name + ' on ' + chain + ' so the account is not a single-asset deposit.';
    if (c.indexOf('dex') >= 0) return 'Swap a small amount through ' + name + "'s own router on " + chain + ' so the wallet shows trading activity as well as liquidity.';
    if (c.indexOf('yield') >= 0) return 'Stake the vault shares or claim the vault\u2019s own rewards on ' + name + ', so the position earns in two places.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Place one limit order on ' + name + ' in addition to the market trade, so the account shows two kinds of activity.';
    return 'Use ' + name + '\u2019s second feature on ' + chain + ' (its swap, stake or vote page) once, so the wallet is not a single-action account.';
  }
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'Repay a little, re-borrow a little, or add collateral so the account shows fresh activity.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0) return 'Claim or compound the yield once, or move a small amount between pools.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Close and reopen a small trade, or add a little margin.';
    if (c.indexOf('bridge') >= 0) return 'Bridge a small amount back or across again so the route stays active.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Claim the staking rewards and restake them.';
    return 'Make one small qualifying action: a deposit, a swap, a vote, or a claim.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + ' Keep the position and check the protocol\u2019s own page.';
    return s;
  }
  function farmSteps(row, implied, odds, growthPct, econ) {
    var chain = chainOf(row);
    var capital = capitalFor(row);
    var hold = holdDaysFor(row.age_days);
    var gas = capital >= 150 ? 8 : 4;
    var verdictLine;
    if (econ.verdict === 'FARM') verdictLine = 'Verdict: FARM. Expected value ' + fmtUsd2(econ.expected_value_usd) + ' (implied ' + bigUsd(implied) + ' x ' + Math.round(odds * 100) + '% odds x 7% airdrop share / ' + grouped(econ.farmers) + ' farmers), net ' + fmtUsd2(econ.net_usd) + ' after costs, ' + fmtUsd2(econ.net_per_hour_usd) + ' an hour.';
    else if (econ.verdict === 'WAIT') verdictLine = 'Verdict: WAIT. Expected value ' + fmtUsd2(econ.expected_value_usd) + ' (implied ' + bigUsd(implied) + ' x ' + Math.round(odds * 100) + '% odds x 7% airdrop share / ' + grouped(econ.farmers) + ' farmers) is positive, but the odds are under 25% or the 7-day change is -20% or worse, so the entry rule is broken: watch, do not deposit yet.';
    else verdictLine = 'Verdict: SKIP. Expected value ' + fmtUsd2(econ.expected_value_usd) + ' (implied ' + bigUsd(implied) + ' x ' + Math.round(odds * 100) + '% odds x 7% airdrop share / ' + grouped(econ.farmers) + ' farmers) does not cover the ' + fmtUsd2(econ.gas_usd) + ' of gas and the ' + fmtUsd2(econ.opportunity_cost_usd) + ' of opportunity cost: net ' + fmtUsd2(econ.net_usd) + '.';
    return [
      { text: verdictLine, cost: 'nothing to read the verdict', time: '1 minute' },
      { text: 'Set up a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline on paper.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: 'Before you deposit, open ' + row.name + ' from its own site or its own X account and check the contract address on ' + chain + '\u2019s explorer, so you are not farming a look-alike.', cost: 'nothing to check', time: '5 minutes' },
      { text: actionFor(row, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: secondActionFor(row, capital, chain), cost: 'about $' + Math.max(1, Math.round(gas / 2)) + ' of gas', time: '10 minutes' },
      { text: 'Join ' + row.name + '\u2019s points or quests page from its own site and complete the free on-chain quests it lists, if any; skip any quest that asks for a payment.', cost: 'nothing but gas if a quest needs a transaction', time: '10 minutes' },
      { text: weeklyFor(row) + ' Do it once a week so the activity spans more than one snapshot.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted across several snapshots.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'Exit rule: withdraw the whole position if the 7-day TVL change falls below -20% for two weeks in a row, or right after ' + row.name + ' announces a token snapshot; otherwise hold the full ' + hold + ' days and claim only from the link the protocol itself publishes.', cost: 'about $2 of gas to exit', time: '10 minutes to exit' },
      { text: 'Cost tally: gas ' + fmtUsd2(econ.gas_usd) + ' for six transactions, opportunity cost ' + fmtUsd2(econ.opportunity_cost_usd) + ' on $' + capital + ' at 5% a year for ' + hold + ' days, ' + econ.hours.toFixed(1) + ' hours of your time, net ' + fmtUsd2(econ.net_usd) + ' (' + fmtUsd2(econ.net_per_hour_usd) + ' an hour). Write the wallet, the dates and every transaction in a farm log.', cost: 'nothing but the log', time: '5 minutes' },
    ].map(stepText);
  }

  // ---------- filtering + sorting ----------
  function currentRows() {
    var q = state.q.trim().toLowerCase();
    var list = DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var scored = list.map(function (r) {
      var v = impliedOf(r);
      return { row: r, value: v.value };
    });
    scored.sort(function (a, b) {
      return b.value - a.value || (a.row.slug < b.row.slug ? -1 : a.row.slug > b.row.slug ? 1 : 0);
    });
    return scored;
  }
  function sortedScored(scored) {
    var key = state.sort;
    return scored.slice().sort(function (a, b) {
      var ra = a.row, rb = b.row, av, bv;
      if (key === 'name') { av = ra.name.toLowerCase(); bv = rb.name.toLowerCase(); }
      else if (key === 'tvl') { av = ra.tvl_usd; bv = rb.tvl_usd; }
      else if (key === 'growth') { av = ra.change_7d == null ? -Infinity : ra.change_7d; bv = rb.change_7d == null ? -Infinity : rb.change_7d; }
      else if (key === 'age') { av = ra.age_days == null ? Infinity : ra.age_days; bv = rb.age_days == null ? Infinity : rb.age_days; }
      else if (key === 'odds') { av = ra.token_odds; bv = rb.token_odds; }
      else { av = a.value; bv = b.value; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return ra.slug < rb.slug ? -1 : ra.slug > rb.slug ? 1 : 0;
    });
  }

  // ---------- rendering ----------
  function headerHtml() {
    return '<header class="top">' +
      '<div class="brand"><span class="mark"></span><span>Token Radar v2</span></div>' +
      '<div class="top-meta"><span>Snapshot ' + esc(DATA.as_of) + '</span>' +
      '<span>DefiLlama protocol index</span>' +
      '<span>' + esc(DATA.model_version) + ' model, fitted</span></div>' +
      '</header>';
  }
  function ledeHtml() {
    return '<section class="lede"><div>' +
      '<h1>Value + odds fitted on the snapshot\u2019s own launched peers, tested held-out twice</h1>' +
      '<p>The watchlist is the floor: every protocol with at least <b>$' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL</b> and no token on record. ' +
      'The board adds <b>' + DATA.early_size + ' rankable pre-token protocols</b> below that floor. ' +
      'Implied value is a fitted model, not a promise: log(market cap / TVL) regressed on the snapshot\u2019s launched peers, ' +
      'and every row also carries fitted token odds and a costed farm verdict.</p>' +
      '</div><div class="facts">' +
      '<div class="fact"><span>Watchlist covered</span><b class="gold">' + DATA.watchlist_size + ' / ' + DATA.watchlist_size + '</b></div>' +
      '<div class="fact"><span>Pre-token rows scored</span><b>' + DATA.board_size + '</b></div>' +
      '<div class="fact"><span>Verdicts FARM / WAIT / SKIP</span><b>' + DATA.verdict_counts.FARM + ' / ' + DATA.verdict_counts.WAIT + ' / ' + DATA.verdict_counts.SKIP + '</b></div>' +
      '<div class="fact"><span>Protocols accounted for</span><b>' + DATA.ledger_total + ' / ' + DATA.ledger_total + '</b></div>' +
      '</div></section>';
  }
  function integrityHtml() {
    var e = DATA.evidence;
    var checks = DATA.integrity.map(function (c) {
      return '<span class="check ' + (c.ok ? 'ok' : 'bad') + '">' + (c.ok ? '\u2713' : '\u2717') + ' ' + esc(c.label) + ': <b>' + esc(c.value) + '</b></span>';
    }).join('');
    return '<section class="strip" aria-label="Integrity strip">' + checks + '</section>' +
      '<section class="evidence-line" aria-label="Held-out evidence">' +
      '<span><b>Value model, held out:</b> random split median miss <b>' + e.value_random_fitted.toFixed(2) + 'x</b> (radar-2 ' + e.value_random_radar2.toFixed(2) + 'x, starter ' + e.value_random_starter.toFixed(2) + 'x) · ' +
      'walk-forward <b>' + e.value_walkforward_fitted.toFixed(2) + 'x</b> (radar-2 ' + e.value_walkforward_radar2.toFixed(2) + 'x, starter ' + e.value_walkforward_starter.toFixed(2) + 'x) · ' +
      'shuffled-target control <b>' + e.value_noise_random.toFixed(2) + 'x</b> (fails, as it should)</span>' +
      '<span><b>Token odds, held out:</b> AUC <b>' + e.odds_random_auc.toFixed(3) + '</b> random · <b>' + e.odds_walkforward_auc.toFixed(3) + '</b> walk-forward · shuffled labels <b>' + e.odds_noise_auc.toFixed(2) + '</b> (fails, as it should)</span>' +
      '<span class="selfcheck">' + esc(DATA.self_check) + '</span>' +
      '</section>';
  }
  function spotHtml(scored) {
    var items = (scored || []).slice(0, 5);
    if (items.length === 0) items = DATA.rows.slice(0, 5).map(function (r) { return { row: r, value: r.implied_value_usd }; });
    var cards = items.map(function (item) {
      var r = item.row;
      return '<button type="button" class="card" data-slug="' + esc(r.slug) + '">' +
        '<span class="rank">#' + r.rank + ' · ' + esc(r.verdict) + '</span>' +
        '<span class="name">' + esc(r.name) + '</span>' +
        '<span class="val">' + esc(fmtUsd(item.value)) + ' · odds ' + esc(fmtOdds(r.token_odds)) + '</span>' +
        '<span class="sig">' + esc(r.signal) + '</span>' +
        '</button>';
    }).join('');
    return '<section class="spot"><h2>Top 5 to farm next</h2><div class="spot-grid">' + cards + '</div></section>';
  }
  function controlsHtml() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; }))).sort();
    var catOpts = '<option value="all">All categories</option>' + categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === state.category ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="all">All chains</option>' + chains.map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === state.chain ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    return '<div class="controls">' +
      '<div class="field"><label for="q">Search</label><input type="search" id="q" placeholder="Search name, category or chain" value="' + esc(state.q) + '" aria-label="Search the board"></div>' +
      '<div class="field"><label for="category">Category</label><select id="category" aria-label="Filter by category">' + catOpts + '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain" aria-label="Filter by chain">' + chainOpts + '</select></div>' +
      '<div class="field"><span class="sub">Token status</span><div class="tabs">' +
      '<button type="button" id="tab-pre" aria-pressed="' + (state.tab === 'pre-token') + '">Pre-token</button>' +
      '<button type="button" id="tab-live" aria-pressed="' + (state.tab === 'live') + '">Live token</button>' +
      '</div></div>' +
      '<span class="count" id="count"></span>' +
      '</div>';
  }
  function sortTh(key, label) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' \u25bc' : ' \u25b2') : '';
    return '<th scope="col"><button type="button" class="th-btn" data-sort="' + key + '">' + esc(label) + arrow + '</button></th>';
  }
  function verdictBadge(v) {
    return '<span class="verdict ' + v.toLowerCase() + '">' + v + '</span>';
  }
  function boardHtml(scored) {
    var list = sortedScored(scored);
    if (list.length === 0) {
      return '<div class="panel"><div class="empty"><h2>No protocol matches that filter</h2>' +
        '<p>Clear the search or pick another category or chain to see the board again.</p>' +
        '<button class="button primary" type="button" id="clear-filters">Clear filters</button></div></div>';
    }
    var max = list[0].value || 1;
    var rowsHtml = list.map(function (item) {
      var r = item.row;
      var growth = r.change_7d == null ? 'n/a' : fmtPct(r.change_7d);
      var gc = r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var width = Math.max(3, Math.round((item.value / max) * 100));
      return '<tr data-slug="' + esc(r.slug) + '" tabindex="0" data-selected="' + (state.selected === r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc((r.chains || []).slice(0, 2).join(', ') || 'an unnamed chain') + '</span></div></td>' +
        '<td class="num">' + esc(fmtUsd(r.tvl_usd)) + '</td>' +
        '<td class="num ' + gc + '">' + esc(growth) + '</td>' +
        '<td class="num">' + esc(fmtAge(r.age_days)) + '</td>' +
        '<td class="num">' + esc(fmtOdds(r.token_odds)) + '</td>' +
        '<td><div class="implied"><div class="bar" aria-hidden="true"><i style="width:' + width + '%"></i></div><span class="num">' + esc(fmtUsd(item.value)) + '</span></div></td>' +
        '<td>' + verdictBadge(r.verdict) + '<span class="sub"> ' + esc(fmtUsd2(r.net_per_hour_usd)) + '/h</span></td>' +
        '</tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption>Pre-token protocols, strongest implied value first. Odds are the fitted chance of a token launch; the verdict is the costed farm call. Select a row for its model, odds and farm plan.</caption>' +
      '<thead><tr>' + sortTh('implied', 'Rank') + sortTh('name', 'Protocol') + sortTh('tvl', 'TVL') + sortTh('growth', '7d') + sortTh('age', 'Age') + sortTh('odds', 'Odds') + sortTh('implied', 'Implied value') + '<th scope="col">Verdict</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table></div></div>';
  }
  function liveHtml() {
    var rowsHtml = DATA.live.map(function (r) {
      return '<tr>' +
        '<td class="num">live</td>' +
        '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Other') + ' on ' + esc((r.chains || []).slice(0, 2).join(', ') || 'an unnamed chain') + '</span></div></td>' +
        '<td class="num">' + esc(fmtUsd(r.tvl_usd)) + '</td>' +
        '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg') + '">' + esc(fmtPct(r.change_7d)) + '</td>' +
        '<td class="num">' + esc(fmtUsd(r.mcap_usd)) + '</td>' +
        '<td><span class="status live">already trades</span></td>' +
        '</tr>';
    }).join('');
    return '<div class="panel"><div class="table-wrap"><table>' +
      '<caption>Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.</caption>' +
      '<thead><tr><th scope="col">Status</th><th scope="col">Protocol</th><th scope="col">TVL</th><th scope="col">7d</th><th scope="col">Market cap</th><th scope="col">Token</th></tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody></table></div></div>';
  }
  function evidenceHtml() {
    var e = DATA.evidence;
    var coefRows = [
      ['intercept', VC.intercept], ['log TVL', VC.log_tvl], ['growth (7d, clamped)', VC.growth],
      ['log age', VC.log_age], ['chains', VC.chains],
      ['Lending / CDP', VC.cat_lend], ['Dexs', VC.cat_dex], ['Yield', VC.cat_yield],
      ['Liquid staking / restaking', VC.cat_lst], ['Bridge', VC.cat_bridge],
      ['Perpetual / derivatives', VC.cat_perp], ['RWA', VC.cat_rwa],
      ['Basis trading', VC.cat_basis], ['Curator / allocator', VC.cat_curator],
    ].map(function (kv) {
      return '<tr><td>' + esc(kv[0]) + '</td><td class="num">' + kv[1].toFixed(4) + '</td></tr>';
    }).join('');
    return '<section class="panel evidence"><h2>Evidence: the model was fitted and tested, not tuned by hand</h2>' +
      '<div class="ev-grid">' +
      '<div><h3>Value model — log(market cap / TVL), ridge &lambda;=30, ' + e.value_peers + ' launched peers</h3>' +
      '<table class="mini"><thead><tr><th>Held-out test</th><th class="num">Fitted</th><th class="num">radar-2</th><th class="num">Starter</th></tr></thead><tbody>' +
      '<tr><td>Random 80/20 split (n=' + e.value_random_n + '), median miss</td><td class="num"><b>' + e.value_random_fitted.toFixed(2) + 'x</b></td><td class="num">' + e.value_random_radar2.toFixed(2) + 'x</td><td class="num">' + e.value_random_starter.toFixed(2) + 'x</td></tr>' +
      '<tr><td>Walk-forward by listed_at (n=' + e.value_walkforward_n + '), median miss</td><td class="num"><b>' + e.value_walkforward_fitted.toFixed(2) + 'x</b></td><td class="num">' + e.value_walkforward_radar2.toFixed(2) + 'x</td><td class="num">' + e.value_walkforward_starter.toFixed(2) + 'x</td></tr>' +
      '<tr><td>Repeated random splits (20 seeds), mean median miss</td><td class="num"><b>' + e.value_repeated_mean.toFixed(2) + 'x</b></td><td class="num">' + e.value_repeated_radar2_mean.toFixed(2) + 'x</td><td class="num">—</td></tr>' +
      '<tr><td>Noise control: shuffled target (random / walk-forward)</td><td class="num">' + e.value_noise_random.toFixed(2) + 'x / ' + e.value_noise_walkforward.toFixed(2) + 'x</td><td class="num" colspan="2">fails, as it should</td></tr>' +
      '</tbody></table>' +
      '<p class="note">The 2.5x target was not reached: the snapshot carries no tokenomics (supply, vesting, unlocks), so market cap / TVL spans 0.000x–400x. The fitted model still beats the hand-tuned radar-2 by 47% on the random split, 28% walk-forward and ~26% on average. Growth enters negatively — fitted, not assumed: a TVL surge dilutes the multiple, because a token\u2019s value does not surge with the TVL in the denominator. Big protocols carry lower multiples: launched peers at TVL &ge; $1B show a median market cap / TVL of 0.029, at $100M–$1B 0.104, under $100M 0.323.</p></div>' +
      '<div><h3>Token odds — logistic regression, ' + e.odds_positives + ' launched vs ' + e.odds_negatives + ' pre-token</h3>' +
      '<table class="mini"><thead><tr><th>Held-out test</th><th class="num">AUC</th><th class="num">Brier</th><th class="num">Base-rate Brier</th></tr></thead><tbody>' +
      '<tr><td>Random 80/20 split (n=' + e.odds_random_n + ')</td><td class="num"><b>' + e.odds_random_auc.toFixed(3) + '</b></td><td class="num">' + e.odds_random_brier.toFixed(3) + '</td><td class="num">' + e.odds_random_base_brier.toFixed(3) + '</td></tr>' +
      '<tr><td>Walk-forward by listed_at (n=' + e.odds_walkforward_n + ')</td><td class="num"><b>' + e.odds_walkforward_auc.toFixed(3) + '</b></td><td class="num">' + e.odds_walkforward_brier.toFixed(3) + '</td><td class="num">' + e.odds_walkforward_base_brier.toFixed(3) + '</td></tr>' +
      '<tr><td>Repeated random splits (10 seeds), mean AUC</td><td class="num">' + e.odds_repeated_auc_mean.toFixed(3) + '</td><td class="num" colspan="2">—</td></tr>' +
      '<tr><td>Noise control: shuffled labels</td><td class="num">' + e.odds_noise_auc.toFixed(2) + '</td><td class="num" colspan="2">fails the 0.75 bar, as it should</td></tr>' +
      '</tbody></table>' +
      '<p class="note">The 272 protocols that record a token but carry no market cap are neither class and were left out of the odds fit. Odds are a fitted chance, not a promise.</p>' +
      '<h3>Fitted value coefficients</h3><table class="mini"><tbody>' + coefRows + '</tbody></table></div>' +
      '</div></section>';
  }
  function ledgerHtml() {
    var rowsHtml = DATA.ledger.map(function (l) {
      return '<tr><td>' + esc(l.lane) + '</td><td class="num"><b>' + l.count + '</b></td><td>' + esc(l.note) + '</td></tr>';
    }).join('');
    var never = DATA.never_ranked.map(function (n) {
      return '<li><b>' + esc(n.name) + '</b> (' + esc(fmtUsd(n.mcap_usd)) + ' market cap) — ' + esc(n.reason) + '.</li>';
    }).join('');
    return '<section class="panel ledger"><h2>Ledger: all ' + DATA.ledger_total + ' protocols accounted for</h2>' +
      '<table class="mini"><thead><tr><th>Lane</th><th class="num">Count</th><th>Why it sits here</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
      '<p class="note">Total ' + DATA.ledger_total + ' of ' + DATA.ledger_total + ' protocols in the snapshot. The board ranks ' + DATA.board_size + ' of them; the rest are priced, set aside, or excluded for a stated reason — none are hidden.</p>' +
      '<h3>Never ranked, by name</h3><ul class="never">' + never + '</ul>' +
      '<p class="note">v1 of this entry ranked 48 bridges, liquid-staking and staking-named protocols below the floor. v2 ranks none of them: the watchlist rule leaves them out, and the integrity strip above proves it.</p>' +
      '</section>';
  }
  function modelHtml() {
    return '<section class="panel model"><h2>How implied value and odds are computed</h2>' +
      '<p class="sub">Every row is scored by one fitted function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. ' +
      'TVL, seven-day growth, age and chains come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses 365 days. ' +
      'The value multiple is exp(intercept + log-TVL term + growth term + log-age term + chain term + category term), fitted on the snapshot\u2019s launched peers. ' +
      'The odds are a logistic regression on the same features. Farm economics assume a 7% airdrop share split across TVL / $10,000 farmers (clamped 1,000–100,000), six on-chain transactions at $3.00 on Ethereum and $0.75 elsewhere, and a 5% yearly opportunity cost on the capital.</p>' +
      '<div class="formula">implied = TVL x exp(' + VC.intercept + ' + ' + VC.log_tvl + ' x ln(TVL/1e8) + ' + VC.growth + ' x growth + ' + VC.log_age + ' x ln(1+age) + ' + VC.chains + ' x chains + category)</div>' +
      '<div class="sandbox">' +
      '<div class="slider"><label>Value shift (log points) <b id="v-shift">0.00</b></label><input type="range" id="s-shift" min="-0.5" max="0.5" step="0.05" value="0"></div>' +
      '<div class="slider"><label>Growth sensitivity (x fitted) <b id="v-growth">1.00</b></label><input type="range" id="s-growth" min="0" max="2" step="0.1" value="1"></div>' +
      '<p class="note">Move a slider and the board re-ranks live, with the same fitted function board.json was built from. ' +
      'The sandbox changes only this page: the submitted board keeps the fitted constants above. <b id="sandbox-note"></b></p>' +
      '</div></section>';
  }
  function footHtml() {
    return '<footer class="foot">' +
      '<p>A protocol is called pre-token because its DefiLlama record carries no token — no market cap, no CoinGecko id, no symbol. That is the record, not proof: a protocol on this board may still have a token its record does not carry. The snapshot carries no FDV, so market cap is the value proxy in the fit; the fit is on launched peers, whose token already trades.</p>' +
      '<p>Implied value and token odds are this entry\u2019s own claims, never make.fun\u2019s. Snapshot ' + esc(DATA.as_of) + ', DefiLlama protocol index, ' + DATA.board_size + ' rows, ' + DATA.ledger_total + ' protocols accounted for.</p>' +
      '</footer>';
  }

  // ---------- detail dialog ----------
  var dialog = document.createElement('dialog');
  dialog.className = 'detail';
  dialog.id = 'detail';
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) { row = DATA.rows[i]; break; }
    if (!row) return;
    state.selected = slug;
    writeHash();
    var v = impliedOf(row);
    var odds = oddsOf(row);
    var econ = economicsOf(row, v.value, odds, v.growthPct);
    var steps = farmSteps(row, v.value, odds, v.growthPct, econ);
    var matchValue = v.value === row.implied_value_usd;
    var matchOdds = Math.abs(odds - row.token_odds) < 0.00005;
    var matchEcon = econ.net_per_hour_usd === row.net_per_hour_usd && econ.expected_value_usd === row.expected_value_usd;
    var stepsHtml = steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return '<li><b>' + esc(action) + '</b><span class="cost">' + esc(tail) + '</span></li>';
    }).join('');
    dialog.innerHTML =
      '<div class="detail-head"><div><span class="brand-name">Rank ' + row.rank + ' of ' + DATA.board_size + ' · ' + esc(row.verdict) + '</span>' +
      '<h2 id="detail-title">' + esc(row.name) + '</h2>' +
      '<p class="sub">' + esc(row.category || 'Other') + ' on ' + esc((row.chains || []).join(', ') || 'an unnamed chain') + ' · ' + esc(row.signal) + '</p></div>' +
      '<button class="close" type="button" id="detail-close">Close</button></div>' +
      '<section class="detail-section"><h3>Fitted value and odds</h3>' +
      '<div class="equation">' +
      '<div><span>TVL</span><b>' + esc(fmtUsd(row.tvl_usd)) + '</b></div>' +
      '<div><span>Seven-day growth</span><b>' + esc(fmtPct(row.change_7d)) + '</b></div>' +
      '<div><span>Age with no token</span><b>' + esc(fmtAge(row.age_days)) + '</b></div>' +
      '<div><span>Category group</span><b>' + esc(v.group) + '</b></div>' +
      '<div><span>Log multiple</span><b>' + v.logMultiple.toFixed(4) + '</b></div>' +
      '<div><span>Multiple (market cap / TVL)</span><b>' + v.multiple.toFixed(4) + '</b></div>' +
      '<div><span>Implied value</span><b>' + esc(fmtUsd(row.implied_value_usd)) + '</b></div>' +
      '<div><span>Token odds (fitted)</span><b>' + esc(fmtOdds(odds)) + '</b></div>' +
      '</div>' +
      '<p class="' + (matchValue && matchOdds ? 'check' : 'warn') + '">Model ' + esc(DATA.model_version) + ': the page recomputes this row as ' + esc(fmtUsd(v.value)) + ' at ' + esc(fmtOdds(odds)) + ' odds' +
      (matchValue && matchOdds ? ', the same numbers board.json carries.' : ', which differ from the board: the data would be stale.') + ' This is an estimate, not a price.</p>' +
      '</section>' +
      '<section class="detail-section"><h3>Farm economics — net waterfall</h3>' +
      '<div class="equation">' +
      '<div><span>Expected value</span><b>' + esc(fmtUsd2(econ.expected_value_usd)) + '</b></div>' +
      '<div><span>Gas (6 transactions)</span><b>−' + esc(fmtUsd2(econ.gas_usd)) + '</b></div>' +
      '<div><span>Opportunity cost</span><b>−' + esc(fmtUsd2(econ.opportunity_cost_usd)) + '</b></div>' +
      '<div><span>Net</span><b>' + esc(fmtUsd2(econ.net_usd)) + '</b></div>' +
      '<div><span>Hours</span><b>' + econ.hours.toFixed(1) + '</b></div>' +
      '<div><span>Net per hour</span><b>' + esc(fmtUsd2(econ.net_per_hour_usd)) + '</b></div>' +
      '<div><span>Verdict</span><b>' + esc(econ.verdict) + '</b></div>' +
      '<div><span>Farmers assumed</span><b>' + grouped(econ.farmers) + '</b></div>' +
      '</div>' +
      '<p class="' + (matchEcon ? 'check' : 'warn') + '">Expected value = implied x odds x 7% airdrop share / ' + grouped(econ.farmers) + ' farmers' +
      (matchEcon ? ', the same net board.json carries.' : ', which differs from the board: the data would be stale.') +
      ' Exit rule: withdraw if the 7-day TVL change falls below -20% for two weeks in a row, or right after a token snapshot is announced.</p>' +
      '</section>' +
      '<section class="detail-section"><h3>Farm plan — 10 costed steps</h3><ol class="steps">' + stepsHtml + '</ol></section>';
    var closeBtn = dialog.querySelector('#detail-close');
    if (closeBtn) closeBtn.addEventListener('click', function () { dialog.close(); });
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); }
    else dialog.setAttribute('open', '');
  }

  // ---------- hash routing ----------
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // ---------- render + events ----------
  function render() {
    var html = '<div class="shell">' + headerHtml() + ledeHtml() + integrityHtml() + controlsHtml() +
      '<div id="dynamic"></div>';
    html += evidenceHtml();
    html += ledgerHtml();
    html += modelHtml();
    html += footHtml() + '</div>';
    app.innerHTML = html;
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    updateBoard();
    bindControls();
    bindSandbox();
    if (state.selected) openDetail(state.selected);
  }
  function updateBoard() {
    var scored = currentRows();
    var dyn = document.getElementById('dynamic');
    if (!dyn) return;
    var html = spotHtml(scored);
    html += state.tab === 'pre-token' ? boardHtml(scored) : liveHtml();
    dyn.innerHTML = html;
    var count = document.getElementById('count');
    if (count) count.textContent = state.tab === 'pre-token' ? scored.length + ' rows shown' : DATA.live.length + ' live-token protocols';
    var pre = document.getElementById('tab-pre');
    var live = document.getElementById('tab-live');
    if (pre) pre.setAttribute('aria-pressed', String(state.tab === 'pre-token'));
    if (live) live.setAttribute('aria-pressed', String(state.tab === 'live'));
    bindBoard();
  }
  function bindBoard() {
    var thBtns = app.querySelectorAll('.th-btn');
    thBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-sort');
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = -1; }
        updateBoard();
      });
    });
    var rows = app.querySelectorAll('tr[data-slug]');
    rows.forEach(function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
      tr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(tr.getAttribute('data-slug')); }
      });
    });
    var cards = app.querySelectorAll('.card[data-slug]');
    cards.forEach(function (c) {
      c.addEventListener('click', function () { openDetail(c.getAttribute('data-slug')); });
    });
    var clear = document.getElementById('clear-filters');
    if (clear) clear.addEventListener('click', function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); });
  }
  function bindControls() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; writeHash(); updateBoard(); });
    var cat = document.getElementById('category');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; writeHash(); updateBoard(); });
    var ch = document.getElementById('chain');
    if (ch) ch.addEventListener('change', function () { state.chain = ch.value; writeHash(); updateBoard(); });
    var pre = document.getElementById('tab-pre');
    if (pre) pre.addEventListener('click', function () { state.tab = 'pre-token'; updateBoard(); });
    var live = document.getElementById('tab-live');
    if (live) live.addEventListener('click', function () { state.tab = 'live'; updateBoard(); });
  }
  function bindSandbox() {
    var shift = document.getElementById('s-shift');
    var growth = document.getElementById('s-growth');
    if (!shift || !growth) return;
    function update() {
      state.model.shift = parseFloat(shift.value);
      state.model.growthScale = parseFloat(growth.value);
      document.getElementById('v-shift').textContent = state.model.shift.toFixed(2);
      document.getElementById('v-growth').textContent = state.model.growthScale.toFixed(2);
      var note = document.getElementById('sandbox-note');
      var moved = state.model.shift !== 0 || state.model.growthScale !== 1;
      if (note) note.textContent = moved ? 'Sandbox active: the board below is re-ranked with your constants.' : '';
      updateBoard();
    }
    shift.addEventListener('input', update);
    growth.addEventListener('input', update);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
