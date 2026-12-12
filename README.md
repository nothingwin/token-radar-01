# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/nothingwin/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/nothingwin/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Token Launch Radar** — every protocol in the sealed DefiLlama snapshot, accounted for. The 416
protocols whose token already trades are shown apart; the 342 that record no token are split by
evidence: 198 ranked, 144 set aside with the reason printed. Nothing is dropped silently.

## The model (ranked by expected value)

- **Launch value.** The 128 protocols whose token trades *and* whose market cap is recorded (the
  peers) teach a ridge size curve — log₁₀(market cap) on log₁₀(TVL) with hinges at $100M and $1B.
  Tested held out twice: four splits (median miss ×3.49) and walk-forward, oldest 60% of peers
  fitting the newest 40% (median miss **×2.07**, against ×4.31 for a flat 0.25×TVL starter).
  Category offsets, growth and age terms failed both trials for value, so none ships there.
- **Token odds.** A logistic fit over the 517 launchable-category protocols (bridges, liquid
  staking/restaking, CEX and chains cannot launch their own token) on log-TVL, age, seven-day
  growth, chain count, size-by-age and category. Eight held-out splits: **AUC 0.822, Brier 0.168**
  against 0.241 for the base rate.
- **Rank = expected value** (launch value × token odds), with 90% rank ranges from 200 bootstrap
  *refits* of the curve.
- **Farm verdicts.** Every row: FARM / MARGINAL / WAIT from a stated scenario (5% of expected
  value split over 10,000 qualifying wallets, minus gas on the cheapest of its first three listed chains and T-bill carry, per
  hour of work), a seven-step plan with cost and time per step from the protocol's own
  category playbook (all 33 board categories covered, no generic fallback), sensitivity
  at 25k/50k qualifiers, a what-if deposit box, and a >20% weekly TVL fall as the exit
  rule. WAIT rows get a watch plan with named triggers, never a deposit instruction.
  31 FARM · 79 MARGINAL · 88 WAIT.

The dashboard re-fits the same curve in the page from the peer set, so the screenshots and the
code cannot drift apart. Board exports to CSV from the page.

## Run it

```sh
node main.ts --input <kit>/input/snapshot.json   # writes /output (or $MAKEFUN_OUTPUT_DIR)
node test.mjs                                    # proof runs: gate shape + byte determinism
node shots.mjs                                   # re-render the three screenshots from out/
```

Node 22+, standard library only. MIT licensed.

---

<sub>Entered on [make.fun](https://make.fun/?ref=pn530k17&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
