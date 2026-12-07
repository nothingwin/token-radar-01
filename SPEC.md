# token-radar-01 — BUILD SPEC (target: rank 1)

## The competition
- "Build the best token launch radar" — $1,325 pot, 10 paid places (#1 = $1,000), deadline 14 Des 10:00 UTC.
- Entry: repo with main.ts (Node 22, stdlib only) that reads the sealed DefiLlama snapshot
  (758 protocols, 40 on the watchlist, 342 pre-token), writes board.json + data.js + dashboard/ +
  screenshots/ + dossier.json (via vendor/makefun-board.ts, byte-for-byte the kit's copy).
- Scoring: gate (7 rows, pass/fail) then an AI judge, pairwise, win rate. Final = screened
  (dev-rating shortlist at place 40) → Swiss → race at prize boundaries → playoff.
- Judge criteria, in order: (1) working radar — full watchlist coverage, ranks by a stated implied
  value, screenshots and code agree; (2) the value model — implied value follows from the snapshot's
  own figures (TVL, 7d growth, tokenless age), never a hardcoded name list, live tokens separated
  from pre-token; (3) farm plans — concrete steps with cost and time; (4) the page — sortable,
  filterable, detail view per protocol; (5) it looks made — chosen palette, consistent type/spacing.
- House calibration strengths (Bradley-Terry): 1-weak 0.014, 2-plain (= starter) 0.593, 3-mid 0.782,
  4-strong 1.081, r1 1.565, r2 2.310, r3 3.253. Target: clearly stronger than r3.

## What the field's leaders do (leaderboard, 7 Des)
- Fitted size-curve: regress live peers' market cap on TVL, apply the curve to pre-token protocols.
- Token odds from the peers' record, with a held-out AUC printed as evidence.
- Every model term kept only if it passes held-out tests; the tests are shown in the dashboard.
- All 758 protocols accounted for: ranked board + live tokens + set-aside with named reasons.
- Bootstrap rank ranges; integrity / self-check strip on the cover.

## My build (all code written from scratch in my session; only vendor/makefun-board.ts is the kit's)
- lib/model.ts — the model, fitted at run time from the snapshot itself:
  - Peer set = protocols whose token trades (mcap recorded). Two-pass trimmed log-log OLS:
    log10(mcap) = a + b*log10(TVL); per-category ratio adjustments shrunk by peer count.
  - Growth and age terms admitted only if they cut held-out log-error on a deterministic
    slug-parity split of the peers, tested twice (two splits); the verdicts ship in data.js and
    are printed in the dashboard's method panel.
  - Token odds: logistic fit on all 758 (outcome: records a token) over log-TVL, age, chain count
    and category group; held-out AUC computed and printed.
  - Bootstrap rank ranges: seeded PRNG, 200 resamples of peer residuals → per-protocol rank range.
  - Board = every rankable pre-token protocol (pre-token minus the watchlist rule's exclusions:
    Bridge / Canonical Bridge / Liquid Staking / Liquid Restaking / Restaked BTC / CEX categories,
    versioned names, wrapped/staked/staking names, exchange-prefixed names). Excluded pre-token
    protocols are accounted in the dashboard's set-aside lane with the reason and their curve value.
  - Farm plans: 6 steps per protocol, generated from its own record (category action, chain gas
    tier, TVL-tier capital, age-based hold window), every step carrying a $ cost and a time.
- dashboard/ — hand-written HTML/CSS/JS, no framework, no network. Dark radar theme.
  Header stats + self-check strip; lane tabs (Ranked / Live tokens / Set aside); search +
  category + chain + watchlist-only filters; sortable board; detail view per protocol with an SVG
  size-curve plot (peers + this protocol + fitted curve), model decomposition, rank-range bar and
  the farm plan; method panel with the fitted coefficients and held-out results.
  app.js re-implements the same fit from data.js so the page's numbers and the code agree.
  Total dashboard source stays under 64 KB so the judge reads all of it.
- screenshots/ — 1440x900, staged by query string: 1-board.png (cover: header + top of board),
  2-detail.png (a watchlist protocol's detail with curve plot), 3-filtered.png (a filtered view).
- Tests: test.mjs runs main.ts twice on the kit snapshot — gate shape (rows, ranks, coverage,
  farm-step lengths), byte-identical outputs, dashboard size + no-network scan.

## Iteration loop (score-based, per bos's escalation)
submit → read dev provisional rate + judge reasons → fix the weakest criterion → resubmit.
Budget: at most 10 submissions total, 5/day; the last one before the deadline is the final entry,
so the best version goes last. Score history is recorded in RESULTS.md per round.
