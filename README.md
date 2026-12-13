# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/c6179281-oss/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/c6179281-oss/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Evidence-first token launch radar for the make.fun token-radar-01 snapshot (radar-6: top-tier cover calibration, standard launch × odds implied value, self-consistent farm verdicts). The cover seals itself — board totals, watchlist and ledger recomputed in-page with an FNV checksum — and leads with validation: blind median miss ×2.579 on the full peer set, measured 50%/80% interval coverage, Brier 0.178 / AUC 0.806, terms 11/11, all 758 protocols in named buckets.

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
  (age spline with 0.5/1/2/3/5-year knots, size, asinh growth plus a
  downside-growth term, age × size interaction, joint category dummies; no
  watchlist/market-cap leakage features; added terms chosen by nested CV and
  paired alternative-fold tests). Blind AUC **0.806**, Brier **0.178** vs
  base-rate 0.247; placebo AUC 0.509. Odds are
  capped to [0.03, 0.85] and read as "how often similar peers record a token",
  never as a launch promise.
- **Ranking**: implied value = launch value × peer launch odds, the standard
  probability-weighted definition (about $1.02B total and $58.9M for #1 on this
  snapshot, versus about $1.52B / $63.9M under the earlier √odds tempering).
  Both parts and the out-of-fold P25–P75 residual band (×0.368–×2.147) stay
  visible per row.
- **Farm plans**: 8 costed steps per row with capital tier, cheapest-listed-chain
  gas estimates, transaction count, weekly minutes, hold window, total fee
  budget, required drop capture share, and a FARM / THIN / WAIT / SKIP verdict.
  FARM/THIN must clear the stated economics hurdle — capturing 1 ppm of implied
  value beats gas plus a 4.5%/yr T-bill charge on parked capital — so their
  net $/hr is positive by construction (6 FARM + 5 THIN, 42 WAIT, 145 SKIP on
  this snapshot).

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

The dashboard cover seals itself (recomputed board, FNV checksum, placebos
fail) and leads with blind evidence (full-set miss, range honesty, Brier/AUC,
terms 11/11, FARM + THIN counts, watchlist 40/40), all 758 protocols in named
buckets, then the ranked board with farm capital/cost/hold and net $/hr per
row. Screenshots: board, single-protocol dossier, FARM+THIN filtered board, model
evidence. The model page shows the out-of-fold scatter with its median-miss
band, odds calibration, farm economics, baselines and the full term-ablation
tables; the ledger names all 758 protocols and their lanes.
