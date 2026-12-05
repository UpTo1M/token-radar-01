# Token Radar v2 — report

**Entry:** token-radar-01 ($1,325) — rebuilt as a Muse subagent under the current kit (level 108), after the 2026-11-21 submission was rejected at the transcript gate (bundle made with kit level 18; entries from 18 Nov 12:00 UTC need a run record from kit level 20+).
**Repo:** `https://github.com/UpTo1M/token-radar-01` — v2 built on remote HEAD `83115716` (the submitted v1 commit; local history was stale and unrelated, content verified byte-identical before reset).
**Deadline:** Mon 2026-12-14 10:00 UTC.
**Status:** Build complete, kit check run (see below). NOT submitted — submit approval is bos's call.

## What changed vs v1

- **Value model radar-2 → radar-3 (fitted, not hand-tuned).** log(market cap / TVL) regressed on log TVL, 7-day growth, log age, chain count and nine category groups; ridge λ=30, fit on 118 launched peers (market cap is the value proxy — the snapshot carries no FDV). Random 80/20 split median miss **3.00x** (radar-2 5.68x, starter 5.54x); walk-forward by listed_at **3.64x** (radar-2 5.07x, starter 5.24x); 20-seed repeated splits mean 3.85x (radar-2 5.17x). The 2.5x target was NOT reached — the snapshot carries no tokenomics, so market cap / TVL spans 0.000x–400x. Shuffled-target control 6.52x / 6.54x, R² negative: fails as it should.
- **Token-odds model (new).** Logistic regression on the same features, launched (118) vs rankable pre-token (289). Random split AUC **0.763**, Brier 0.199 vs base-rate 0.232; walk-forward AUC **0.791**; 10-seed mean AUC 0.733. Shuffled labels AUC 0.580: fails as it should.
- **Board 226 → 178 rows.** v1 ranked 48 bridges, liquid-staking and staking-named protocols below the floor. v2 follows the watchlist rule strictly, so only 138 rankable protocols exist below the floor (40 watchlist + 138 early). Top 5: Steakhouse Financial $74.0M, Veda $62.0M, Anemoy Capital $48.5M, Bittensor dTAO $45.6M, Gauntlet $41.4M.
- **Farm plans 7 → 10 costed steps, with economics.** Per row: expected value = implied × odds × 7% / farmers (TVL/$10,000, clamped 1,000–100,000), gas for six transactions, 5% yearly opportunity cost, net $/hour, verdict FARM/WAIT/SKIP (59/68/51), exit rule, cost tally. The detail view shows the net waterfall.
- **Integrity strip + self-check line, evidence panel, 758-protocol ledger, never-ranked giants** (Rain $2.65B, OKX $1.97B, Aave V2 $1.72B). All visible on the dashboard; the strip and the held-out numbers are in screenshot 1.
- **Dashboard source 39,455 → 58,059 bytes** (cap 65,536). Dossier 791,175 bytes (cap 1.5 MiB).
- **Title:** "Token Radar v2: value + odds fitted and tested held-out twice, integrity strip, costed farm verdicts".

## Board (from the sealed snapshot, 2026-11-14)

- 758 protocols, 40 on the watchlist, **178 rows** (40 watchlist + 138 early), 24 live-token set aside.
- Ranks exactly 1..178, implied values strictly non-increasing, 178 distinct values.
- Watchlist coverage: 40/40. Farm steps: 10 per row, lengths 133–323 chars (gate: 3–12 steps, 20–600 chars).
- Ledger sums to 758: 178 ranked + 144 live-token + 272 token-on-record-no-mcap + 144 excluded by the watchlist rule + 20 above the floor not on the watchlist + 0 rankable below the floor left off.

## Screenshots — real renders

Rendered with the Playwright headless shell (`chromium_headless_shell-1255`), 1440×900, from the generated `out/dashboard/` + `out/data.js`. The first render run produced three identical images (hash-only navigations do not reload the page); re-rendered with distinct query strings so each view loads fresh.

| File | View | Size |
|---|---|---|
| `screenshots/1-board.png` | Board (default, integrity strip + evidence line visible) | 190,347 B |
| `screenshots/2-detail.png` | Detail dialog for Steakhouse Financial (`#p=steakhouse-financial`), fitted inputs + net waterfall | 175,013 B |
| `screenshots/3-filtered.png` | Filtered view, category Lending (`#category=Lending`, 14 rows) | 182,883 B |

Each is ≤512 KiB, long side 1440, short side 900. No console errors on any view.

## Kit check

Run with the current kit (see the build log for the full result). The check is run with the transcript bundle; the bundle step is recorded in `~/workspace/makefun/token-radar-v2-build-log.md`.

## How to run

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json
```

## Remaining steps for the main agent (do NOT do these here)

1. Review this report and the build log; approve (or reject) the submit.
2. Bundle the transcript (`makefun.mjs bundle ... --system-prompt ~/workspace/system/system_prompt.md --muse-usage ...`) and re-run the kit check with `--transcripts` — expect `ok:true, failed:[]`.
3. Submit (7 submissions left in total per the 2026-12-04 assessment; the record attempt on 2026-12-04 noted today 5/5, hard limit 39/40 — re-check the live quota at submit time; last submission before the deadline is final).

## Notes

- The generated `out/` directory is intentionally **not** tracked in git (`.gitignore`); the grader regenerates it by running `main.ts`.
- `makefun record` does NOT apply to this competition: the server refuses it (HTTP 400, "token-radar-01 does not take recorded transcripts"). The build ran as a recorded Muse subagent session instead, per the skill's pivot clause; the transcript bundle is made with the current kit CLI.
- The system prompt for the bundle must be the app's own prompt at `~/workspace/system/system_prompt.md` — a task-brief file is rejected as "not the app's own prompt".
- The fit scripts and numbers live in `~/workspace/makefun/token-radar-v2-fit/` (outside the repo, not part of the entry).
