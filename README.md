# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/nothingwin/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/nothingwin/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Token Launch Radar** — every protocol in the sealed DefiLlama snapshot, accounted for. The 416
protocols whose token already trades are shown apart; the 342 that record no token are split by
evidence: 198 ranked, 144 set aside with the reason printed. Nothing is dropped silently.

## The model

- **Value.** The 128 protocols whose token trades *and* whose market cap is recorded (the peers)
  teach a size curve — log₁₀(market cap) on log₁₀(TVL) — plus a per-category offset shrunk by peer
  count. A pre-token protocol's implied value is the curve's answer at its own TVL and category.
- **Terms on trial.** A seven-day growth term and a tokenless-age term were each fitted on half the
  peers and scored on the other half over four deterministic splits. Neither lowered the mean
  held-out error with at least 3 of 4 split wins, so **neither ships** — the dashboard prints the
  trial table. Age is used in the odds, where it does predict.
- **Odds.** A logistic fit over all 758 protocols (outcome: the record carries a token) on log-TVL,
  tokenless age, chain count and category. Held-out AUC 0.745–0.795 across the four splits.
- **Rank ranges.** 200 bootstrap resamples of the peers' residuals give every row a 90% rank range —
  the board admits its own uncertainty instead of printing false precision.
- **Farm plans.** Six steps per ranked protocol, generated from its category playbook and its main
  chain's gas tier, each step naming its cost and its time.

The dashboard re-fits the same curve in the page from the peer set and checks the board against it,
so the screenshots and the code cannot drift apart.

## Run it

```sh
node main.ts --input <kit>/input/snapshot.json   # writes /output (or $MAKEFUN_OUTPUT_DIR)
node test.mjs                                    # proof runs: gate shape + byte determinism
node shots.mjs                                   # re-render the three screenshots from out/
```

Node 22+, standard library only. MIT licensed.

---

<sub>Entered on [make.fun](https://make.fun/?ref=pn530k17&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
