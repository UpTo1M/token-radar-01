// Farm plans for the token radar.
//
// Every row's plan is derived from the protocol's own record — its
// category, its chains, its TVL, its age, its fitted implied value and its
// fitted token odds — never from a hand-written list of names. Each step
// states what to do, what it costs and how long it takes, because a plan
// without a cost is a slogan, not a plan. Ten steps: the verdict, the
// verify step, five actions, the sizing, the exit rule and the cost tally.
//
// THE ECONOMICS, stated so a reader can check them:
//   farmers       = TVL / $10,000 of average deposit, clamped to 1,000..100,000
//   expected value = implied value x token odds x 7% (the airdrop share) / farmers
//   gas           = 6 on-chain transactions x $3.00 on Ethereum, $0.75 elsewhere
//   opportunity cost = capital x 5% a year x hold days / 365
//   hours         = 3 active hours + half an hour every two weeks of holding
//   net           = expected value - gas - opportunity cost
//   verdict       = SKIP when the net per hour is below $0, WAIT when the
//                   odds are under 25% or the 7-day change is -20% or worse
//                   (the entry rule is broken), FARM otherwise.
// The assumptions are the same for every row, so the ranking of net
// dollars per hour comes from the row's own implied value, odds and TVL.

import type { SnapshotProtocol } from './model.ts';

/** One step before it is flattened to a string: action, cost, time. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The costed economics of one farm plan. */
export interface FarmEconomics {
  expected_value_usd: number;
  gas_usd: number;
  opportunity_cost_usd: number;
  net_usd: number;
  hours: number;
  net_per_hour_usd: number;
  verdict: 'FARM' | 'WAIT' | 'SKIP';
  farmers: number;
}

/** A step as one string: action, then cost and time, inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
export function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols need a longer qualifying window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** One farmer's share of the airdrop: the TVL implies this many farmers at $10,000 each. */
function farmersFor(p: SnapshotProtocol): number {
  return Math.min(100_000, Math.max(1_000, Math.round(p.tvl_usd / 10_000)));
}

/** Gas for six on-chain transactions on the protocol's main chain. */
function gasFor(p: SnapshotProtocol): number {
  const main = p.chains.length > 0 ? p.chains[0]! : '';
  return 6 * (main === 'Ethereum' ? 3 : 0.75);
}

/** The costed economics of farming this protocol. */
export function farmEconomics(
  p: SnapshotProtocol,
  implied: number,
  odds: number,
  growthPct: number,
  age: number | null,
): FarmEconomics {
  const farmers = farmersFor(p);
  const ev = (implied * odds * 0.07) / farmers;
  const gas = gasFor(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const opp = (capital * 0.05 * hold) / 365;
  const hours = 3 + hold / 14;
  const net = ev - gas - opp;
  const netPerHour = net / hours;
  let verdict: FarmEconomics['verdict'] = 'FARM';
  if (netPerHour < 0) verdict = 'SKIP';
  else if (odds < 0.25 || growthPct <= -20) verdict = 'WAIT';
  const round2 = (n: number): number => Math.round(n * 100) / 100;
  return {
    expected_value_usd: round2(ev),
    gas_usd: round2(gas),
    opportunity_cost_usd: round2(opp),
    net_usd: round2(net),
    hours: round2(hours),
    net_per_hour_usd: round2(netPerHour),
    verdict,
    farmers,
  };
}

/** Dollars with two decimals, no thousands separators (the gate counts characters). */
function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** A large dollar value, compact: $585.50M, $12.30K. */
function bigUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(2)}K`;
  return usd(n);
}

/** An integer with thousands separators, built by hand so it is identical on every runtime. */
function grouped(n: number): string {
  const s = String(Math.round(n));
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return out;
}

/** The category's one main action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Lend $${capital} of USDC on ${name} (${chain}) and borrow a small amount against it so both sides count.`;
  }
  if (c.includes('perpetual') || c.includes('derivative')) {
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged trade.`;
  }
  if (c.includes('leveraged farm')) {
    return `Open a $${capital} leveraged farming position on ${name} on ${chain} and keep it within a safe health factor.`;
  }
  if (c.includes('dex')) {
    return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and hold the LP receipt.`;
  }
  if (c.includes('yield')) {
    return `Deposit $${capital} into ${name}'s highest-yield vault on ${chain} and keep the shares.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds inside its app.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} and take one position in a live market on ${name}.`;
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return `Allocate $${capital} to a ${name} vault on ${chain} and keep the vault shares.`;
  }
  if (c.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly action that keeps the farm alive, by category. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return 'Repay a little, re-borrow a little, or add collateral so the account shows fresh activity.';
  if (c.includes('dex') || c.includes('yield')) return 'Claim or compound the yield once, or move a small amount between pools.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Close and reopen a small trade, or add a little margin.';
  if (c.includes('bridge')) return 'Bridge a small amount back or across again so the route stays active.';
  if (c.includes('staking') || c.includes('restak')) return 'Claim the staking rewards and restake them.';
  return 'Make one small qualifying action: a deposit, a swap, a vote, or a claim.';
}

/** A second distinct action for the same row, so the plan is a sequence, not one step repeated. */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply a second asset (for example $${Math.round(capital / 2)} of ETH) to ${name} on ${chain} so the account is not a single-asset deposit.`;
  }
  if (c.includes('dex')) {
    return `Swap a small amount through ${name}'s own router on ${chain} so the wallet shows trading activity as well as liquidity.`;
  }
  if (c.includes('yield')) {
    return `Stake the vault shares or claim the vault's own rewards on ${name}, so the position earns in two places.`;
  }
  if (c.includes('perpetual') || c.includes('derivative')) {
    return `Place one limit order on ${name} in addition to the market trade, so the account shows two kinds of activity.`;
  }
  return `Use ${name}'s second feature on ${chain} (its swap, stake or vote page) once, so the wallet is not a single-action account.`;
}

/** A third distinct action: the social / points step most launches count. */
function thirdActionFor(p: SnapshotProtocol): string {
  return `Join ${p.name}'s points or quests page from its own site and complete the free on-chain quests it lists, if any; skip any quest that asks for a payment.`;
}

/**
 * A protocol's farm plan: ten steps, each an action with a cost and a
 * time. The plan is derived from the protocol's own record, never from a
 * hand-written list of names.
 */
export function farmSteps(
  p: SnapshotProtocol,
  age: number | null,
  implied: number,
  odds: number,
  growthPct: number,
  econ: FarmEconomics,
): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  const verdictLine =
    econ.verdict === 'FARM'
      ? `Verdict: FARM. Expected value ${usd(econ.expected_value_usd)} (implied ${bigUsd(implied)} x ${(odds * 100).toFixed(0)}% odds x 7% airdrop share / ${grouped(econ.farmers)} farmers), net ${usd(econ.net_usd)} after costs, ${usd(econ.net_per_hour_usd)} an hour.`
      : econ.verdict === 'WAIT'
        ? `Verdict: WAIT. Expected value ${usd(econ.expected_value_usd)} (implied ${bigUsd(implied)} x ${(odds * 100).toFixed(0)}% odds x 7% airdrop share / ${grouped(econ.farmers)} farmers) is positive, but the odds are under 25% or the 7-day change is -20% or worse, so the entry rule is broken: watch, do not deposit yet.`
        : `Verdict: SKIP. Expected value ${usd(econ.expected_value_usd)} (implied ${bigUsd(implied)} x ${(odds * 100).toFixed(0)}% odds x 7% airdrop share / ${grouped(econ.farmers)} farmers) does not cover the ${usd(econ.gas_usd)} of gas and the ${usd(econ.opportunity_cost_usd)} of opportunity cost: net ${usd(econ.net_usd)}.`;
  return [
    {
      text: verdictLine,
      cost: 'nothing to read the verdict',
      time: '1 minute',
    },
    {
      text: 'Set up a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline on paper.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: `Before you deposit, open ${p.name} from its own site or its own X account and check the contract address on ${chain}'s explorer, so you are not farming a look-alike.`,
      cost: 'nothing to check',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondActionFor(p, capital, chain),
      cost: `about $${Math.max(1, Math.round(gas / 2))} of gas`,
      time: '10 minutes',
    },
    {
      text: thirdActionFor(p),
      cost: 'nothing but gas if a quest needs a transaction',
      time: '10 minutes',
    },
    {
      text: `${weeklyFor(p)} Do it once a week so the activity spans more than one snapshot.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted across several snapshots.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Exit rule: withdraw the whole position if the 7-day TVL change falls below -20% for two weeks in a row, or right after ${p.name} announces a token snapshot; otherwise hold the full ${hold} days and claim only from the link the protocol itself publishes.`,
      cost: 'about $2 of gas to exit',
      time: '10 minutes to exit',
    },
    {
      text: `Cost tally: gas ${usd(econ.gas_usd)} for six transactions, opportunity cost ${usd(econ.opportunity_cost_usd)} on $${capital} at 5% a year for ${hold} days, ${econ.hours.toFixed(1)} hours of your time, net ${usd(econ.net_usd)} (${usd(econ.net_per_hour_usd)} an hour). Write the wallet, the dates and every transaction in a farm log.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}
