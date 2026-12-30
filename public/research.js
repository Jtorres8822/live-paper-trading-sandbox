// Research view: full price history, indicators, historical odds, world events, backtests, profile and news.
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const usd = (n, d = 2) => n == null || !isFinite(n) ? '–' : (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const pct = (n, d = 1) => n == null || !isFinite(n) ? '–' : (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n * 100).toFixed(d) + '%';
const pctu = (n, d = 1) => n == null || !isFinite(n) ? '–' : (n * 100).toFixed(d) + '%';
const big = n => n == null ? '–' : n >= 1e12 ? '$' + (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? '$' + (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : usd(n, 0);
const cls = n => n > 0 ? 'up' : n < 0 ? 'down' : '';
const D2 = t => new Date(t * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
const DY = t => new Date(t * 1000).toLocaleDateString('en-US', {month: 'short', year: 'numeric'});
const ago = t => { const s = Date.now() / 1000 - t; return s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' hr ago' : Math.round(s / 86400) + ' days ago'; };
const nice = s => String(s || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
const median = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const quant = (a, q) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

// Major world and market events. Dates are the first market reaction day where it differs from the news day.
const EVENTS = [
  ['1987-10-19', 'Black Monday', 'US stocks fell about 20% in one day'],
  ['1990-08-02', 'Iraq invades Kuwait', 'Oil spike and 1990 recession fears'],
  ['1997-10-27', 'Asian financial crisis', 'Contagion from Asia, Dow halted after a 7% fall'],
  ['1998-08-17', 'Russia defaults', 'Led to the LTCM hedge fund rescue'],
  ['2000-03-10', 'Dot-com peak', 'Nasdaq tops out before falling about 78%'],
  ['2001-09-17', 'September 11 attacks', 'Markets reopened after a 4-day closure'],
  ['2002-10-09', 'Dot-com bear market bottom', 'Low after a 2.5-year decline'],
  ['2007-10-09', 'Pre-financial-crisis peak', 'S&P 500 record before the 2008 crash'],
  ['2008-09-15', 'Lehman Brothers collapses', 'Peak of the global financial crisis'],
  ['2009-03-09', 'Financial crisis bottom', 'S&P 500 low, down about 57% from peak'],
  ['2010-05-06', 'Flash Crash', 'Dow fell about 9% within minutes, then recovered'],
  ['2011-08-08', 'US credit rating downgrade', 'S&P cut US debt from AAA'],
  ['2015-08-24', 'China devaluation selloff', 'Yuan devaluation and China growth fears'],
  ['2016-06-24', 'Brexit vote', 'UK votes to leave the European Union'],
  ['2016-11-09', 'Trump wins 2016 election', 'Markets rallied after a brief overnight drop'],
  ['2018-02-05', 'Volatility shock', 'Volatility spike, Dow fell about 1,175 points'],
  ['2018-12-24', 'Late-2018 selloff bottom', 'Low after Fed rate hikes and trade war worries'],
  ['2020-02-19', 'Pre-COVID peak', 'S&P 500 record before the pandemic crash'],
  ['2020-03-23', 'COVID crash bottom', 'Low after a 34% fall in five weeks'],
  ['2020-11-09', 'First COVID vaccine results', 'Pfizer announces 90% effective vaccine'],
  ['2022-01-03', '2022 peak before rate hikes', 'Start of the 2022 bear market'],
  ['2022-02-24', 'Russia invades Ukraine', 'Energy and food price shock'],
  ['2022-03-16', 'Fed starts raising rates', 'First hike of the 2022–23 inflation fight'],
  ['2022-10-12', '2022 bear market bottom', 'Low after inflation and rate-hike selloff'],
  ['2023-03-10', 'Silicon Valley Bank fails', 'Regional bank crisis'],
  ['2024-08-05', 'Yen carry-trade unwind', 'Global one-day selloff, Japan fell 12%'],
  ['2025-04-03', 'US "Liberation Day" tariffs', 'Broad tariffs announced, sharp two-day selloff'],
].map(([d, name, note]) => ({ts: Date.parse(d + 'T00:00:00Z') / 1000, d, name, note}));

const PICKS = [['SPY', 'S&P 500'], ['VOO', 'S&P 500 (Vanguard)'], ['VTI', 'Total US market'], ['QQQ', 'Nasdaq-100'], ['DIA', 'Dow Jones'], ['IWM', 'Small companies'], ['VXUS', 'International'], ['VT', 'Whole world'], ['SCHD', 'Dividend stocks'], ['BND', 'US bonds'], ['GLD', 'Gold']];
const RANGES = [['1m', '1M', 21], ['6m', '6M', 126], ['ytd', 'YTD', 0], ['1y', '1Y', 252], ['5y', '5Y', 1260], ['10y', '10Y', 2520], ['max', 'All', Infinity]];
const RULES = {
  trend: ['Hold only while above the 200-day average', 'Own it when the price is above its 200-day average; move to cash when it drops below.'],
  cross: ['Golden cross / death cross', 'Own it while the 50-day average is above the 200-day average; cash otherwise.'],
  rsi: ['Buy oversold, sell overheated (RSI)', 'Buy when RSI falls below 30; sell when it rises above 70.'],
  dip: ['Buy 10% dips, sell near the high', 'Buy after a 10% fall from the high; sell once it is back within 1% of the high.'],
};

let sym = 'SPY', D = null, P = null, range = '5y', view = null, hover = null, drag = null, measure = null, rule = 'trend';
const opts = {ma50: true, ma200: true, events: true, trend: false, log: false};
const cache = new Map();
let built = false, loadId = 0;

// ---------- data + indicators ----------
function prep(j) {
  const {t, c, a} = j, n = t.length;
  const ma = k => { const o = new Array(n).fill(null); let s = 0; for (let i = 0; i < n; i++) { s += c[i]; if (i >= k) s -= c[i - k]; if (i >= k - 1) o[i] = s / k; } return o; };
  const ma50 = ma(50), ma200 = ma(200);
  const rsi = new Array(n).fill(null); let g = 0, l = 0;
  for (let i = 1; i < n; i++) {
    const d = a[i] - a[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0);
    if (i <= 14) { g += up / 14; l += dn / 14; if (i === 14) rsi[i] = l ? 100 - 100 / (1 + g / l) : 100; }
    else { g = (g * 13 + up) / 14; l = (l * 13 + dn) / 14; rsi[i] = l ? 100 - 100 / (1 + g / l) : 100; }
  }
  const dd = new Array(n), peakI = new Array(n); let pk = 0;
  for (let i = 0; i < n; i++) { if (a[i] >= a[pk]) pk = i; dd[i] = a[i] / a[pk] - 1; peakI[i] = pk; }
  const vol = new Array(n).fill(null), lr = [0];
  for (let i = 1; i < n; i++) lr.push(Math.log(a[i] / a[i - 1]));
  for (let i = 21; i < n; i++) { let m = 0; for (let k = i - 20; k <= i; k++) m += lr[k]; m /= 21; let v = 0; for (let k = i - 20; k <= i; k++) v += (lr[k] - m) ** 2; vol[i] = Math.sqrt(v / 20 * 252); }
  const ev = EVENTS.map(e => ({...e, i: idxAt(t, e.ts)})).filter(e => e.i > 0 && e.i < n && t[e.i] - e.ts < 7 * 86400);
  return {...j, n, ma50, ma200, rsi, dd, peakI, vol, ev};
}
function idxAt(t, ts) { let lo = 0, hi = t.length - 1; if (ts > t[hi]) return -1; while (lo < hi) { const m = (lo + hi) >> 1; t[m] < ts ? lo = m + 1 : hi = m; } return lo; }
function rangeIdx(r) {
  const n = D.n;
  if (r === 'ytd') { const y = new Date().getFullYear(); let i = n - 1; while (i > 0 && new Date(D.t[i - 1] * 1000).getFullYear() === y) i--; return [Math.max(0, i - 1), n - 1]; }
  const k = (RANGES.find(x => x[0] === r) || RANGES[4])[2];
  return [Math.max(0, n - 1 - k), n - 1];
}

// ---------- shell ----------
function build() {
  built = true;
  $('researchView').innerHTML = `
  <div class="r-head">
    <h1 id="rTitle">Research<small>Pick an index fund or any stock to see its whole history, how it reacted to world events, and what usually happened next.</small></h1>
    <div class="r-find search">
      <label for="rq">Look up any fund or stock</label>
      <input id="rq" placeholder="Ticker or name, e.g. VOO or Vanguard" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="rsugg">
      <ul class="sugg" id="rsugg" role="listbox" hidden></ul>
    </div>
  </div>
  <div class="chips" id="rPicks" aria-label="Popular index funds">${PICKS.map(([s, n]) => `<button type="button" data-s="${s}" title="${esc(n)}">${s} <span style="color:var(--mute);font-weight:400">${esc(n)}</span></button>`).join('')}</div>
  <div id="rBody"><div class="loading">Loading…</div></div>`;
  $('rPicks').addEventListener('click', e => { const b = e.target.closest('button'); if (b) load(b.dataset.s); });
  wireSearch();
}

function bodyHTML() {
  return `
  <div class="figs" id="rFigs"></div>
  <div class="r-grid">
    <div style="display:grid;gap:16px">
      <div class="card">
        <div class="r-tools">
          <div class="seg" role="group" aria-label="Time range" id="rRanges">${RANGES.map(([v, l]) => `<button type="button" data-r="${v}" aria-pressed="${v === range}">${l}</button>`).join('')}</div>
          <div class="toggles" id="rToggles">
            <label><input type="checkbox" data-o="ma50" ${opts.ma50 ? 'checked' : ''}><i style="background:#3d7cc9"></i>50-day avg</label>
            <label><input type="checkbox" data-o="ma200" ${opts.ma200 ? 'checked' : ''}><i style="background:var(--acc)"></i>200-day avg</label>
            <label><input type="checkbox" data-o="events" ${opts.events ? 'checked' : ''}>World events</label>
            <label><input type="checkbox" data-o="trend" ${opts.trend ? 'checked' : ''}>Trend channel</label>
            <label><input type="checkbox" data-o="log" ${opts.log ? 'checked' : ''}>Log scale</label>
          </div>
        </div>
        <div class="chartwrap" id="rWrap">
          <svg id="rChart" height="340" role="img" aria-label="Price history chart"></svg>
          <svg id="rDD" height="110" role="img" aria-label="Drop from previous high"></svg>
          <div class="tip" id="rTip" hidden></div>
        </div>
        <p class="hint">Hover or tap to read any day. Drag across the chart to measure a rise or fall. Numbered lines are world events, listed below. The lower chart shows how far below its previous high it was each day.</p>
      </div>

      <div class="card">
        <h2>How it reacted to world events</h2>
        <p class="sub" style="margin-top:0">What this one did after each event, using its own price history (dividends included). Pick a row to zoom the chart.</p>
        <div class="scroll"><table class="evt" id="rEvents"></table></div>
      </div>

      <div class="card">
        <h2>Test a buy-and-sell rule</h2>
        <p class="sub" style="margin-top:0">Start with $1,000 over the chart's time range and see if a simple rule would have beaten just holding. Trades happen the day after a signal.</p>
        <div class="row" style="margin-top:10px"><select class="r-select" id="btRule" aria-label="Rule">${Object.entries(RULES).map(([k, [l]]) => `<option value="${k}" ${k === rule ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <p class="sub" id="btDesc" style="font-size:14px"></p>
        <div class="bt-res" id="btRes"></div>
        <svg id="btChart" height="180" style="margin-top:12px" role="img" aria-label="Rule vs buy and hold"></svg>
        <div class="legend"><span><i style="background:var(--acc)"></i>The rule</span><span><i style="background:var(--mute)"></i>Buy and hold</span></div>
      </div>

      <div class="card">
        <h2 id="yrTitle">Year by year</h2>
        <div class="years" id="rYears"></div>
        <div class="yr-axis" id="rYearsAx"></div>
        <p class="sub" id="rYearsNote" style="font-size:14px"></p>
        <h2 style="margin-top:18px">Which months tend to be up or down</h2>
        <div class="cols" id="rSeason"></div>
        <div class="colx">${'JFMAMJJASOND'.split('').map(m => `<span>${m}</span>`).join('')}</div>
        <p class="sub" id="rSeasonNote" style="font-size:14px"></p>
      </div>
    </div>

    <div style="display:grid;gap:16px">
      <div class="card"><h2>Where it stands today</h2><ul class="signals" id="rSignals"></ul></div>
      <div class="card">
        <h2>When it looked like this before</h2>
        <p class="sub" id="rOddsLead" style="margin-top:0"></p>
        <div class="odds" id="rOdds"></div>
        <p class="sub" id="rBase" style="font-size:13px"></p>
        <p class="disclaim">These are historical base rates, not predictions. Past patterns can and do break, and nearby days overlap, so they are less independent than the counts suggest.</p>
      </div>
      <button type="button" class="primary" id="rTrade" style="width:100%"></button>
      <div class="card" id="rProfile"><h2>Profile</h2><p class="sub">Loading…</p></div>
      <div class="card"><h2>Latest news</h2><ul class="news" id="rNews"><li class="sub">Loading…</li></ul></div>
    </div>
  </div>
  <p class="note">Data from Yahoo Finance. Price lines use the closing price; returns include reinvested dividends. Educational tool for a pretend-money sandbox, not investment advice.</p>`;
}

function wireBody() {
  $('rRanges').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; range = b.dataset.r; view = rangeIdx(range); measure = null; syncRanges(); drawAll(); });
  $('rToggles').addEventListener('change', e => { const k = e.target.dataset.o; if (k) { opts[k] = e.target.checked; drawPrice(); } });
  $('btRule').addEventListener('change', e => { rule = e.target.value; backtest(); });
  $('rEvents').addEventListener('click', e => { const r = e.target.closest('[data-i]'); if (!r) return; const i = +r.dataset.i; view = [Math.max(0, i - 126), Math.min(D.n - 1, i + 189)]; range = null; measure = null; syncRanges(); drawAll(); $('rWrap').scrollIntoView({behavior: 'smooth', block: 'center'}); });
  $('rTrade').addEventListener('click', () => { location.hash = 'trade'; window.sandboxSelect?.(D.symbol, D.name); scrollTo({top: 0}); });
  const w = $('rWrap');
  w.addEventListener('pointermove', e => { const i = idxFromEvent(e); if (i == null) return; hover = i; if (drag) { measure = [drag, i]; } drawOverlay(); });
  w.addEventListener('pointerleave', () => { hover = null; drawOverlay(); });
  w.addEventListener('pointerdown', e => { const i = idxFromEvent(e); if (i == null) return; drag = i; measure = null; hover = i; drawOverlay(); });
  addEventListener('pointerup', () => { if (drag == null) return; if (measure && Math.abs(measure[1] - measure[0]) < 2) measure = null; drag = null; drawOverlay(); });
  const ro = new ResizeObserver(() => { if (D && !$('researchView').hidden) drawAll(); });
  ro.observe($('rChart'));
}
function syncRanges() { for (const b of $('rRanges').children) b.setAttribute('aria-pressed', b.dataset.r === range); }

// ---------- loading ----------
async function getJSON(url) { const r = await fetch(url); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }

async function load(s) {
  sym = s; const id = ++loadId;
  for (const b of $('rPicks').children) b.setAttribute('aria-pressed', b.dataset.s === s);
  $('rBody').innerHTML = `<div class="loading">Loading the full history of ${esc(s)}…</div>`;
  try {
    let c = cache.get(s);
    if (!c) { c = prep(await getJSON('/api/research/history?symbol=' + encodeURIComponent(s))); cache.set(s, c); }
    if (id !== loadId) return;
    D = c; P = null;
    $('rBody').innerHTML = bodyHTML(); wireBody();
    $('rTitle').innerHTML = `${esc(D.symbol)} <span style="font-weight:500">${esc(D.name)}</span><small>${esc(D.exchange || '')} · history since ${esc(D2(D.t[0]))} · ${D.n.toLocaleString()} trading days</small>`;
    $('rTrade').textContent = `Trade ${D.symbol} in the sandbox`;
    if (!range) range = '5y';
    if (D.n < 30) { range = 'max'; }
    view = rangeIdx(range); syncRanges();
    figs(); signals(); odds(); events(); drawAll(); years(); season();
    getJSON('/api/research/profile?symbol=' + encodeURIComponent(s)).then(p => { if (id === loadId) { P = p; profile(); } }).catch(e => { if (id === loadId) $('rProfile').innerHTML = `<h2>Profile</h2><p class="sub">Profile data isn't available right now (${esc(e.message)}).</p>`; });
    getJSON('/api/research/news?symbol=' + encodeURIComponent(s)).then(n => { if (id === loadId) news(n); }).catch(() => { if (id === loadId) $('rNews').innerHTML = '<li class="sub">News is unavailable right now.</li>'; });
  } catch (e) {
    if (id === loadId) $('rBody').innerHTML = `<div class="loading">Couldn't load ${esc(s)}: ${esc(e.message)}</div>`;
  }
}

// ---------- key figures ----------
function figs() {
  const n = D.n, last = D.c[n - 1], prev = D.c[n - 2] ?? last, yrs = (D.t[n - 1] - D.t[0]) / (365.25 * 86400);
  const cagr = (D.a[n - 1] / D.a[0]) ** (1 / Math.max(yrs, 1 / 365)) - 1;
  const i1y = Math.max(0, n - 253), r1 = D.a[n - 1] / D.a[i1y] - 1;
  const f = (l, b, s, c) => `<div class="fig"><span>${l}</span><b class="${c || ''}">${b}</b><i class="${c || ''}">${s}</i></div>`;
  $('rFigs').innerHTML =
    f('Last price', usd(last), `${pct(last / prev - 1, 2)} on ${esc(D2(D.t[n - 1]))}`, '') +
    f('Past year (with dividends)', pct(r1), `$1,000 would now be ${usd(1000 * (1 + r1), 0)}`, cls(r1)) +
    f(`Average per year since ${new Date(D.t[0] * 1000).getFullYear()}`, pct(cagr), `$1,000 then would be ${big(1000 * D.a[n - 1] / D.a[0])} now`, cls(cagr)) +
    f('Below its all-time high', D.dd[n - 1] > -0.0005 ? 'At its high' : pct(D.dd[n - 1]), `High of ${usd(D.c[D.peakI[n - 1]])} on ${esc(D2(D.t[D.peakI[n - 1]]))}`, D.dd[n - 1] < -0.1 ? 'down' : '') +
    f('Typical yearly swing', D.vol[n - 1] ? '±' + pctu(D.vol[n - 1], 0) : '–', 'Volatility over the last month, yearly rate', '');
}

// ---------- today's signals ----------
function signals() {
  const n = D.n, i = n - 1, c = D.c[i], out = [];
  const li = (badge, kind, title, text) => out.push(`<li><span class="badge ${kind}">${esc(badge)}</span><div><b>${esc(title)}</b><span>${esc(text)}</span></div></li>`);
  if (D.ma200[i]) {
    const d = c / D.ma200[i] - 1;
    li(d >= 0 ? 'Uptrend' : 'Downtrend', d >= 0 ? 'up' : 'down', `${pct(Math.abs(d)).replace('+', '')} ${d >= 0 ? 'above' : 'below'} its 200-day average`,
      `The 200-day average (${usd(D.ma200[i])}) smooths out daily noise. Trading above it usually means the long-term trend is up; below it, down.`);
    let k = i; const side = Math.sign(D.ma50[i] - D.ma200[i]);
    while (k > 200 && Math.sign(D.ma50[k - 1] - D.ma200[k - 1]) === side) k--;
    if (k > 200) li(side > 0 ? 'Golden cross' : 'Death cross', side > 0 ? 'up' : 'down',
      `50-day average moved ${side > 0 ? 'above' : 'below'} the 200-day on ${D2(D.t[k])}`,
      side > 0 ? 'Short-term momentum turned stronger than the long-term trend. Traders watch this as a bullish sign.' : 'Short-term momentum turned weaker than the long-term trend. Traders watch this as a bearish sign.');
  }
  const r = D.rsi[i];
  if (r != null) li(r > 70 ? 'Overheated' : r < 30 ? 'Oversold' : 'Neutral', r > 70 ? 'down' : r < 30 ? 'up' : 'flat', `Momentum (RSI) is ${r.toFixed(0)} out of 100`,
    'RSI compares recent gains to losses over 14 days. Above 70 means it has risen fast and may pause; below 30 means it has sold off hard and may bounce.');
  const dd = D.dd[i];
  li(dd > -0.05 ? 'Near high' : dd > -0.1 ? 'Dip' : dd > -0.2 ? 'Correction' : 'Bear market', dd > -0.05 ? 'up' : dd > -0.2 ? 'flat' : 'down',
    dd > -0.0005 ? 'At an all-time high' : `${pct(dd)} from its all-time high`, 'Falls of 10% are called corrections and 20% bear markets. The chart below the price shows every past dip.');
  if (D.vol[i]) {
    const all = D.vol.filter(v => v != null), share = all.filter(v => v < D.vol[i]).length / all.length;
    li(share < 0.33 ? 'Calm' : share < 0.8 ? 'Normal' : 'Stormy', share < 0.8 ? 'flat' : 'down', share < 0.5 ? `Calmer than ${Math.round((1 - share) * 100)}% of its history` : `Choppier than ${Math.round(share * 100)}% of its history`,
      `Day-to-day moves lately work out to about ±${pctu(D.vol[i], 0)} a year. Stormy periods often come with sharp falls and sharp rebounds.`);
  }
  const st = stretch();
  if (st) li(st.z > 1 ? 'Stretched high' : st.z < -1 ? 'Stretched low' : 'On trend', st.z > 1 ? 'down' : st.z < -1 ? 'up' : 'flat',
    `${pct(Math.abs(st.dev)).replace('+', '')} ${st.dev >= 0 ? 'above' : 'below'} its ${st.yrs}-year trend line`,
    `Over the long run prices tend to drift back toward their trend line, but they can stay stretched for years. Today that is ${Math.abs(st.z).toFixed(1)} times its usual distance.`);
  $('rSignals').innerHTML = out.join('');
}
function stretch() {
  const n = D.n, k = Math.min(n - 1, 2520); if (k < 500) return null;
  const i0 = n - 1 - k, f = fit(i0, n - 1, D.a);
  const dev = Math.exp(Math.log(D.a[n - 1]) - (f.b0 + f.b1 * (n - 1))) - 1;
  return {dev, z: (Math.log(D.a[n - 1]) - (f.b0 + f.b1 * (n - 1))) / f.sd, yrs: Math.round(k / 252)};
}
function fit(i0, i1, arr) {
  let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0;
  for (let i = i0; i <= i1; i++) { const y = Math.log(arr[i]); sx += i; sy += y; sxx += i * i; sxy += i * y; m++; }
  const b1 = (m * sxy - sx * sy) / (m * sxx - sx * sx || 1), b0 = (sy - b1 * sx) / m;
  let ss = 0; for (let i = i0; i <= i1; i++) ss += (Math.log(arr[i]) - b0 - b1 * i) ** 2;
  return {b0, b1, sd: Math.sqrt(ss / Math.max(1, m - 2)) || 1e-9};
}

// ---------- historical odds ----------
function odds() {
  const n = D.n, i = n - 1;
  const rb = r => r == null ? null : r < 30 ? 0 : r < 50 ? 1 : r < 70 ? 2 : 3;
  const db = d => d > -0.05 ? 0 : d > -0.1 ? 1 : d > -0.2 ? 2 : 3;
  const RL = ['below 30 (oversold)', 'between 30 and 50', 'between 50 and 70', 'above 70 (overheated)'];
  const DL = ['within 5% of its high', '5–10% below its high', '10–20% below its high', 'more than 20% below its high'];
  if (!D.ma200[i] || n < 600) { $('rOddsLead').textContent = 'Not enough history yet to compare (needs a few years of prices).'; $('rOdds').innerHTML = ''; return; }
  const now = {up: D.c[i] > D.ma200[i], r: rb(D.rsi[i]), d: db(D.dd[i])};
  const H = [[21, '1 month'], [63, '3 months'], [252, '1 year']];
  const match = (k, lvl) => D.ma200[k] != null && (D.c[k] > D.ma200[k]) === now.up && (lvl < 2 || rb(D.rsi[k]) === now.r) && (lvl < 3 || db(D.dd[k]) === now.d);
  let lvl = 3, days;
  for (; lvl >= 1; lvl--) { days = []; for (let k = 200; k < n - 252; k++) if (match(k, lvl)) days.push(k); if (days.length >= 120) break; }
  const conds = [`${now.up ? 'above' : 'below'} its 200-day average`];
  if (lvl >= 2) conds.push(`momentum (RSI) ${RL[now.r]}`);
  if (lvl >= 3) conds.push(DL[now.d]);
  $('rOddsLead').textContent = `Today ${D.symbol} is ${conds.join(', ')}. That was also true on ${days.length.toLocaleString()} days since ${new Date(D.t[200] * 1000).getFullYear()}. Here's what happened after those days:`;
  const rows = H.map(([h, l]) => {
    const rets = days.filter(k => k + h < n).map(k => D.a[k + h] / D.a[k] - 1);
    const all = []; for (let k = 200; k + h < n; k++) all.push(D.a[k + h] / D.a[k] - 1);
    return {l, up: rets.filter(r => r > 0).length / rets.length, med: median(rets), lo: quant(rets, 0.1), hi: quant(rets, 0.9), base: all.filter(r => r > 0).length / all.length};
  });
  $('rOdds').innerHTML = rows.map(r => `<div class="odd"><b>${r.l}</b><div class="bar" title="Higher ${pctu(r.up, 0)} of the time"><i style="width:${(r.up * 100).toFixed(1)}%;background:${r.up >= 0.5 ? 'var(--up)' : 'var(--down)'}"></i><em>Higher ${pctu(r.up, 0)} of the time</em></div><small>typical ${pct(r.med)}</small></div>
    <div class="sub" style="margin:-6px 0 0 86px;font-size:13px">Usual range ${pct(r.lo)} to ${pct(r.hi)} (middle 80% of outcomes)</div>`).join('');
  $('rBase').textContent = `For comparison, on any random day it was higher ${rows.map(r => `${pctu(r.base, 0)} of the time after ${r.l}`).join(', ')}.`;
}

// ---------- events ----------
function events() {
  const n = D.n, rows = D.ev.map((e, k) => {
    const i = e.i, p = D.a[i], at = h => i + h < n ? D.a[i + h] / p - 1 : null;
    let low = 0, lowI = i; for (let k2 = i; k2 <= Math.min(n - 1, i + 63); k2++) if (D.a[k2] / p - 1 < low) { low = D.a[k2] / p - 1; lowI = k2; }
    let rec = null; if (low < -0.005) { for (let k2 = lowI; k2 < n; k2++) if (D.a[k2] >= p) { rec = k2 - i; break; } }
    return {e, k: k + 1, i, m1: at(21), m3: at(63), y1: at(252), low, rec, recovered: low >= -0.005 || rec != null};
  });
  if (!rows.length) { $('rEvents').innerHTML = `<tbody><tr><td class="empty">No major events listed during this one's history yet (it starts ${esc(D2(D.t[0]))}).</td></tr></tbody>`; return; }
  const cell = v => v == null ? '<td class="sub">–</td>' : `<td class="${cls(v)}">${pct(v)}</td>`;
  $('rEvents').innerHTML = `<thead><tr><th>Event</th><th>1 mo later</th><th>3 mo</th><th>1 yr</th><th>Worst fall in 3 mo</th><th>Recovered in</th></tr></thead><tbody>` +
    rows.map(r => `<tr data-i="${r.i}"><td class="name"><b>${r.k}. ${esc(r.e.name)}</b><small>${esc(D2(D.t[r.i]))} · ${esc(r.e.note)}</small></td>${cell(r.m1)}${cell(r.m3)}${cell(r.y1)}<td class="${r.low < -0.005 ? 'down' : ''}">${r.low < -0.005 ? pct(r.low) : 'None'}</td><td>${r.low >= -0.005 ? 'No fall' : r.rec != null ? fmtDays(r.rec) : '<span class="down">Not yet</span>'}</td></tr>`).join('') + '</tbody>';
}
const fmtDays = d => d < 30 ? `${d} days` : d < 400 ? `${Math.round(d / 21)} mo` : `${(d / 252).toFixed(1)} yrs`;

// ---------- charts ----------
function frame(svg, H, pad) {
  const W = svg.clientWidth || 700;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const [i0, i1] = view, X = i => pad.l + (W - pad.l - pad.r) * (i1 === i0 ? 0.5 : (i - i0) / (i1 - i0));
  return {W, H, X, i0, i1};
}
function sample(i0, i1, px) {
  const n = i1 - i0 + 1, step = Math.max(1, Math.floor(n / Math.max(50, px)));
  if (step === 1) { const o = []; for (let i = i0; i <= i1; i++) o.push(i); return o; }
  const o = [];
  for (let s = i0; s <= i1; s += step) { let lo = s, hi = s; for (let k = s; k < Math.min(i1 + 1, s + step); k++) { if (D.c[k] < D.c[lo]) lo = k; if (D.c[k] > D.c[hi]) hi = k; } o.push(Math.min(lo, hi), Math.max(lo, hi)); }
  if (o.at(-1) !== i1) o.push(i1);
  return [...new Set(o)];
}
function xLabels(f, y) {
  const span = D.t[f.i1] - D.t[f.i0], fmt = span > 3 * 365 * 86400 ? t => new Date(t * 1000).getFullYear() : span > 60 * 86400 ? DY : t => new Date(t * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
  let g = ''; const k = f.W < 500 ? 3 : 5;
  for (let j = 0; j <= k; j++) { const i = Math.round(f.i0 + (f.i1 - f.i0) * j / k); g += `<text x="${f.X(i)}" y="${y}" font-size="12" fill="var(--mute)" text-anchor="${j === 0 ? 'start' : j === k ? 'end' : 'middle'}">${esc(fmt(D.t[i]))}</text>`; }
  return g;
}

let PF = null; // price chart frame for the overlay
function drawPrice() {
  const svg = $('rChart'), pad = {l: 62, r: 10, t: 16, b: 24};
  const f = frame(svg, 340, pad), {i0, i1} = f, tf = opts.log ? Math.log : x => x;
  const idx = sample(i0, i1, f.W - pad.l - pad.r);
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i <= i1; i++) { lo = Math.min(lo, D.c[i]); hi = Math.max(hi, D.c[i]); if (opts.ma50 && D.ma50[i]) { lo = Math.min(lo, D.ma50[i]); hi = Math.max(hi, D.ma50[i]); } if (opts.ma200 && D.ma200[i]) { lo = Math.min(lo, D.ma200[i]); hi = Math.max(hi, D.ma200[i]); } }
  let tr = null;
  if (opts.trend && i1 - i0 > 20) { tr = fit(i0, i1, D.c); for (const i of [i0, i1]) { lo = Math.min(lo, Math.exp(tr.b0 + tr.b1 * i - 2 * tr.sd)); hi = Math.max(hi, Math.exp(tr.b0 + tr.b1 * i + 2 * tr.sd)); } }
  let a = tf(lo), b = tf(hi); const m = (b - a) * 0.06 || 1; a -= m; b += m;
  const Y = v => pad.t + (340 - pad.t - pad.b) * (1 - (tf(v) - a) / (b - a));
  PF = {...f, Y, pad};
  let g = '';
  for (let j = 0; j <= 4; j++) { const tv = a + (b - a) * j / 4, v = opts.log ? Math.exp(tv) : tv, y = pad.t + (340 - pad.t - pad.b) * (1 - j / 4); g += `<line x1="${pad.l}" x2="${f.W - pad.r}" y1="${y}" y2="${y}" stroke="var(--line)" opacity=".6"/><text x="${pad.l - 6}" y="${y + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${usd(v, v < 20 ? 2 : 0)}</text>`; }
  g += xLabels(f, 336);
  if (tr) {
    const yl = (i, s) => Y(Math.exp(tr.b0 + tr.b1 * i + s * tr.sd));
    g += `<polygon points="${f.X(i0)},${yl(i0, 2)} ${f.X(i1)},${yl(i1, 2)} ${f.X(i1)},${yl(i1, -2)} ${f.X(i0)},${yl(i0, -2)}" fill="var(--mute)" opacity=".08"/>`;
    g += `<polygon points="${f.X(i0)},${yl(i0, 1)} ${f.X(i1)},${yl(i1, 1)} ${f.X(i1)},${yl(i1, -1)} ${f.X(i0)},${yl(i0, -1)}" fill="var(--mute)" opacity=".1"/>`;
    g += `<line x1="${f.X(i0)}" y1="${yl(i0, 0)}" x2="${f.X(i1)}" y2="${yl(i1, 0)}" stroke="var(--mute)" stroke-dasharray="6 4"/>`;
  }
  if (opts.events) { let lastX = -99, row = 0; D.ev.forEach((e, k) => { if (e.i < i0 || e.i > i1) return; const x = f.X(e.i); row = x - lastX < 18 ? (row + 1) % 3 : 0; lastX = x; const cy = pad.t - 1 + row * 18; g += `<line x1="${x}" x2="${x}" y1="${cy}" y2="${340 - pad.b}" stroke="var(--acc)" stroke-dasharray="3 3" opacity=".55"/><circle cx="${x}" cy="${cy}" r="8" fill="var(--acc)" stroke="var(--panel)" stroke-width="1.5"/><text x="${x}" y="${cy + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">${k + 1}</text>`; }); }
  const path = (arr, list) => { let d = '', on = false; for (const i of list) { const v = arr[i]; if (v == null) { on = false; continue; } d += `${on ? 'L' : 'M'}${f.X(i).toFixed(1)},${Y(v).toFixed(1)}`; on = true; } return d; };
  const upRange = D.c[i1] >= D.c[i0], col = upRange ? 'var(--up)' : 'var(--down)';
  const pd = path(D.c, idx);
  g += `<path d="${pd}L${f.X(i1)},${340 - pad.b}L${f.X(i0)},${340 - pad.b}Z" fill="${col}" opacity=".08"/>`;
  if (opts.ma200) g += `<path d="${path(D.ma200, idx)}" fill="none" stroke="var(--acc)" stroke-width="1.6"/>`;
  if (opts.ma50) g += `<path d="${path(D.ma50, idx)}" fill="none" stroke="#3d7cc9" stroke-width="1.4"/>`;
  g += `<path d="${pd}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>`;
  svg.innerHTML = g + '<g id="rOv"></g>';
  drawOverlay();
}

let DF = null;
function drawDD() {
  const svg = $('rDD'), pad = {l: 62, r: 10, t: 8, b: 18}, f = frame(svg, 110, pad), {i0, i1} = f;
  let mn = 0; for (let i = i0; i <= i1; i++) mn = Math.min(mn, D.dd[i]); mn = Math.min(mn * 1.08, -0.02);
  const Y = v => pad.t + (110 - pad.t - pad.b) * (v / mn);
  DF = {...f, Y};
  const idx = sample(i0, i1, f.W - pad.l - pad.r);
  let d = `M${f.X(i0)},${Y(0)}`; for (const i of idx) d += `L${f.X(i).toFixed(1)},${Y(D.dd[i]).toFixed(1)}`; d += `L${f.X(i1)},${Y(0)}Z`;
  let g = `<line x1="${pad.l}" x2="${f.W - pad.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/><text x="${pad.l - 6}" y="${Y(0) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">High</text>`;
  for (const lv of [-0.1, -0.2, -0.3, -0.5]) if (lv > mn) g += `<line x1="${pad.l}" x2="${f.W - pad.r}" y1="${Y(lv)}" y2="${Y(lv)}" stroke="var(--line)" stroke-dasharray="2 4"/><text x="${pad.l - 6}" y="${Y(lv) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${pctu(lv, 0)}</text>`;
  g += `<path d="${d}" fill="var(--down)" opacity=".35"/><text x="${pad.l + 6}" y="${110 - 4}" font-size="12" fill="var(--mute)">Drop from previous high</text>`;
  svg.innerHTML = g + '<g id="rOv2"></g>';
}

function idxFromEvent(e) {
  if (!PF) return null;
  const r = $('rChart').getBoundingClientRect(), x = (e.clientX - r.left) * (PF.W / r.width);
  const fr = (x - PF.pad.l) / (PF.W - PF.pad.l - PF.pad.r);
  return Math.max(PF.i0, Math.min(PF.i1, Math.round(PF.i0 + fr * (PF.i1 - PF.i0))));
}

function drawOverlay() {
  const ov = $('rOv'), ov2 = $('rOv2'), tip = $('rTip'); if (!ov || !PF) return;
  let g = '', g2 = '';
  if (measure) {
    const [p, q] = [Math.min(...measure), Math.max(...measure)];
    g += `<rect x="${PF.X(p)}" y="${PF.pad.t}" width="${Math.max(1, PF.X(q) - PF.X(p))}" height="${340 - PF.pad.t - PF.pad.b}" fill="var(--ink)" opacity=".07"/>`;
    for (const i of [p, q]) g += `<circle cx="${PF.X(i)}" cy="${PF.Y(D.c[i])}" r="5" fill="var(--ink)"/>`;
  }
  if (hover != null) {
    const x = PF.X(hover);
    g += `<line x1="${x}" x2="${x}" y1="${PF.pad.t}" y2="${340 - PF.pad.b}" stroke="var(--ink)" opacity=".35"/><circle cx="${x}" cy="${PF.Y(D.c[hover])}" r="5" fill="var(--ink)" stroke="var(--panel)" stroke-width="2"/>`;
    if (DF) g2 += `<line x1="${x}" x2="${x}" y1="0" y2="110" stroke="var(--ink)" opacity=".35"/><circle cx="${x}" cy="${DF.Y(D.dd[hover])}" r="4" fill="var(--down)"/>`;
  }
  ov.innerHTML = g; if (ov2) ov2.innerHTML = g2;
  const i = hover ?? (measure ? measure[1] : null);
  if (i == null) { tip.hidden = true; return; }
  const ev = D.ev.findIndex(e => Math.abs(e.i - i) <= 2);
  let h = `<b>${usd(D.c[i])}</b> · ${esc(D2(D.t[i]))}<br>`;
  h += `Since ${esc(D2(D.t[PF.i0]))}: <span class="${cls(D.a[i] / D.a[PF.i0] - 1)}">${pct(D.a[i] / D.a[PF.i0] - 1)}</span><br>`;
  h += `From previous high: ${D.dd[i] > -0.0005 ? 'at a high' : pct(D.dd[i])}`;
  if (D.rsi[i] != null) h += ` · RSI ${D.rsi[i].toFixed(0)}`;
  if (D.ma200[i]) h += `<br>${D.c[i] >= D.ma200[i] ? 'Above' : 'Below'} 200-day average`;
  if (measure) { const [p, q] = [Math.min(...measure), Math.max(...measure)], r = D.a[q] / D.a[p] - 1; h += `<hr style="border:0;border-top:1px solid var(--line);margin:6px 0">Measured: <b class="${cls(r)}">${pct(r)}</b> in ${fmtDays(q - p)}<br>${esc(D2(D.t[p]))} → ${esc(D2(D.t[q]))}`; }
  if (ev >= 0) h += `<br><span class="ev">${ev + 1}. ${esc(D.ev[ev].name)}</span><br><span style="color:var(--mute)">${esc(D.ev[ev].note)}</span>`;
  tip.innerHTML = h; tip.hidden = false;
  const r = $('rChart').getBoundingClientRect(), px = PF.X(i) * r.width / PF.W;
  tip.style.left = (px > r.width / 2 ? Math.max(0, px - tip.offsetWidth - 14) : Math.min(r.width - tip.offsetWidth, px + 14)) + 'px';
}

function drawAll() { if (!D || !$('rChart')) return; drawDD(); drawPrice(); backtest(); }

// ---------- backtest ----------
function backtest() {
  const [v0, i1] = view, i0 = Math.max(v0, 201);
  $('btDesc').textContent = RULES[rule][1];
  if (i1 - i0 < 30) { $('btRes').innerHTML = '<div><span>Not enough history in this range</span><b>–</b></div>'; $('btChart').innerHTML = ''; return; }
  const sig = k => rule === 'trend' ? D.c[k] > D.ma200[k] : rule === 'cross' ? D.ma50[k] > D.ma200[k] : null;
  let pos = false, eq = 1000, bh = 1000, trades = 0, inDays = 0, pk = 1000, pkb = 1000, mdd = 0, mddb = 0;
  if (rule === 'trend' || rule === 'cross') pos = sig(i0 - 1);
  if (pos) trades++;
  const pts = [[i0, 1000, 1000]];
  for (let k = i0 + 1; k <= i1; k++) {
    const r = D.a[k] / D.a[k - 1];
    if (pos) { eq *= r; inDays++; }
    bh *= r;
    pk = Math.max(pk, eq); pkb = Math.max(pkb, bh); mdd = Math.min(mdd, eq / pk - 1); mddb = Math.min(mddb, bh / pkb - 1);
    let next = pos;
    if (rule === 'trend' || rule === 'cross') next = sig(k);
    else if (rule === 'rsi') { if (!pos && D.rsi[k] < 30) next = true; else if (pos && D.rsi[k] > 70) next = false; }
    else if (rule === 'dip') { if (!pos && D.dd[k] <= -0.1) next = true; else if (pos && D.dd[k] >= -0.01) next = false; }
    if (next && !pos) trades++;
    pos = next;
    pts.push([k, eq, bh]);
  }
  const diff = eq - bh, days = i1 - i0;
  const box = (l, b, s, c) => `<div><span>${l}</span><b class="${c || ''}">${b}</b><span>${s}</span></div>`;
  $('btRes').innerHTML =
    box('The rule', usd(eq, 0), `${pct(eq / 1000 - 1)} · worst drop ${pct(mdd)}`, cls(eq - 1000)) +
    box('Just holding', usd(bh, 0), `${pct(bh / 1000 - 1)} · worst drop ${pct(mddb)}`, cls(bh - 1000)) +
    box(diff >= 0 ? 'Rule came out ahead' : 'Holding came out ahead', usd(Math.abs(diff), 0), `${trades} buy${trades === 1 ? '' : 's'} · invested ${pctu(inDays / days, 0)} of the time`, diff >= 0 ? 'up' : 'down');
  const svg = $('btChart'), pad = {l: 62, r: 10, t: 10, b: 22}, W = svg.clientWidth || 600, H = 180;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const step = Math.max(1, Math.floor(pts.length / W)), sp = pts.filter((p, j) => j % step === 0 || j === pts.length - 1);
  let lo = Infinity, hi = -Infinity; for (const p of sp) { lo = Math.min(lo, p[1], p[2]); hi = Math.max(hi, p[1], p[2]); }
  const X = k => pad.l + (W - pad.l - pad.r) * (k - i0) / (i1 - i0), Y = v => pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / (hi - lo || 1));
  let g = '';
  for (let j = 0; j <= 3; j++) { const v = lo + (hi - lo) * j / 3; g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" opacity=".6"/><text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${usd(v, 0)}</text>`; }
  g += `<text x="${pad.l}" y="${H - 4}" font-size="12" fill="var(--mute)">${esc(DY(D.t[i0]))}</text><text x="${W - pad.r}" y="${H - 4}" font-size="12" fill="var(--mute)" text-anchor="end">${esc(DY(D.t[i1]))}</text>`;
  g += `<path d="${sp.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[2]).toFixed(1)}`).join('')}" fill="none" stroke="var(--mute)" stroke-width="1.6"/>`;
  g += `<path d="${sp.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')}" fill="none" stroke="var(--acc)" stroke-width="2.2"/>`;
  svg.innerHTML = g;
}

// ---------- calendar views ----------
function years() {
  const ys = []; let start = D.a[0], yr = new Date(D.t[0] * 1000).getFullYear();
  for (let i = 1; i < D.n; i++) {
    const y = new Date(D.t[i] * 1000).getFullYear();
    if (y !== yr) { ys.push([yr, D.a[i - 1] / start - 1, true]); start = D.a[i - 1]; yr = y; }
  }
  ys.push([yr, D.a[D.n - 1] / start - 1, false]);
  if (ys.length && new Date(D.t[0] * 1000).getMonth() > 0) ys[0][3] = 'partial';
  const mx = Math.max(...ys.map(y => Math.abs(y[1])), 0.01);
  $('rYears').innerHTML = ys.map(([y, r, , part]) => `<div title="${y}: ${pct(r)}${part ? ' (partial year)' : ''}"><i style="background:${r >= 0 ? 'var(--up)' : 'var(--down)'};${r >= 0 ? `bottom:50%;height:${(r / mx * 50).toFixed(1)}%` : `top:50%;height:${(-r / mx * 50).toFixed(1)}%`};opacity:${part ? .5 : 1}"></i></div>`).join('');
  $('rYearsAx').innerHTML = `<span>${ys[0][0]}</span><span>${ys.at(-1)[0]}</span>`;
  const full = ys.filter((y, j) => j > 0 && j < ys.length - 1);
  if (full.length) {
    const best = full.reduce((a, b) => b[1] > a[1] ? b : a), worst = full.reduce((a, b) => b[1] < a[1] ? b : a), upYrs = full.filter(y => y[1] > 0).length;
    $('rYearsNote').textContent = `Up in ${upYrs} of ${full.length} full years. Best: ${best[0]} (${pct(best[1])}). Worst: ${worst[0]} (${pct(worst[1])}). This year so far: ${pct(ys.at(-1)[1])}. Hover a bar for its year.`;
  }
}
function season() {
  const by = Array.from({length: 12}, () => []); let start = D.a[0], mo = new Date(D.t[0] * 1000).getMonth(), first = true;
  for (let i = 1; i < D.n; i++) {
    const m = new Date(D.t[i] * 1000).getMonth();
    if (m !== mo) { if (!first) by[mo].push(D.a[i - 1] / start - 1); first = false; start = D.a[i - 1]; mo = m; }
  }
  const avg = by.map(a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0), upr = by.map(a => a.length ? a.filter(x => x > 0).length / a.length : 0);
  const mx = Math.max(...avg.map(Math.abs), 0.001), names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  $('rSeason').innerHTML = avg.map((v, m) => `<div title="${names[m]}: average ${pct(v, 2)}, up in ${pctu(upr[m], 0)} of years"><i style="position:absolute;left:0;right:0;background:${v >= 0 ? 'var(--up)' : 'var(--down)'};${v >= 0 ? `bottom:50%;height:${(v / mx * 48).toFixed(1)}%` : `top:50%;height:${(-v / mx * 48).toFixed(1)}%`}"></i></div>`).join('');
  const b = avg.indexOf(Math.max(...avg)), w = avg.indexOf(Math.min(...avg));
  $('rSeasonNote').textContent = `Best month on average: ${names[b]} (${pct(avg[b], 2)}, up in ${pctu(upr[b], 0)} of years). Weakest: ${names[w]} (${pct(avg[w], 2)}, up in ${pctu(upr[w], 0)} of years). Seasonal effects are small and unreliable; hover a bar for details.`;
}

// ---------- profile + news ----------
function hbars(list, fmtL) {
  const mx = Math.max(...list.map(x => x[1]), 0.0001);
  return `<div class="hbars">${list.map(([l, v]) => `<div class="hbar"><span>${esc(fmtL ? fmtL(l) : l)}</span><div class="bar"><i style="width:${(v / mx * 100).toFixed(1)}%;background:var(--ink)"></i></div><span>${pctu(v)}</span></div>`).join('')}</div>`;
}
function profile() {
  const p = P, isFund = p.kind === 'ETF' || p.kind === 'MUTUALFUND', kv = [];
  const add = (l, v) => { if (v != null && v !== '–' && v !== '') kv.push(`<div><span>${esc(l)}</span><b>${esc(v)}</b></div>`); };
  let h = `<h2>${isFund ? 'About this fund' : 'Company status'}</h2>`;
  if (isFund) {
    add('Category', p.category); add('Fund family', p.family); add('Yearly fee', p.expense != null ? `${pctu(p.expense, 2)} ($${(p.expense * 1000).toFixed(2)} per $1,000)` : null);
    add('Fund size', p.totalAssets ? big(p.totalAssets) : null); add('Dividend yield', p.yield != null ? pctu(p.yield, 2) : null); add('5-year average return', p.fiveYr != null ? pct(p.fiveYr) : null);
    h += `<div class="kv">${kv.join('')}</div>`;
    if (p.holdings?.length) h += `<p class="sub-h">Top holdings (share of the fund)</p>` + hbars(p.holdings.map(x => [`${x.s || ''} ${x.name || ''}`.trim(), x.w]));
    if (p.sectors?.length) h += `<p class="sub-h">Sectors</p>` + hbars(p.sectors, nice);
  } else {
    add('Sector', p.sector); add('Industry', p.industry); add('Company value', p.marketCap ? big(p.marketCap) : null);
    add('Price / earnings', p.pe ? p.pe.toFixed(1) : null); add('Revenue growth (yearly)', p.revenueGrowth != null ? pct(p.revenueGrowth) : null);
    add('Profit margin', p.profitMargin != null ? pctu(p.profitMargin) : null); add('Debt / equity', p.debtToEquity != null ? (p.debtToEquity / 100).toFixed(2) : null);
    add('Dividend yield', p.yield != null ? pctu(p.yield, 2) : null); add('Next earnings report', p.nextEarnings ? D2(p.nextEarnings) : null);
    h += `<div class="kv">${kv.join('')}</div>`;
    if (p.targetMean && p.targetLow && p.targetHigh) {
      const last = D.c[D.n - 1], lo = Math.min(p.targetLow, last), hi = Math.max(p.targetHigh, last), at = v => ((v - lo) / (hi - lo || 1) * 100).toFixed(1);
      h += `<p class="sub-h">Wall Street analysts' 12-month price targets (${p.analysts || '?'} analysts)</p>
        <div class="bar" style="height:26px;margin:26px 0 26px;overflow:visible"><i style="left:${at(p.targetLow)}%;width:${at(p.targetHigh) - at(p.targetLow)}%;background:var(--line)"></i>
        <span style="position:absolute;left:${at(last)}%;top:-20px;transform:translateX(-50%);font-size:12px;white-space:nowrap">Now ${usd(last, 0)}</span><span style="position:absolute;left:${at(last)}%;top:0;bottom:0;width:3px;background:var(--ink)"></span>
        <span style="position:absolute;left:${at(p.targetMean)}%;bottom:-20px;transform:translateX(-50%);font-size:12px;white-space:nowrap;color:var(--acc)">Avg target ${usd(p.targetMean, 0)}</span><span style="position:absolute;left:${at(p.targetMean)}%;top:0;bottom:0;width:3px;background:var(--acc)"></span></div>
        <p class="sub" style="font-size:13px">Low ${usd(p.targetLow, 0)} · high ${usd(p.targetHigh, 0)} · average is ${pct(p.targetMean / last - 1)} from today. Analysts are often wrong.</p>`;
    }
    const rt = p.recTrend;
    if (rt) {
      const parts = [['Strong buy', rt.strongBuy, 'var(--up)'], ['Buy', rt.buy, 'color-mix(in srgb,var(--up) 55%,var(--panel))'], ['Hold', rt.hold, 'var(--line)'], ['Sell', rt.sell, 'color-mix(in srgb,var(--down) 55%,var(--panel))'], ['Strong sell', rt.strongSell, 'var(--down)']];
      const tot = parts.reduce((s, x) => s + (x[1] || 0), 0);
      if (tot) h += `<p class="sub-h">Analyst ratings this month</p><div style="display:flex;height:22px;border-radius:6px;overflow:hidden">${parts.filter(x => x[1]).map(x => `<div title="${x[0]}: ${x[1]}" style="flex:${x[1]};background:${x[2]}"></div>`).join('')}</div>
        <p class="sub" style="font-size:13px">${parts.filter(x => x[1]).map(x => `${x[0]} ${x[1]}`).join(' · ')}</p>`;
    }
    if (p.earnings?.length) h += `<p class="sub-h">Last ${p.earnings.length} earnings reports vs expectations</p><div class="hbars">${p.earnings.map(e => `<div class="hbar"><span>${e.q ? esc(DY(e.q)) : ''}</span><span class="${cls(e.surprise)}">${e.surprise == null ? '–' : e.surprise >= 0 ? 'Beat by ' + pctu(e.surprise) : 'Missed by ' + pctu(-e.surprise)}</span><span>${e.act != null ? usd(e.act) : ''}</span></div>`).join('')}</div>`;
  }
  if (p.summary) h += `<details style="margin-top:10px"><summary>What it does</summary><p class="summary-text">${esc(p.summary)}</p></details>`;
  if (D.dividends?.length) {
    const lastY = D.dividends.filter(d => d[0] > Date.now() / 1000 - 365 * 86400).reduce((s, d) => s + d[1], 0);
    h += `<p class="sub" style="font-size:14px">Paid ${D.dividends.length} dividends since ${new Date(D.dividends[0][0] * 1000).getFullYear()}; ${usd(lastY)} per share in the past year.${D.splits.length ? ` Stock splits: ${D.splits.map(s => `${esc(s[1])} in ${new Date(s[0] * 1000).getFullYear()}`).join(', ')}.` : ''}</p>`;
  }
  $('rProfile').innerHTML = h;
}
function news(list) {
  $('rNews').innerHTML = list.length ? list.map(n => `<li><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a><small>${esc(n.pub)} · ${esc(ago(n.t))}</small></li>`).join('') : '<li class="sub">No recent news found.</li>';
}

// ---------- search ----------
function wireSearch() {
  const q = $('rq'), sg = $('rsugg'); let tm, rid = 0;
  const hide = () => { sg.hidden = true; q.setAttribute('aria-expanded', 'false'); };
  q.addEventListener('input', () => {
    clearTimeout(tm); const v = q.value.trim(); if (!v) return hide();
    tm = setTimeout(async () => {
      const id = ++rid;
      try {
        const list = await getJSON('/api/search?q=' + encodeURIComponent(v)); if (id !== rid) return;
        sg.innerHTML = list.length ? list.map(x => `<li><button type="button" data-s="${esc(x.s)}"><span><b>${esc(x.s)}</b> ${esc(x.name)}</span><small>${esc(x.ex)}</small></button></li>`).join('') : '<li class="empty" style="padding:8px">No matches</li>';
        sg.hidden = false; q.setAttribute('aria-expanded', 'true');
      } catch {}
    }, 220);
  });
  q.addEventListener('keydown', e => {
    if (e.key === 'Escape') hide();
    if (e.key === 'ArrowDown') { e.preventDefault(); sg.querySelector('button')?.focus(); }
    if (e.key === 'Enter') { e.preventDefault(); const b = sg.querySelector('button'); if (b) b.click(); else if (/^[A-Za-z0-9.\-^]{1,10}$/.test(q.value.trim())) { load(q.value.trim().toUpperCase()); q.value = ''; hide(); } }
  });
  sg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; load(b.dataset.s); q.value = ''; hide(); });
  sg.addEventListener('keydown', e => {
    const items = [...sg.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(i + 1, items.length - 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); i <= 0 ? q.focus() : items[i - 1].focus(); }
    if (e.key === 'Escape') { hide(); q.focus(); }
  });
  document.addEventListener('click', e => { if (!e.target.closest('.r-find')) hide(); });
}

// ---------- routing ----------
function route() {
  const h = location.hash, r = h.startsWith('#research'), t = h === '#top10';
  const want = r && h.split('/')[1] ? decodeURIComponent(h.split('/')[1]).toUpperCase() : null;
  $('tradeView').hidden = r || t; $('researchView').hidden = !r; $('top10View').hidden = !t;
  $('tabTrade').setAttribute('aria-current', r || t ? 'false' : 'page'); $('tabResearch').setAttribute('aria-current', r ? 'page' : 'false'); $('tabTop10').setAttribute('aria-current', t ? 'page' : 'false');
  document.title = r ? 'Research · Live paper trading sandbox' : t ? 'Top 10 to watch · Live paper trading sandbox' : 'Live paper trading sandbox';
  if (t) window.top10Show?.();
  if (r) {
    if (!built) { build(); load(want || sym); }
    else if (want && want !== D?.symbol) load(want);
    else if (D) requestAnimationFrame(drawAll);
  }
}
addEventListener('hashchange', route);
route();
}
