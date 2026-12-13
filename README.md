# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/c6179281-oss/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/c6179281-oss/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Evidence-first token launch radar for the make.fun token-radar-01 snapshot (radar-5: presentation revision; model math and blind validation unchanged). The cover seals itself — board totals, watchlist and ledger recomputed in-page with an FNV checksum — and leads with validation: blind median miss ×2.579 on the full peer set, measured 50%/80% interval coverage, Brier 0.180 / AUC 0.802, terms 10/10, all 758 protocols in named buckets.

## What it does

- **758 accounted for**: 198 ranked (records no token, rankable shape, watchlist
  40/40) + 416 records a token + 144 records no token but set aside as a
  representation / version / wrapped-staked product. The dashboard's ledger tab
  names every protocol and its reason.
- **Launch value**: Huber-robust ridge size curve for log10(market cap) on the
  92 peers that record a token with a usable market cap and share the ranked
  board's shape, plus a shrunk, capped semantic-group residual. Blind 5-fold median
  miss **×2.579** (flat multiple ×4.614, radar-2 style ×5.001, label-rotation
  placebo ×3.593); walk-forward by listed date **×2.717**.
- **Launch odds**: logistic peer-propensity model on 442 rankable-shape peers
  (age spline, size, asinh growth, joint category dummies; no watchlist/market-cap leakage features). Blind AUC
  **0.802**, Brier **0.180** vs base-rate 0.247; placebo AUC 0.509. Odds are
  capped to [0.03, 0.85] and read as "how often similar peers record a token",
  never as a launch promise.
- **Ranking**: odds-weighted value = launch value × √odds (tempered, because
  odds are a propensity and age/category already shape both models). Both parts
  and the uncertainty band stay visible per row.
- **Farm plans**: 8 costed steps per row with capital tier, cheapest-listed-chain
  gas estimates, transaction count, weekly minutes, hold window, total fee
  budget, break-even share, and a FARM / MARGINAL / WAIT verdict
  (20 / 140 / 38 at build time; exact counts are computed at run time).

All validation numbers are computed at run time from the sealed snapshot in
`lib/model.ts` (`validate()`), not hardcoded. A protocol here "records no
token" in DefiLlama's record; that is not proof it has none.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

Node 22.18+, standard library only, no network. Writes `out/board.json`
(rows + validation + accounting metadata), `out/data.js`, copies
`dashboard/` and `screenshots/`, writes `out/dossier.json`.
Two consecutive runs are byte-identical (verified 2026-12-12).

The dashboard cover leads with combined launch value and the strongest blind
evidence (odds AUC/Brier, full-set miss vs baselines, terms 10/10, watchlist
40/40), then the ranked board with farm capital/cost/hold per row. The model
page shows the out-of-fold scatter, odds calibration, baselines and the full
term-ablation tables; the ledger names all 758 protocols and their lanes.
