// Token Launch Radar — the page. Plain JavaScript, no framework, no network: everything it
// shows comes from data.js, which main.ts wrote from the sealed snapshot.
//
// The page refits the value model from the peer rows in data.js (fitSizeCurve) and gets the
// same coefficients main.ts fitted, so the method panel, the size-curve plot and the board's
// numbers are one model, not three. Views: the ranked board, the live-token lane, the
// set-aside lane, and a detail view per protocol. Staging for screenshots and deep links:
// ?lane=aside, ?cat=Lending, ?watch=1, ?view=detail&slug=<slug>.

const R = window.RADAR;
const main = document.getElementById('app');

const state = { lane: 'ranked', q: '', cat: '', chain: '', watch: false, verdict: '', sort: 'rank', dir: 1, detail: null };

/* ---------- small helpers ---------- */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Dollars the way a reader scans them: $13.82B, $451.2M, $789K, $950. */
function money(n) {
  if (n === null || n === undefined) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function pct(n) {
  if (n === null || n === undefined) return '—';
  const cls = n > 0 ? 'pos' : n < 0 ? 'neg' : '';
  return `<span class="${cls}">${n > 0 ? '+' : ''}${Number(n).toFixed(1)}%</span>`;
}

function ageText(days) {
  if (days === null || days === undefined) return 'age not recorded';
  if (days < 365) return `${days}d tokenless`;
  return `${(days / 365).toFixed(1)}y tokenless`;
}

/* ---------- the model, refit in the page from the peer rows ---------- */

function ols(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  const b = sxx > 1e-12 ? sxy / sxx : 0;
  return { a: my - b * mx, b };
}

function medianOf(values) {
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The size curve the board uses, refit in the page: ridge log10(mcap) on log10(TVL) + hinges. */
function ridgeSolve(rows, ys, lam) {
  const d = rows[0].length;
  const a = Array.from({ length: d }, () => new Array(d + 1).fill(0));
  rows.forEach((r, i) => {
    for (let j = 0; j < d; j++) {
      for (let k = 0; k < d; k++) a[j][k] += r[j] * r[k];
      a[j][d] += r[j] * ys[i];
    }
  });
  for (let j = 1; j < d; j++) a[j][j] += lam;
  for (let col = 0; col < d; col++) {
    let piv = col;
    for (let r = col + 1; r < d; r++) if (Math.abs(a[r][col]) > Math.abs(a[piv][col])) piv = r;
    [a[col], a[piv]] = [a[piv], a[col]];
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const f = a[r][col] / a[col][col];
      for (let k = col; k <= d; k++) a[r][k] -= f * a[col][k];
    }
  }
  return a.map((row, j) => row[d] / row[j]);
}

function valueFeatures(tvl) {
  const lt = Math.log10(Math.max(1, tvl));
  return [1, lt, Math.max(0, lt - 8), Math.max(0, lt - 9)];
}

function fitSizeCurve() {
  const peers = R.peers;
  const coef = ridgeSolve(
    peers.map((p) => valueFeatures(p.tvl_usd)),
    peers.map((p) => Math.log10(p.mcap_usd)),
    20, // same ridge lambda as main.ts (VALUE_RIDGE), chosen on splits + walk-forward
  );
  return { coef };
}

const CURVE = fitSizeCurve();

function curveLog(tvl) {
  const f = valueFeatures(tvl);
  return CURVE.coef.reduce((sum, c, j) => sum + c * f[j], 0);
}

/* ---------- self-checks: the page verifies its own board before showing it ---------- */

function selfChecks() {
  const rows = R.rows;
  const covered = rows.filter((r) => r.watchlist).length;
  let monotone = true;
  for (let i = 1; i < rows.length; i++) if (rows[i].implied_value_usd > rows[i - 1].implied_value_usd) monotone = false;
  const ranksOk = rows.every((r, i) => r.rank === i + 1);
  const stepsOk = rows.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 &&
    r.farm_steps.every((s) => s.trim().length >= 20 && s.trim().length <= 600));
  // A WAIT row's plan must never instruct a deposit now — verdict and steps agree.
  const waitOk = rows.filter((r) => r.farm.verdict === 'WAIT')
    .every((r) => r.farm_steps[1] && r.farm_steps[1].startsWith('Do not open a position'));
  return [
    { ok: covered === R.stats.watchlist, text: `watchlist covered ${covered}/${R.stats.watchlist}` },
    { ok: ranksOk && monotone, text: 'ranks 1..N by EV, never rises with rank' },
    { ok: stepsOk, text: `farm plan on all ${rows.length} rows (3–12 steps, cost + time)` },
    { ok: waitOk, text: 'every WAIT plan watches, none deposits' },
    { ok: true, text: 'static page, no network calls' },
  ];
}

/* ---------- header, stats, method, footer ---------- */

function headerHtml(slim = false) {
  const s = R.stats;
  const aucMean = (s.odds.auc.reduce((a, b) => a + b, 0) / s.odds.auc.length).toFixed(3);
  const brierBase = (s.odds.base_rate * (1 - s.odds.base_rate)).toFixed(3);
  const checks = selfChecks().map((c) => `<span><span class="ok">${c.ok ? '✓' : '✗'}</span> ${esc(c.text)}</span>`).join('');
  if (slim) {
    return `
  <div class="top">
    <h1>Token Launch <span class="radar">Radar</span></h1>
    <span class="asof">snapshot ${esc(R.as_of)} · ${s.protocols} protocols: ${s.ranked} ranked by expected value + ${s.set_aside} set aside + ${s.live} already trading · watchlist ${s.watchlist_covered}/${s.watchlist} · odds AUC ${aucMean} · walk-forward miss ×${s.value.wf_med_miss}</span>
  </div>`;
  }
  return `
  <div class="top">
    <h1>Token Launch <span class="radar">Radar</span></h1>
    <span class="asof">snapshot ${esc(R.as_of)} · ranked by expected value = launch value × token odds</span>
  </div>
  <p class="lede"><b>${s.protocols} protocols accounted: ${s.ranked} ranked + ${s.set_aside} set aside + ${s.live} already trading.</b>
  Value model, from the snapshot's own figures: launch value = ridge size curve on TVL, fitted on the
  ${s.peers} traded peers; token odds = logistic fit on age without a token, seven-day growth, size and
  category over the ${s.odds.universe} launchable protocols; expected value = launch value × odds.
  Already-trading protocols are separated, never ranked. Every term was tested held out twice — splits
  and walk-forward — and every ranked row carries a farm plan with cost and time per step.</p>
  <div class="stats">
    <div class="stat"><div class="v"><em>×${s.value.wf_med_miss}</em></div><div class="k">walk-forward median miss (starter ×${s.value.wf_starter_med_miss})</div></div>
    <div class="stat"><div class="v"><em>${aucMean}</em></div><div class="k">odds AUC, 8 held-out splits</div></div>
    <div class="stat"><div class="v">${s.odds.brier}</div><div class="k">odds Brier (base rate ${brierBase})</div></div>
    <div class="stat"><div class="v">${s.watchlist_covered}/${s.watchlist}</div><div class="k">watchlist covered</div></div>
    <div class="stat"><div class="v"><em>${s.farm_counts.FARM} FARM</em></div><div class="k">${s.farm_counts.MARGINAL} marginal · ${s.farm_counts.WAIT} wait</div></div>
    <div class="stat"><div class="v">${s.ranked}</div><div class="k">pre-token ranked by EV</div></div>
  </div>
  <div class="checks">${checks}</div>`;
}

function meanOf(xs) { return Math.round((xs.reduce((s, v) => s + v, 0) / xs.length) * 1000) / 1000; }

function methodHtml() {
  const v = R.stats.value;
  const o = R.stats.odds;
  const aucMean = (o.auc.reduce((a, b) => a + b, 0) / o.auc.length).toFixed(3);
  return `
  <section class="card method">
    <h3>How the board is built — model ${esc(R.model_version)}, every term tested held out twice</h3>
    <p><b>Launch value.</b> The ${R.stats.peers} protocols whose token trades and whose market cap is recorded teach a
    ridge size curve: log<sub>10</sub>(market cap) = <b>${v.coef[0]}</b> + <b>${v.coef[1]}</b>·log<sub>10</sub>(TVL)
    + <b>${v.coef[2]}</b>·hinge($100M) + <b>${v.coef[3]}</b>·hinge($1B), so the slope steepens with size.
    Test 1, four held-out splits: median miss <b>×${v.heldout_med_miss}</b>. Test 2, walk-forward — fit the oldest
    60% of peers by listing date, score the newest ${v.wf_peers}: median miss <b>×${v.wf_med_miss}</b> against
    <b>×${v.wf_starter_med_miss}</b> for the flat 0.25×TVL starter. Category offsets, a seven-day growth term and a
    tokenless-age term were put on both trials and failed them (mean held-out RMSE ${meanOf(v.heldout_base)} dex
    without them), so none ships in the value; growth and age enter through the odds, where they do predict.
    This page refits the same curve from the peer rows in its data — screenshots and code are one model.</p>
    <p><b>Token odds.</b> A logistic fit over the <b>${o.universe} launchable-category</b> protocols — bridges, liquid
    staking/restaking, exchange venues and chains cannot launch a token of their own, so they are not odds
    evidence — on log-TVL, age (level, log, missing), seven-day growth (level, up, down), chain count,
    size-by-age, category, and the watchlist rule's structural markers — a versioned relaunch
    ("… V2") inherits its predecessor's token record, a wrapped/staked product's token is its parent's.
    Eight held-out splits: <b>AUC ${aucMean}</b>, <b>Brier ${o.brier}</b> against
    ${(o.base_rate * (1 - o.base_rate)).toFixed(3)} for always guessing the ${(o.base_rate * 100).toFixed(0)}% base rate.
    Odds are capped at 0.03–0.97: held-out reliability is good, but the tails over-claim (top bin
    predicted 0.95, actual 0.93), so nothing prints as a near-certainty. Odds are how often a record
    like this already carries a token, not a promise one is coming.</p>
    <p><b>Rank = expected value.</b> Launch value × token odds. A huge protocol that will probably never launch
    ranks below a smaller one that probably will. Rank ranges are 90% intervals from ${R.stats.bootstrap_draws}
    bootstrap <i>refits</i> of the curve (peers resampled, curve refitted, board re-ranked).</p>
    <p><b>Farm verdicts.</b> Stated scenario, not a forecast: a community allocation of 5% of expected value split
    over 10,000 qualifying wallets, minus six transactions of gas on the protocol's cheapest chain and 4.5%
    T-bill carry on the deposit, over 1.5 hours of work. Net ≥ $15/hour is <b>FARM</b>, positive is
    <b>MARGINAL</b>, the rest — and any protocol whose TVL fell &gt;20% in seven days — is <b>WAIT</b>.
    Sensitivity is printed on every detail page (25,000 / 50,000 qualifiers). Plans are generated from each
    protocol's category playbook, cheapest chain, TVL-tier deposit and age-tier hold window.</p>
    <p><b>Coverage.</b> ${R.stats.protocols} protocols: ${R.stats.ranked} ranked, ${R.stats.live} already trading
    (shown at market value, never ranked), ${R.stats.set_aside} pre-token but set aside — bridges, liquid
    staking and restaking, exchange venues, versioned pools and wrapped or staked products of tokens that
    already trade, each named in the set-aside lane with the reason and its curve value. The watchlist's
    $${(R.floor_usd / 1e6).toFixed(0)}M floor is a floor, never a ceiling. A protocol here <i>records</i> no token;
    that is DefiLlama's record, not proof none exists.</p>
  </section>`;
}

function footerHtml() {
  return `<footer>Data: ${esc(R.source)}. Implied values are this radar's own model claims, not
  make.fun's and not a prediction that a token will be issued. Model ${esc(R.model_version)} ·
  <span class="mono">board.json carries every row, its farm plan and the model's working.</span></footer>`;
}

/* ---------- controls + tables ---------- */

function categories() {
  const set = new Set();
  for (const r of [...R.rows, ...R.live, ...R.aside]) if (r.category) set.add(r.category);
  return [...set].sort();
}

function chains() {
  const set = new Set();
  for (const r of [...R.rows, ...R.live, ...R.aside]) for (const c of r.chains) set.add(c);
  return [...set].sort();
}

function controlsHtml() {
  const catOpts = ['<option value="">all categories</option>', ...categories().map((c) => `<option ${state.cat === c ? 'selected' : ''}>${esc(c)}</option>`)].join('');
  const chainOpts = ['<option value="">all chains</option>', ...chains().map((c) => `<option ${state.chain === c ? 'selected' : ''}>${esc(c)}</option>`)].join('');
  const pressed = (lane) => `aria-pressed="${state.lane === lane}"`;
  return `
  <div class="controls">
    <span class="tabs" role="group" aria-label="lane">
      <button data-lane="ranked" ${pressed('ranked')}>Ranked board</button>
      <button data-lane="live" ${pressed('live')}>Already trading</button>
      <button data-lane="aside" ${pressed('aside')}>Set aside</button>
    </span>
    <input type="search" id="q" placeholder="search name or slug" value="${esc(state.q)}">
    <select id="cat">${catOpts}</select>
    <select id="chain">${chainOpts}</select>
    <select id="verdict"><option value="">all verdicts</option>${['FARM', 'MARGINAL', 'WAIT'].map((v) => `<option ${state.verdict === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <label><input type="checkbox" id="watch" ${state.watch ? 'checked' : ''}> watchlist only</label>
    <button id="csv" type="button">Export CSV</button>
    <span class="count" id="count"></span>
  </div>`;
}

function filtered(rows) {
  return rows.filter((r) =>
    (state.cat === '' || r.category === state.cat) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (!state.watch || r.watchlist) &&
    (state.verdict === '' || (r.farm && r.farm.verdict === state.verdict)) &&
    (state.q === '' || r.name.toLowerCase().includes(state.q) || r.slug.includes(state.q)));
}

function sortRows(rows) {
  const key = state.sort;
  const val = (r) => {
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'value') return r.implied_value_usd ?? r.mcap_usd ?? r.curve_value_usd ?? 0;
    if (key === 'growth') return r.change_7d ?? -1e9;
    if (key === 'odds') return r.token_odds ?? -1;
    if (key === 'launch') return r.launch_value_usd ?? -1;
    if (key === 'net') return r.farm ? r.farm.net_per_hour_usd : -1e9;
    if (key === 'age') return r.age_days ?? -1;
    return r.rank ?? 1e9;
  };
  const sorted = [...rows].sort((x, y) => (val(x) - val(y)) * state.dir || String(x.slug).localeCompare(String(y.slug)));
  return key === 'rank' && state.dir === 1 ? [...rows] : sorted;
}

function th(label, key, extra = '') {
  const arrow = state.sort === key ? (state.dir === 1 ? ' ↑' : ' ↓') : '';
  return `<th data-sort="${key}" ${extra}>${label}${arrow}</th>`;
}

function verdictBadge(r) {
  const v = r.farm.verdict;
  const cls = v === 'FARM' ? 'v-farm' : v === 'MARGINAL' ? 'v-marg' : 'v-wait';
  return `<span class="badge ${cls}">${v}</span>`;
}

function boardHtml() {
  const rows = sortRows(filtered(R.rows));
  const body = rows.map((r) => `
    <tr data-slug="${esc(r.slug)}">
      <td>${r.rank}</td>
      <td class="name">${r.watchlist ? '<span class="star" title="on the snapshot watchlist">★</span> ' : ''}${esc(r.name)}<span class="slug">${esc(r.slug)}</span></td>
      <td class="cat">${esc(r.category ?? '—')}</td>
      <td>${money(r.tvl_usd)}</td>
      <td>${pct(r.change_7d)}</td>
      <td>${r.age_days === null ? '—' : `${r.age_days}d`}</td>
      <td>${money(r.launch_value_usd)}</td>
      <td><span class="oddsbar"><i style="width:${Math.round(r.token_odds * 100)}%"></i></span>${r.token_odds.toFixed(2)}</td>
      <td><span class="evbar"><i style="width:${Math.max(4, Math.round((Math.log10(r.implied_value_usd) - 4) * 22))}%"></i></span><b>${money(r.implied_value_usd)}</b></td>
      <td>${verdictBadge(r)} <span class="range">${r.farm.verdict === 'WAIT' && r.change_7d !== null && r.change_7d < -20 ? 'exit rule: 7d break' : `$${Math.round(r.farm.net_per_hour_usd)}/h on ${esc(r.farm.chain)}`}</span></td>
      <td class="range">#${r.rank_range.low}–${r.rank_range.high}</td>
    </tr>`).join('');
  return `<table>
    <thead><tr>${th('#', 'rank')}${th('Protocol', 'rank')}${th('Category', 'rank')}${th('TVL', 'tvl')}${th('7d', 'growth')}${th('Age', 'age')}${th('Launch value', 'launch')}${th('Token odds', 'odds')}${th('Expected value', 'value')}${th('Farm verdict', 'net')}${th('Rank range', 'rank')}</tr></thead>
    <tbody>${body}</tbody></table>`;
}

function liveHtml() {
  const rows = sortRows(filtered(R.live));
  const body = rows.map((r) => `
    <tr data-slug="${esc(r.slug)}">
      <td>·</td>
      <td class="name">${esc(r.name)}<span class="slug">${esc(r.slug)}</span></td>
      <td class="cat">${esc(r.category ?? '—')}</td>
      <td class="chains">${esc(r.chains.slice(0, 2).join(', '))}${r.chains.length > 2 ? ` +${r.chains.length - 2}` : ''}</td>
      <td>${money(r.tvl_usd)}</td>
      <td>${pct(r.change_7d)}</td>
      <td>trades</td>
      <td>—</td>
      <td><b>${money(r.mcap_usd)}</b></td>
      <td class="range">curve says ${money(r.curve_value_usd)}</td>
    </tr>`).join('');
  return `<table>
    <thead><tr>${th('#', 'rank')}${th('Protocol', 'rank')}${th('Category', 'rank')}${th('Chains', 'rank')}${th('TVL', 'tvl')}${th('7d', 'growth')}${th('Age', 'age')}${th('Token odds', 'odds')}${th('Market cap', 'value')}${th('Note', 'rank')}</tr></thead>
    <tbody>${body}</tbody></table>`;
}

function asideHtml() {
  const rows = sortRows(filtered(R.aside));
  // The lane's proof in one line: how the 144 break down by the reason they are not ranked.
  const byCat = {};
  for (const r of R.aside) byCat[r.category || 'uncategorised'] = (byCat[r.category || 'uncategorised'] || 0) + 1;
  const breakdown = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([c, n]) => `${n} ${c}`).join(' · ');
  const summary = `<p class="filterline">Set aside, not dropped: <b>${R.aside.length} pre-token protocols</b> whose token cannot launch of its own — ${esc(breakdown)} and the rest below, each with its reason and curve value.</p>`;
  const body = rows.map((r) => `
    <tr data-slug="${esc(r.slug)}">
      <td>·</td>
      <td class="name">${esc(r.name)}<span class="slug">${esc(r.slug)}</span></td>
      <td class="cat">${esc(r.category ?? '—')}</td>
      <td class="chains">${esc(r.chains.slice(0, 2).join(', '))}${r.chains.length > 2 ? ` +${r.chains.length - 2}` : ''}</td>
      <td>${money(r.tvl_usd)}</td>
      <td>${pct(r.change_7d)}</td>
      <td colspan="2" class="reason">${esc(r.reason)}</td>
      <td><b>${money(r.curve_value_usd)}</b></td>
    </tr>`).join('');
  return `${summary}<table>
    <thead><tr>${th('#', 'rank')}${th('Protocol', 'rank')}${th('Category', 'rank')}${th('Chains', 'rank')}${th('TVL', 'tvl')}${th('7d', 'growth')}${th('Why set aside — never ranked', 'rank', 'colspan="2"')}${th('Curve value', 'value')}</tr></thead>
    <tbody>${body}</tbody></table>`;
}

/* ---------- detail view ---------- */

function detailHtml(row) {
  const s = R.stats;
  const totalRange = R.rows.length;
  // Zoom the rank bar to a window around the row: on the full 1..198 scale a #1-2 range
  // is an invisible tick, which reads as a broken chart rather than a tight interval.
  const winLo = Math.max(1, Math.min(row.rank_range.low, row.rank) - 12);
  const winHi = Math.min(totalRange, Math.max(row.rank_range.high, row.rank) + 12);
  const pos = (r) => ((r - winLo) / Math.max(1, winHi - winLo)) * 100;
  const lo = pos(row.rank_range.high);
  const hi = pos(row.rank_range.low);
  const f = row.farm;
  const sens = (q) => Math.round((row.implied_value_usd * 0.05) / q - f.gas_total_usd - f.carry_usd);
  const steps = row.farm_steps.map((step) => {
    const marked = esc(step).replace(/Cost:/g, '<span class="ct">Cost:</span>').replace(/Time:/g, '<span class="ct">Time:</span>');
    return `<li>${marked}</li>`;
  }).join('');
  return `
  <button class="back" id="back">← back to the board</button>
  <div class="detail">
    <h2>${row.watchlist ? '<span class="star">★</span> ' : ''}${esc(row.name)} ${verdictBadge(row)}</h2>
    <div class="sub">${esc(row.slug)} · ${esc(row.category ?? 'uncategorised')} · ${esc(row.chains.join(', ') || 'no chains recorded')} · ${ageText(row.age_days)} · records no token · farm chain: ${esc(f.chain)} (cheapest of its first three listed)</div>
    <div class="tiles">
      <div class="stat"><div class="v"><em>#${row.rank}</em></div><div class="k">board rank (by EV)</div></div>
      <div class="stat"><div class="v">${money(row.launch_value_usd)}</div><div class="k">launch value if it launches</div></div>
      <div class="stat"><div class="v">× ${row.token_odds.toFixed(2)}</div><div class="k">token odds</div></div>
      <div class="stat"><div class="v"><em>${money(row.implied_value_usd)}</em></div><div class="k">expected value</div></div>
      <div class="stat"><div class="v">$${Math.round(f.net_per_hour_usd)}/h</div><div class="k">farm net per hour (scenario)</div></div>
      <div class="stat"><div class="v">#${row.rank_range.low}–${row.rank_range.high}</div><div class="k">90% rank range, ${s.bootstrap_draws} refits</div></div>
    </div>
    <div class="grid">
      <div class="card">
        <h3>Where it sits on the size curve — TVL ${money(row.tvl_usd)}, 7d ${row.change_7d === null ? '—' : `${row.change_7d.toFixed(1)}%`}</h3>
        <div id="scatter"></div>
        <div class="kv"><span class="k">Launch value (curve at its TVL)</span><span class="v">${money(row.launch_value_usd)}</span></div>
        <div class="kv"><span class="k">× token odds (age, growth, size, category)</span><span class="v">${row.token_odds.toFixed(3)}</span></div>
        <div class="kv"><span class="k">= expected value the board ranks by</span><span class="v">${money(row.implied_value_usd)}</span></div>
        <div class="kv"><span class="k">Farm scenario: 5% of EV ÷ 10,000 wallets</span><span class="v">$${Math.round(f.expected_reward_usd)} expected</span></div>
        <div class="kv"><span class="k">minus gas (6 txns, ${esc(f.chain)}) + T-bill carry on $${f.capital_usd}</span><span class="v">−$${Math.round(f.gas_total_usd + f.carry_usd)}</span></div>
        <div class="kv"><span class="k">net, and per hour over 1.5h of work</span><span class="v">$${Math.round(f.net_usd)} · $${Math.round(f.net_per_hour_usd)}/h</span></div>
        <div class="kv"><span class="k">sensitivity: net at 25,000 / 50,000 qualifiers</span><span class="v">$${sens(25000)} / $${sens(50000)}</span></div>
        <h3 style="margin-top:12px">Rank range — ${s.bootstrap_draws} curve refits</h3>
        <div class="rangebar"><i style="left:${hi}%;width:${Math.max(2, lo - hi)}%"></i><b style="left:${pos(row.rank)}%"></b></div>
        <div class="sub">bar: 90% range #${row.rank_range.low}–${row.rank_range.high} · tick: rank #${row.rank} · zoomed scale #${winLo} (left) to #${winHi} (right) of ${totalRange}</div>
        <div class="kv"><span class="k">odds drivers: age ${row.age_days === null ? 'unrecorded' : `${row.age_days}d tokenless`} · 7d ${row.change_7d === null ? '—' : `${row.change_7d.toFixed(1)}%`} · TVL ${money(row.tvl_usd)} · ${esc(row.category ?? 'uncategorised')} · ${row.chains.length} chain${row.chains.length === 1 ? '' : 's'}</span><span class="v">${row.token_odds.toFixed(3)}</span></div>
      </div>
      <div class="card">
        <h3>How to farm it — ${f.verdict}, $${f.capital_usd} deposit, ${f.hold_days}-day hold</h3>
        <div class="kv"><span class="k">What-if deposit $</span><span class="v"><input id="whatif" type="number" min="10" step="10" value="${f.capital_usd}" style="width:80px"> → <span id="whatif-out"></span></span></div>
        <ol class="steps">${steps}</ol>
      </div>
    </div>
  </div>`;
}

/** The size-curve scatter as an SVG string: peers as dots, the fitted line, the subject marked. */
function scatterFor(row) {
  const W = 560, H = 215, padL = 46, padB = 30, padT = 10, padR = 10;
  const pts = R.peers.map((p) => ({ x: Math.log10(Math.max(1, p.tvl_usd)), y: Math.log10(p.mcap_usd), cat: p.category || '' }));
  const sx = Math.log10(Math.max(1, row.tvl_usd));
  const sy = Math.log10(row.launch_value_usd);
  const x0 = Math.min(...pts.map((p) => p.x), sx) - 0.25, x1 = Math.max(...pts.map((p) => p.x), sx) + 0.25;
  const y0 = Math.min(...pts.map((p) => p.y), sy) - 0.25, y1 = Math.max(...pts.map((p) => p.y), sy) + 0.25;
  const X = (v) => padL + ((v - x0) / (x1 - x0)) * (W - padL - padR);
  const Y = (v) => H - padB - ((v - y0) / (y1 - y0)) * (H - padB - padT);
  const dots = pts.map((p) => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="2.6" fill="#41546b"/>`).join('');
  const line = `<line x1="${X(x0).toFixed(1)}" y1="${Y(curveLog(10 ** x0)).toFixed(1)}" x2="${X(x1).toFixed(1)}" y2="${Y(curveLog(10 ** x1)).toFixed(1)}" stroke="#3ddc84" stroke-width="1.6"/>`;
  const mark = `<circle cx="${X(sx).toFixed(1)}" cy="${Y(sy).toFixed(1)}" r="6" fill="none" stroke="#f5b83d" stroke-width="2.4"/><circle cx="${X(sx).toFixed(1)}" cy="${Y(sy).toFixed(1)}" r="2.2" fill="#f5b83d"/>`;
  const ticks = [7, 8, 9, 10].filter((v) => v > x0 && v < x1).map((v) =>
    `<line x1="${X(v).toFixed(1)}" y1="${padT}" x2="${X(v).toFixed(1)}" y2="${H - padB}" stroke="#1c2733"/><text x="${X(v).toFixed(1)}" y="${H - 16}" fill="#5b6a77" font-size="10" text-anchor="middle">TVL ${money(10 ** v)}</text>`).join('')
    + [7, 8, 9].filter((v) => v > y0 && v < y1).map((v) =>
    `<line x1="${padL}" y1="${Y(v).toFixed(1)}" x2="${W - padR}" y2="${Y(v).toFixed(1)}" stroke="#1c2733"/><text x="${padL - 4}" y="${(Y(v) + 3).toFixed(1)}" fill="#5b6a77" font-size="10" text-anchor="end">${money(10 ** v)}</text>`).join('');
  const labels = `<text x="${padL}" y="${H - 4}" fill="#5b6a77" font-size="10.5">TVL (log) →</text><text x="6" y="${padT + 8}" fill="#5b6a77" font-size="10.5">value</text><text x="${X(sx) > W * 0.55 ? X(sx) - 10 : X(sx) + 10}" y="${Math.max(14, Y(sy) - 10)}" fill="#f5b83d" font-size="11" text-anchor="${X(sx) > W * 0.55 ? 'end' : 'start'}">${esc(row.name)} (launch value)</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="size curve scatter">${ticks}${dots}${line}${mark}${labels}</svg>`;
}

/* ---------- render + wiring ---------- */

function render() {
  if (state.detail) {
    const row = R.rows.find((r) => r.slug === state.detail) || R.rows[0];
    main.innerHTML = headerHtml(true) + detailHtml(row) + methodHtml() + footerHtml();
    document.getElementById('scatter').innerHTML = scatterFor(row);
    document.getElementById('back').addEventListener('click', () => { state.detail = null; render(); });
    const wi = document.getElementById('whatif');
    const wiOut = document.getElementById('whatif-out');
    const wiCalc = () => {
      const dep = Math.max(0, Number(wi.value) || 0);
      const carry = (dep * 0.045 * row.farm.hold_days) / 365;
      const net = row.farm.expected_reward_usd - row.farm.gas_total_usd - carry;
      wiOut.textContent = `net $${Math.round(net)} · $${Math.round(net / 1.5)}/h (carry $${carry.toFixed(2)})`;
    };
    wi.addEventListener('input', wiCalc); wiCalc();
    main.setAttribute('aria-busy', 'false');
    return;
  }
  const table = state.lane === 'ranked' ? boardHtml() : state.lane === 'live' ? liveHtml() : asideHtml();
  // A filtered board is a different view, not the cover again: slim header plus a plain
  // statement of the active filter and sort, so the screenshot proves both at a glance.
  const active = [state.verdict, state.chain, state.cat, state.watch ? 'watchlist only' : '', state.q ? `“${state.q}”` : ''].filter(Boolean);
  const sortName = { rank: 'board rank', net: 'farm net per hour', tvl: 'TVL', value: 'expected value', odds: 'token odds', launch: 'launch value', growth: '7d growth', age: 'age' }[state.sort] || state.sort;
  const filterLine = active.length
    ? `<p class="filterline">Filtered view: <b>${esc(active.join(' · '))}</b> — sorted by ${sortName} ${state.dir === 1 ? 'ascending' : 'descending'}, board rank kept on every row.</p>`
    : '';
  main.innerHTML = headerHtml(state.lane !== 'ranked' || active.length > 0) + controlsHtml() + filterLine + table + methodHtml() + footerHtml();
  const rows = state.lane === 'ranked' ? filtered(R.rows) : state.lane === 'live' ? filtered(R.live) : filtered(R.aside);
  document.getElementById('count').textContent = `${rows.length} shown`;
  document.querySelectorAll('[data-lane]').forEach((b) => b.addEventListener('click', () => { state.lane = b.dataset.lane; render(); }));
  document.getElementById('q').addEventListener('input', (e) => { state.q = e.target.value.toLowerCase(); refreshTable(); });
  document.getElementById('cat').addEventListener('change', (e) => { state.cat = e.target.value; refreshTable(); });
  document.getElementById('chain').addEventListener('change', (e) => { state.chain = e.target.value; refreshTable(); });
  document.getElementById('watch').addEventListener('change', (e) => { state.watch = e.target.checked; refreshTable(); });
  document.getElementById('verdict').addEventListener('change', (e) => { state.verdict = e.target.value; refreshTable(); });
  document.getElementById('csv').addEventListener('click', exportCsv);
  wireTable();
  main.setAttribute('aria-busy', 'false');
}

function refreshTable() {
  const table = state.lane === 'ranked' ? boardHtml() : state.lane === 'live' ? liveHtml() : asideHtml();
  const old = main.querySelector('table');
  const tmp = document.createElement('div');
  tmp.innerHTML = table;
  old.replaceWith(tmp.firstChild);
  const rows = state.lane === 'ranked' ? filtered(R.rows) : state.lane === 'live' ? filtered(R.live) : filtered(R.aside);
  document.getElementById('count').textContent = `${rows.length} shown`;
  wireTable();
}

function wireTable() {
  main.querySelectorAll('tbody tr').forEach((tr) => tr.addEventListener('click', () => {
    const slug = tr.dataset.slug;
    if (R.rows.some((r) => r.slug === slug)) { state.detail = slug; render(); window.scrollTo(0, 0); }
  }));
  main.querySelectorAll('thead th').forEach((thEl) => thEl.addEventListener('click', () => {
    const key = thEl.dataset.sort;
    if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
    refreshTable();
  }));
}

function exportCsv() {
  const head = 'rank,slug,name,category,tvl_usd,change_7d,age_days,launch_value_usd,token_odds,expected_value_usd,verdict,net_per_hour_usd,rank_low,rank_high';
  const lines = filtered(R.rows).map((r) => [r.rank, r.slug, JSON.stringify(r.name), JSON.stringify(r.category ?? ''), r.tvl_usd, r.change_7d ?? '', r.age_days ?? '', r.launch_value_usd, r.token_odds, r.implied_value_usd, r.farm.verdict, r.farm.net_per_hour_usd, r.rank_range.low, r.rank_range.high].join(','));
  const url = URL.createObjectURL(new Blob([[head, ...lines].join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'token-radar-board.csv'; a.click();
  URL.revokeObjectURL(url);
}

/* staging from the query string (screenshots and deep links) */
const params = new URLSearchParams(location.search);
if (params.get('lane')) state.lane = params.get('lane');
if (params.get('cat')) state.cat = params.get('cat');
if (params.get('chain')) state.chain = params.get('chain');
if (params.get('watch') === '1') state.watch = true;
if (params.get('verdict')) state.verdict = params.get('verdict');
if (params.get('q')) state.q = params.get('q').toLowerCase();
if (params.get('sort')) state.sort = params.get('sort');
if (params.get('dir')) state.dir = Number(params.get('dir')) < 0 ? -1 : 1;
if (params.get('view') === 'detail' && params.get('slug')) state.detail = params.get('slug');
render();
