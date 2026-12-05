# Token Radar v2: value + odds fitted and tested held-out twice, integrity strip, costed farm verdicts

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/UpTo1M/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/UpTo1M/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads a sealed DefiLlama snapshot of 758 protocols, finds the ones with no token on record, and ranks them by implied value — what a launch would be worth if the protocol's record stayed as it is. The watchlist is the floor (40 protocols with at least $50M of TVL and no token on record); the board adds 138 rankable pre-token protocols below that floor. Every row carries fitted token odds and a costed farm verdict (FARM / WAIT / SKIP) with a net $/hour, and the dashboard shows the held-out evidence, an integrity strip, and a ledger accounting for all 758 protocols.

Built for the [make.fun Token Radar bounty](https://make.fun/bounty/token-radar-01).

## The model (radar-3, fitted)

Implied value and token odds are fitted on the snapshot's own launched peers, not hand-tuned. No protocol name is special-cased, and no row is hand-picked. The snapshot carries no FDV, so market cap is the value proxy in the fit.

```
log(market cap / TVL) = -1.566 - 0.3769·ln(TVL/1e8) - 2.9687·growth
  - 0.0300·ln(1+age) - 0.0195·chains + category
implied = TVL × exp(log multiple)
```

Ridge regression (λ=30) on 118 launched peers — protocols whose token trades, after dropping the 16 with a zero or negative market cap, the 11 CEX and the versioned pools. Held out twice:

| Test | Fitted | radar-2 (v1, hand-tuned) | Kit starter |
|---|---|---|---|
| Random 80/20 split (n=24), median miss | **3.00x** | 5.68x | 5.54x |
| Walk-forward by listed_at (n=27), median miss | **3.64x** | 5.07x | 5.24x |
| Repeated random splits (20 seeds), mean | **3.85x** | 5.17x | — |

The 2.5x target was not reached: the snapshot carries no tokenomics (supply, vesting, unlocks), so market cap / TVL spans 0.000x–400x. A shuffled-target fit reaches only 6.52x / 6.54x with a negative R² — the noise control fails, as it should. Growth enters negatively, fitted not assumed: a TVL surge dilutes the multiple, because a token's value does not surge with the TVL in the denominator. Big protocols carry lower multiples: launched peers at TVL ≥ $1B show a median market cap / TVL of 0.029, at $100M–$1B 0.104, under $100M 0.323.

**Token odds** are a logistic regression on the same features: launched (118) vs rankable pre-token (289); the 272 protocols that record a token but carry no market cap are neither class and were left out. Random split AUC **0.763**, Brier 0.199 vs base-rate 0.232; walk-forward AUC **0.791**, Brier 0.082 vs 0.084; repeated splits (10 seeds) AUC mean 0.733. Shuffled labels reach AUC 0.580 — it fails the 0.75 bar, as it should.

**Integrity:** v1 ranked 48 bridges, liquid-staking and staking-named protocols below the floor. v2 ranks none of them: the board follows the watchlist rule (no bridges, liquid-staking, restaked or CEX products, no versioned pools, no wrapped or staked names, no exchange products), and the dashboard's integrity strip proves it — 40/40 watchlist, 0 excluded-category rows, ranks 1..178, non-increasing implied values, 10 farm steps on every row.

## Farm economics

Every row carries a 10-step plan with a costed verdict. Expected value = implied × odds × 7% airdrop share / farmers, where farmers = TVL / $10,000 clamped to 1,000–100,000. Gas assumes six on-chain transactions ($3.00 on Ethereum, $0.75 elsewhere); opportunity cost is 5% a year on the capital ($50–$250 by TVL) over the hold (30–60 days by age). Verdict: SKIP when the net per hour is below $0, WAIT when the odds are under 25% or the 7-day change is −20% or worse, FARM otherwise. Every plan ends with an exit rule (withdraw if the 7-day change falls below −20% for two weeks in a row, or right after a token snapshot is announced) and a cost tally. In this snapshot: 59 FARM, 68 WAIT, 51 SKIP.

## The ledger

All 758 protocols are accounted for in named lanes: 178 ranked pre-token, 144 live-token priced at market cap, 272 with a token on record but no market cap, 144 pre-token excluded by the watchlist rule, 20 above the floor but not on the watchlist (the watchlist also reads a parent protocol this snapshot does not carry — set aside, not ranked), 0 rankable below the floor left off the board. Never ranked, by name: Rain ($2.65B market cap), OKX ($1.97B), Aave V2 ($1.72B) — their tokens already trade, so the market prices them.

## Run it

Node 22 or later, standard library only — no dependencies to install.

```sh
# In the grader's container, the sealed snapshot is at /input and the
# output goes to /output:
node main.ts

# Locally, point at the kit's snapshot and an output directory:
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

`main.ts` writes `board.json` (the ranked board), `data.js` (the dashboard's data), `dashboard/` and `screenshots/` (copied), and `dossier.json` (written last, with the vendored `vendor/makefun-board.ts` library). It refuses a board the gate would refuse and refuses a screenshot over the 512 KiB cap or not a PNG/JPEG.

## The dashboard

Open `dashboard/index.html` (it reads `data.js` beside it). It shows the top 5 to farm next, the integrity strip and held-out evidence, a sortable and filterable board (search, category, chain, pre-token / live-token tabs, odds and verdict columns), a detail view for each protocol with the fitted inputs, the token odds and the net waterfall for its farm plan, the evidence panel with the fit table and coefficients, the 758-protocol ledger, and a model sandbox — move the value shift or the growth sensitivity and the board re-ranks live with the same fitted function `board.json` was built from. The page recomputes each row and checks it against `board.json`.

## Layout

```
main.ts                  runner: snapshot in, board + dashboard + dossier out
lib/model.ts             radar-3 model: fitted value + odds, ranking, ledger, integrity
lib/plan.ts              costed farm economics + 10-step plans
vendor/makefun-board.ts  make.fun dossier library, copied byte-for-byte from the kit
dashboard/index.html     dashboard shell
dashboard/app.css        dark theme
dashboard/app.js         renders the board, evidence, ledger, detail view, sandbox
screenshots/             three real renders of this dashboard (board, detail, filtered)
```

## Attribution

Snapshot: DefiLlama protocol index, fetched 2026-11-14. The `vendor/makefun-board.ts` library is the make.fun kit's own file, copied byte-for-byte; everything else in this repository was authored fresh for this entry. Implied value and token odds are this entry's own claims, never make.fun's. A protocol is called pre-token because its DefiLlama record carries no token — no market cap, no CoinGecko id, no symbol. That is the record, not proof: a protocol on this board may still have a token its record does not carry.

## License

MIT — see [LICENSE](LICENSE).
