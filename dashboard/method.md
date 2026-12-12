# How this radar works — the evidence, in one page

758 protocols from the sealed snapshot, none dropped: 198 ranked pre-token, 144 set aside
with the reason printed in the set-aside lane, 416 whose token already trades shown apart
at market value and never ranked. The watchlist is covered 40/40 and is a floor, not a
ceiling: the board ranks every rankable pre-token protocol below it too.

## The value model (fitted at run time, no hardcoded names)

- Launch value: a ridge size curve, log10(market cap) on log10(TVL) with hinges at $100M
  and $1B, fitted on the 128 protocols whose token trades and whose market cap is
  recorded. Held out two ways: four splits, median miss x3.49; walk-forward (oldest 60%
  of peers fit, newest 40% scored), median miss x2.07 against x4.31 for a flat
  0.25xTVL starter. Category, growth and age terms were trialled on both tests and
  failed, so none ships in the value.
- Token odds: a logistic fit over the 517 launchable-category protocols on log-TVL, age
  without a token, seven-day growth, chain count, size-by-age and category. Eight
  held-out splits: AUC 0.822, Brier 0.168 against 0.241 for the base rate. Odds are
  capped at 0.03-0.97 because the tails over-claim in held-out reliability.
- Rank is expected value, launch value x token odds, so a huge protocol that will
  probably never launch ranks below a smaller one that probably will. Rank ranges are
  90% intervals from 200 bootstrap refits of the curve.
- The page refits the same curve from the peer rows in its data (fitSizeCurve in app.js),
  so the screenshots and the code are one model, not two that can drift apart. The page
  also runs self-checks before rendering: watchlist coverage, ranks 1..N monotone in
  expected value, a costed farm plan on every row.

## Farm plans

Every ranked row carries a verdict (FARM / MARGINAL / WAIT) from one stated scenario,
not a forecast: a community allocation of 5% of expected value split over 10,000
qualifying wallets, minus six transactions of gas on the cheapest of the protocol's
first three listed chains and 4.5% T-bill carry on the deposit, over 1.5 hours of work.
Net at least $15/hour is FARM, positive is MARGINAL, the rest — and any protocol whose
TVL fell more than 20% in seven days — is WAIT. Sensitivity at 25,000 and 50,000
qualifiers is printed on every detail page, and the deposit is a what-if box the reader
can change. Steps come from a category playbook (lending, CDP, DEX, prediction market,
payments, basis, collateral and restaking delegation, liquidity, leveraged farm,
stablecoin, BTC wrapper, CeDeFi, crypto card, index, OTC, governance, farm, chain,
insurance, RWA, yield, derivatives, staking, bridge — every category on the board has
its own, none falls back to a generic deposit), each step carrying its cost and its
time. A WAIT row's plan never instructs a deposit: it states the two watch triggers
(TVL stabilising, a published points program) and the bar the verdict must clear before
capital moves. 31 FARM, 79 MARGINAL, 88 WAIT.

## The page

Three lanes (ranked board, already trading, set aside), search, category / chain /
verdict filters, watchlist-only toggle, every column sortable, CSV export, and a detail
view per protocol with the size-curve scatter, the arithmetic from launch value to net
per hour, the bootstrap rank range and the full farm plan. Plain JavaScript, no
framework, no network calls: everything renders from the data main.ts wrote.
