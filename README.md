# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/c6179281-oss/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/c6179281-oss/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Evidence-first token launch radar for the make.fun token-radar-01 snapshot (radar-7: radar-5 scale and cover restored after radar-6 regressed; odds terms chosen by nested CV, net-positive farm verdicts). The cover seals itself — board totals, watchlist and ledger recomputed in-page with an FNV checksum — and leads with validation: blind median miss ×2.579 on the full peer set, measured 50%/80% interval coverage, Brier 0.178 / AUC 0.806, terms 11/11, expected total $1.52B, all 758 protocols in named buckets.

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
  (age spline knots 0.5/1/2/3/5y, size, asinh growth plus downside term,
  age × size, joint category dummies; added terms chosen by nested CV;
  no watchlist/market-cap leakage features). Blind AUC
  **0.806**, Brier **0.178** vs base-rate 0.247; placebo AUC 0.509. Odds are
  capped to [0.03, 0.85] and read as "how often similar peers record a token",
  never as a launch promise.
- **Ranking**: odds-weighted value = launch value × √odds (tempered, because
  odds are a propensity and age/category already shape both models). Both parts
  and the uncertainty band stay visible per row.
- **Farm plans**: 8 costed steps per row with capital tier, cheapest-listed-chain
  gas estimates, transaction count, weekly minutes, hold window, total fee
  budget, drop-required ppm, and a FARM / THIN / WAIT / SKIP verdict under a
  stated hurdle (capturing 1 ppm of expected value must beat gas plus a
  4.5%/yr T-bill charge, so FARM/THIN net $/hr is positive by construction;
  9 / 12 / 52 / 125 at build time, exact counts computed at run time).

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

The dashboard cover leads with the strongest blind evidence (full-set miss,
range honesty, odds AUC/Brier, terms 11/11 with coef/LOO/WF deltas and
REJECTED baselines, worth-farming 21 net-positive, watchlist 40/40), then
the ranked board with P25–P75 interval bars and farm capital/cost/hold. The model
page shows the out-of-fold scatter, odds calibration, baselines and the full
term-ablation tables; the ledger names all 758 protocols and their lanes.
