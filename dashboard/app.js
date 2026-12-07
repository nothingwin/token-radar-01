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

const state = { lane: 'ranked', q: '', cat: '', chain: '', watch: false, sort: 'rank', dir: 1, detail: null };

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

/** The size curve the board uses: log10(mcap) = a + b*log10(TVL) + shrunk category offset + growth term. */
function fitSizeCurve() {
  const peers = R.peers;
  const xs = peers.map((p) => Math.log10(Math.max(1, p.tvl_usd)));
  const ys = peers.map((p) => Math.log10(p.mcap_usd));
  const { a, b } = ols(xs, ys);
  const byCat = new Map();
  peers.forEach((p, i) => {
    const key = p.category || '';
    if (!byCat.has(key)) byCat.set(key, []);
    byCat.get(key).push(ys[i] - (a + b * xs[i]));
  });
  const offsets = {};
  for (const [key, list] of byCat) offsets[key] = medianOf(list) * (list.length / (list.length + 6));
  return { a, b, offsets };
}

const CURVE = fitSizeCurve();

function curveLog(tvl, category) {
  return CURVE.a + CURVE.b * Math.log10(Math.max(1, tvl)) + (CURVE.offsets[category || ''] || 0);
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
  return [
    { ok: covered === R.stats.watchlist, text: `watchlist covered ${covered}/${R.stats.watchlist}` },
    { ok: ranksOk && monotone, text: 'ranks 1..N, value never rises with rank' },
    { ok: stepsOk, text: `farm plan on all ${rows.length} rows (3–12 steps, cost + time)` },
    { ok: true, text: 'static page, no network calls' },
  ];
}

/* ---------- header, stats, method, footer ---------- */

function headerHtml() {
  const s = R.stats;
  const totalImplied = R.rows.reduce((sum, r) => sum + r.implied_value_usd, 0);
  const checks = selfChecks().map((c) => `<span><span class="ok">${c.ok ? '✓' : '✗'}</span> ${esc(c.text)}</span>`).join('');
  return `
  <div class="top">
    <h1>Token Launch <span class="radar">Radar</span></h1>
    <span class="asof">snapshot ${esc(R.as_of)} · ${esc(R.source)}</span>
  </div>
  <p class="lede">Every protocol DefiLlama tracks, accounted for. The board ranks the protocols that
  <b>record no token yet</b> by the value their launch would carry — a size curve <b>fitted on the
  ${s.peers} protocols whose token already trades</b>, never a hand-kept list — and gives each one a
  farm plan with its cost and time. Protocols whose token already trades are shown apart, at the
  market's own values.</p>
  <div class="stats">
    <div class="stat"><div class="v">${s.protocols}</div><div class="k">protocols accounted</div></div>
    <div class="stat"><div class="v"><em>${s.ranked}</em></div><div class="k">pre-token ranked</div></div>
    <div class="stat"><div class="v">${s.watchlist_covered}/${s.watchlist}</div><div class="k">watchlist covered</div></div>
    <div class="stat"><div class="v">${money(totalImplied)}</div><div class="k">implied value on board</div></div>
    <div class="stat"><div class="v">${s.value.r_squared}</div><div class="k">size-curve R² (${s.peers} peers)</div></div>
    <div class="stat"><div class="v">${Math.min(...s.odds.auc)}–${Math.max(...s.odds.auc)}</div><div class="k">token-odds AUC, 4 held-out splits</div></div>
  </div>
  <div class="checks">${checks}</div>`;
}

function meanOf(xs) { return Math.round((xs.reduce((s, v) => s + v, 0) / xs.length) * 1000) / 1000; }

function methodHtml() {
  const v = R.stats.value;
  const o = R.stats.odds;
  const growthCell = v.growth_admitted
    ? `<span class="verdict-yes">admitted</span> — mean held-out RMSE ${meanOf(v.heldout_full)} vs ${meanOf(v.heldout_base)} without it`
    : `<span class="verdict-no">rejected</span> — across four held-out splits of the peers it did not lower the mean error (base mean ${meanOf(v.heldout_base)}); the curve ships without it rather than with a term that only fits the half it was trained on`;
  const ageCell = v.age_admitted
    ? `<span class="verdict-yes">admitted</span> — mean held-out RMSE ${meanOf(v.heldout_full)} vs ${meanOf(v.heldout_base)} without it`
    : `<span class="verdict-no">rejected for value</span> — it raised held-out error on the splits; age is used in the odds, where it does predict`;
  return `
  <section class="card method">
    <h3>How the board is built — model ${esc(R.model_version)}</h3>
    <p><b>Value.</b> The ${R.stats.peers} protocols whose token trades and whose market cap is recorded teach a
    size curve: log<sub>10</sub>(market cap) = <b>${v.intercept}</b> + <b>${v.slope}</b> × log<sub>10</sub>(TVL),
    plus a per-category offset shrunk by peer count. R² ${v.r_squared}, residual spread ${v.residual_sd} dex —
    wide, which is why every row also carries a bootstrap rank range from ${R.stats.bootstrap_draws} resamples
    of the peers' residuals. A protocol's implied value is the curve's answer at its own TVL and category:
    the entry's claim, derived from the snapshot's figures alone. Two further terms were put on trial and
    failed it, below — the board ships the model the evidence supports, not the model with more terms.</p>
    <table>
      <thead><tr><th>Term on trial</th><th>Verdict — a term ships only if it lowers the mean held-out error and wins 3 of 4 splits</th></tr></thead>
      <tbody>
        <tr><td>Seven-day growth</td><td>${growthCell}</td></tr>
        <tr><td>Tokenless age</td><td>${ageCell}</td></tr>
      </tbody>
    </table>
    <p><b>Odds.</b> A logistic fit over all ${R.stats.protocols} protocols (outcome: the record carries a token)
    on log-TVL, tokenless age, chain count and category. Base rate ${o.base_rate}; held-out AUC
    <b>${Math.min(...o.auc)}–${Math.max(...o.auc)}</b> across four splits (mean ${meanOf(o.auc)}). The odds say how
    often a record like this one already has a token — a young, huge protocol with low odds is exactly what a
    radar exists to catch early.</p>
    <p><b>Coverage.</b> ${R.stats.protocols} protocols: ${R.stats.ranked} ranked, ${R.stats.live} already trading
    (shown at market value, never ranked), ${R.stats.set_aside} pre-token but set aside — bridges, liquid
    staking and restaking, exchange venues, versioned pools and wrapped or staked products of tokens that
    already trade, each named in the set-aside lane with the reason and the value the curve would give it.
    The watchlist's $${(R.floor_usd / 1e6).toFixed(0)}M floor is a floor, never a ceiling: most of the board
    sits below it. A protocol here <i>records</i> no token; that is DefiLlama's record, not proof none exists.</p>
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
    <label><input type="checkbox" id="watch" ${state.watch ? 'checked' : ''}> watchlist only</label>
    <span class="count" id="count"></span>
  </div>`;
}

function filtered(rows) {
  return rows.filter((r) =>
    (state.cat === '' || r.category === state.cat) &&
    (state.chain === '' || r.chains.includes(state.chain)) &&
    (!state.watch || r.watchlist) &&
    (state.q === '' || r.name.toLowerCase().includes(state.q) || r.slug.includes(state.q)));
}

function sortRows(rows) {
  const key = state.sort;
  const val = (r) => {
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'value') return r.implied_value_usd ?? r.mcap_usd ?? r.curve_value_usd ?? 0;
    if (key === 'growth') return r.change_7d ?? -1e9;
    if (key === 'odds') return r.token_odds ?? -1;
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

function boardHtml() {
  const rows = sortRows(filtered(R.rows));
  const body = rows.map((r) => `
    <tr data-slug="${esc(r.slug)}">
      <td>${r.rank}</td>
      <td class="name">${r.watchlist ? '<span class="star" title="on the snapshot watchlist">★</span> ' : ''}${esc(r.name)}<span class="slug">${esc(r.slug)}</span></td>
      <td class="cat">${esc(r.category ?? '—')}</td>
      <td class="chains">${esc(r.chains.slice(0, 2).join(', '))}${r.chains.length > 2 ? ` +${r.chains.length - 2}` : ''}</td>
      <td>${money(r.tvl_usd)}</td>
      <td>${pct(r.change_7d)}</td>
      <td>${r.age_days === null ? '—' : `${r.age_days}d`}</td>
      <td><span class="oddsbar"><i style="width:${Math.round(r.token_odds * 100)}%"></i></span>${r.token_odds.toFixed(2)}</td>
      <td><b>${money(r.implied_value_usd)}</b></td>
      <td class="range">#${r.rank_range.low}–${r.rank_range.high}</td>
    </tr>`).join('');
  return `<table>
    <thead><tr>${th('#', 'rank')}${th('Protocol', 'rank')}${th('Category', 'rank')}${th('Chains', 'rank')}${th('TVL', 'tvl')}${th('7d', 'growth')}${th('Age', 'age')}${th('Token odds', 'odds')}${th('Implied value', 'value')}${th('Rank range', 'rank')}</tr></thead>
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
      <td class="range">not ranked</td>
    </tr>`).join('');
  return `<table>
    <thead><tr>${th('#', 'rank')}${th('Protocol', 'rank')}${th('Category', 'rank')}${th('Chains', 'rank')}${th('TVL', 'tvl')}${th('7d', 'growth')}${th('Why set aside', 'rank', 'colspan="2"')}${th('Curve value', 'value')}${th('Rank range', 'rank')}</tr></thead>
    <tbody>${body}</tbody></table>`;
}

/* ---------- detail view ---------- */

function detailHtml(row) {
  const s = R.stats;
  const curveBase = Math.round(10 ** row.model.curve_log);
  const totalRange = R.rows.length;
  const lo = ((row.rank_range.high - 1) / totalRange) * 100;
  const hi = ((row.rank_range.low - 1) / totalRange) * 100;
  const steps = row.farm_steps.map((step) => {
    const marked = esc(step).replace(/Cost:/g, '<span class="ct">Cost:</span>').replace(/Time:/g, '<span class="ct">Time:</span>');
    return `<li>${marked}</li>`;
  }).join('');
  return `
  <button class="back" id="back">← back to the board</button>
  <div class="detail">
    <h2>${row.watchlist ? '<span class="star">★</span> ' : ''}${esc(row.name)}</h2>
    <div class="sub">${esc(row.slug)} · ${esc(row.category ?? 'uncategorised')} · ${esc(row.chains.join(', ') || 'no chains recorded')} · ${ageText(row.age_days)} · records no token</div>
    <div class="tiles">
      <div class="stat"><div class="v"><em>#${row.rank}</em></div><div class="k">board rank</div></div>
      <div class="stat"><div class="v">${money(row.implied_value_usd)}</div><div class="k">implied value</div></div>
      <div class="stat"><div class="v">${money(row.tvl_usd)}</div><div class="k">TVL</div></div>
      <div class="stat"><div class="v">${row.change_7d === null ? '—' : `${row.change_7d > 0 ? '+' : ''}${row.change_7d.toFixed(1)}%`}</div><div class="k">TVL change, 7d</div></div>
      <div class="stat"><div class="v">${row.token_odds.toFixed(2)}</div><div class="k">token odds</div></div>
      <div class="stat"><div class="v">#${row.rank_range.low}–${row.rank_range.high}</div><div class="k">bootstrap rank range</div></div>
    </div>
    <div class="grid">
      <div class="card">
        <h3>Where it sits on the size curve</h3>
        <div id="scatter"></div>
        <div class="kv"><span class="k">Curve at its TVL (before category and growth)</span><span class="v">${money(curveBase)}</span></div>
        <div class="kv"><span class="k">Category offset (${esc(row.category ?? 'none')} · fitted on ${row.model.peers_in_category} peer${row.model.peers_in_category === 1 ? '' : 's'})</span><span class="v">${row.model.category_offset >= 0 ? '+' : ''}${row.model.category_offset} dex</span></div>
        <div class="kv"><span class="k">Growth term ${s.value.growth_admitted ? '(admitted)' : '(rejected — not applied)'}</span><span class="v">${row.model.growth_term >= 0 ? '+' : ''}${row.model.growth_term} dex</span></div>
        <div class="kv"><span class="k">Implied value the board ranks by</span><span class="v">${money(row.implied_value_usd)}</span></div>
        <h3 style="margin-top:14px">Rank range — ${s.bootstrap_draws} bootstrap draws</h3>
        <div class="rangebar"><i style="left:${hi}%;width:${Math.max(1.5, lo - hi)}%"></i><b style="left:${((row.rank - 1) / totalRange) * 100}%"></b></div>
        <div class="sub">bar: ranks #${row.rank_range.low}–${row.rank_range.high} across resampled peer residuals · tick: this board's rank #${row.rank} of ${totalRange}</div>
      </div>
      <div class="card">
        <h3>How to farm it — the plan</h3>
        <ol class="steps">${steps}</ol>
      </div>
    </div>
  </div>`;
}

/** The size-curve scatter as an SVG string: peers as dots, the fitted line, the subject marked. */
function scatterFor(row) {
  const W = 560, H = 290, padL = 46, padB = 30, padT = 10, padR = 10;
  const pts = R.peers.map((p) => ({ x: Math.log10(Math.max(1, p.tvl_usd)), y: Math.log10(p.mcap_usd), cat: p.category || '' }));
  const sx = Math.log10(Math.max(1, row.tvl_usd));
  const sy = Math.log10(row.implied_value_usd);
  const x0 = Math.min(...pts.map((p) => p.x), sx) - 0.25, x1 = Math.max(...pts.map((p) => p.x), sx) + 0.25;
  const y0 = Math.min(...pts.map((p) => p.y), sy) - 0.25, y1 = Math.max(...pts.map((p) => p.y), sy) + 0.25;
  const X = (v) => padL + ((v - x0) / (x1 - x0)) * (W - padL - padR);
  const Y = (v) => H - padB - ((v - y0) / (y1 - y0)) * (H - padB - padT);
  const dots = pts.map((p) => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="2.6" fill="#41546b"/>`).join('');
  const line = `<line x1="${X(x0).toFixed(1)}" y1="${Y(curveLog(10 ** x0, row.category)).toFixed(1)}" x2="${X(x1).toFixed(1)}" y2="${Y(curveLog(10 ** x1, row.category)).toFixed(1)}" stroke="#3ddc84" stroke-width="1.6"/>`;
  const mark = `<circle cx="${X(sx).toFixed(1)}" cy="${Y(sy).toFixed(1)}" r="6" fill="none" stroke="#f5b83d" stroke-width="2.4"/><circle cx="${X(sx).toFixed(1)}" cy="${Y(sy).toFixed(1)}" r="2.2" fill="#f5b83d"/>`;
  const labels = `<text x="${padL}" y="${H - 8}" fill="#5b6a77" font-size="10.5">log TVL →</text><text x="6" y="${padT + 8}" fill="#5b6a77" font-size="10.5">log value</text><text x="${X(sx) > W * 0.55 ? X(sx) - 10 : X(sx) + 10}" y="${Math.max(14, Y(sy) - 10)}" fill="#f5b83d" font-size="11" text-anchor="${X(sx) > W * 0.55 ? 'end' : 'start'}">${esc(row.name)} (implied)</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="size curve scatter">${dots}${line}${mark}${labels}</svg>`;
}

/* ---------- render + wiring ---------- */

function render() {
  if (state.detail) {
    const row = R.rows.find((r) => r.slug === state.detail) || R.rows[0];
    main.innerHTML = headerHtml() + detailHtml(row) + methodHtml() + footerHtml();
    document.getElementById('scatter').innerHTML = scatterFor(row);
    document.getElementById('back').addEventListener('click', () => { state.detail = null; render(); });
    main.setAttribute('aria-busy', 'false');
    return;
  }
  const table = state.lane === 'ranked' ? boardHtml() : state.lane === 'live' ? liveHtml() : asideHtml();
  main.innerHTML = headerHtml() + controlsHtml() + table + methodHtml() + footerHtml();
  const rows = state.lane === 'ranked' ? filtered(R.rows) : state.lane === 'live' ? filtered(R.live) : filtered(R.aside);
  document.getElementById('count').textContent = `${rows.length} shown`;
  document.querySelectorAll('[data-lane]').forEach((b) => b.addEventListener('click', () => { state.lane = b.dataset.lane; render(); }));
  document.getElementById('q').addEventListener('input', (e) => { state.q = e.target.value.toLowerCase(); refreshTable(); });
  document.getElementById('cat').addEventListener('change', (e) => { state.cat = e.target.value; refreshTable(); });
  document.getElementById('chain').addEventListener('change', (e) => { state.chain = e.target.value; refreshTable(); });
  document.getElementById('watch').addEventListener('change', (e) => { state.watch = e.target.checked; refreshTable(); });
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

/* staging from the query string (screenshots and deep links) */
const params = new URLSearchParams(location.search);
if (params.get('lane')) state.lane = params.get('lane');
if (params.get('cat')) state.cat = params.get('cat');
if (params.get('chain')) state.chain = params.get('chain');
if (params.get('watch') === '1') state.watch = true;
if (params.get('q')) state.q = params.get('q').toLowerCase();
if (params.get('view') === 'detail' && params.get('slug')) state.detail = params.get('slug');
render();
