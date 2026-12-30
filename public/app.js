{
const START_CASH = 1000;
const LS = 'live-sandbox-v1';
const DEFAULTS = ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'BRK-B', 'JPM', 'V', 'WMT', 'COST', 'NFLX', 'AMD', 'PLTR', 'DIS', 'KO', 'XOM'];
const RANGES = [['1d', '1D'], ['5d', '5D'], ['1mo', '1M'], ['1y', '1Y'], ['5y', '5Y']];

const $ = id => document.getElementById(id);
const usd = (n, sign) => n == null || isNaN(n) ? '–' : (sign && n > 0.004 ? '+' : n < -0.004 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const pct = n => !isFinite(n) ? '–' : (n > 0.00004 ? '+' : n < -0.00004 ? '−' : '') + Math.abs(n * 100).toFixed(2) + '%';
const cls = n => n > 0.004 ? 'up' : n < -0.004 ? 'down' : '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const shares = q => q.toFixed(4).replace(/\.?0+$/, '');
const time = t => new Date(t).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', second: '2-digit'});
const dt = t => new Date(t).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});

// ---------- state ----------
let S;
try { S = JSON.parse(localStorage.getItem(LS)); } catch {}
if (!S || !Array.isArray(S.trades)) S = {created: Date.now(), spy0: null, trades: []};
// In the Mac app the server keeps the portfolio in a file (/api/state); on the web it lives in localStorage.
let fileState = false, putChain = Promise.resolve();
const save = () => {
  S.saved = Date.now();
  try { localStorage.setItem(LS, JSON.stringify(S)); } catch {}
  if (fileState) { const body = JSON.stringify(S); putChain = putChain.then(() => fetch('/api/state', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body})).catch(() => {}); }
};

const Q = {};               // symbol -> live quote
const names = {};           // symbol -> name
for (const t of S.trades) names[t.s] = t.name;
let sel = 'SPY', range = '1d', chart = null, mode = 'usd', lastTick = 0;
let hist = null, session = []; // portfolio history (daily) + live samples this visit

function book() {
  let cash = START_CASH; const pos = {};
  for (const t of S.trades) {
    const p = pos[t.s] ||= {q: 0, cost: 0};
    if (t.q > 0) p.cost += t.q * t.px; else p.cost -= p.cost * (-t.q / p.q);
    p.q += t.q; cash -= t.q * t.px;
    if (Math.abs(p.q) < 1e-9) delete pos[t.s];
  }
  return {cash, pos};
}
const priceOf = s => Q[s]?.p;
function totals() {
  const b = book(); let v = b.cash, missing = false;
  for (const s in b.pos) { const p = priceOf(s); if (p == null) { missing = true; continue; } v += b.pos[s].q * p; }
  // today's change: positions held at session start move from prev close; trades today move from fill price
  const sessionStart = new Date(Q.SPY?.t ? Q.SPY.t * 1000 : Date.now()); sessionStart.setHours(0, 0, 0, 0);
  const q0 = {}; let day = 0;
  for (const t of S.trades) if (t.t < sessionStart) q0[t.s] = (q0[t.s] || 0) + t.q;
  for (const s in q0) if (Q[s] && Math.abs(q0[s]) > 1e-9) day += q0[s] * (Q[s].p - Q[s].prev);
  for (const t of S.trades) if (t.t >= sessionStart && Q[t.s]) day += t.q * (Q[t.s].p - t.px);
  return {...b, v, day, missing};
}

// ---------- live stream ----------
let es = null, streamKey = '';
function wanted() {
  const s = new Set([sel, ...Object.keys(book().pos)]);
  return [...s].filter(x => !DEFAULTS.includes(x)).sort();
}
function connect() {
  const key = wanted().join(',');
  if (es && key === streamKey) return;
  es?.close(); streamKey = key;
  es = new EventSource('/api/stream?symbols=' + encodeURIComponent(key));
  es.addEventListener('quotes', e => { onQuotes(JSON.parse(e.data)); });
  es.onerror = () => setStatus('off', 'Reconnecting to live prices…');
}

function onQuotes(list) {
  lastTick = Date.now();
  const changed = new Set(), selOld = Q[sel]?.p;
  for (const q of list) {
    const old = Q[q.s]; Q[q.s] = q; names[q.s] ||= q.name;
    if (old && old.p !== q.p) changed.add(q.s), flashEl(document.querySelector(`[data-s="${CSS.escape(q.s)}"] .px`), q.p - old.p);
  }
  if (S.spy0 == null && Q.SPY) { S.spy0 = Q.SPY.p; save(); }
  if (Q[sel] && chart && range === '1d' && Q[sel].open) {
    const t = Q[sel].t, pts = chart.pts, lastPt = pts.at(-1);
    if (!lastPt || t - lastPt[0] >= 300) pts.push([t, Q[sel].p]); else lastPt[1] = Q[sel].p;
  }
  if (changed.has(sel) && selOld != null) flashEl($('qPx'), Q[sel].p - selOld);
  render(changed);
}

function flashEl(el, d) {
  if (!el || !d) return;
  el.classList.remove('flash-up', 'flash-down'); void el.offsetWidth;
  el.classList.add(d > 0 ? 'flash-up' : 'flash-down');
  setTimeout(() => el.classList.remove('flash-up', 'flash-down'), 120);
}

function setStatus(kind, text) { $('dot').className = 'dot ' + kind; $('stat').textContent = text; }
setInterval(() => {
  if (!lastTick) return;
  const open = Q.SPY ? Q.SPY.open : Object.values(Q).some(q => q.open);
  if (Date.now() - lastTick > 30000 && open) setStatus('off', 'Live feed paused, retrying…');
  else if (open) setStatus('live', `Live · market open · ${time(Math.max(...Object.values(Q).map(q => q.t * 1000)))}`);
  else setStatus('closed', `Market closed · prices as of ${dt(Math.max(...Object.values(Q).map(q => q.t * 1000)))}`);
}, 1000);

// ---------- rendering ----------
let prevVal = null;
function setFig(id, main, sub, c) { $(id).textContent = main; $(id).className = c || ''; $(id + 'Sub').textContent = sub || ''; $(id + 'Sub').className = c || ''; }

function render(changed) {
  const T = totals(), pl = T.v - START_CASH;
  setFig('fVal', usd(T.v), `${Object.keys(T.pos).length} position${Object.keys(T.pos).length === 1 ? '' : 's'}`);
  if (prevVal != null && Math.abs(T.v - prevVal) > 0.004) flashEl($('fVal'), T.v - prevVal);
  prevVal = T.v;
  const prevV = T.v - T.day;
  setFig('fDay', usd(T.day, true), prevV > 0 ? pct(T.day / prevV) : '', cls(T.day));
  setFig('fPL', usd(pl, true), pct(pl / START_CASH) + ' since you started', cls(pl));
  setFig('fCash', usd(T.cash), T.v > 0 ? `${(T.cash / T.v * 100).toFixed(1)}% of portfolio` : '');

  // session samples for the portfolio chart
  if (Q.SPY && !T.missing) {
    const now = Date.now(), last = session.at(-1);
    const pt = {t: now, v: T.v, spy: S.spy0 ? START_CASH * Q.SPY.p / S.spy0 : null};
    if (!last || now - last.t > 5000) session.push(pt); else Object.assign(last, pt);
    if (session.length > 2000) session.shift();
  }
  renderQuote(); renderWatch(changed); renderHold(T); renderHist(); renderPortfolioChart();
}

function renderQuote() {
  const q = Q[sel];
  $('tTitle').textContent = sel;
  $('qName').textContent = names[sel] || '';
  $('pickS').textContent = sel;
  if (!q) { $('qPx').textContent = '–'; $('qChg').textContent = ''; $('pickPx').textContent = '–'; return; }
  $('qPx').textContent = usd(q.p);
  $('pickPx').textContent = usd(q.p) + (q.open ? ' (live)' : ' (last close)');
  const ch = q.p / q.prev - 1;
  $('qChg').textContent = `${usd(q.p - q.prev, true)} (${pct(ch)}) today`; $('qChg').className = cls(ch);
  drawTicker();
  estimate();
}

function renderWatch(changed) {
  const held = Object.keys(book().pos);
  const list = [...new Set([...held, ...DEFAULTS, sel])];
  const box = $('watch');
  if (box.childElementCount !== list.length || [...box.children].some((b, i) => b.dataset.s !== list[i])) {
    box.innerHTML = list.map(s => `<button type="button" data-s="${esc(s)}"><b><span>${esc(s)}</span><span class="px"></span></b><small><span class="nm"></span><span class="ch"></span></small></button>`).join('');
  }
  for (const b of box.children) {
    const s = b.dataset.s, q = Q[s];
    b.setAttribute('aria-current', s === sel);
    b.querySelector('.nm').textContent = held.includes(s) ? 'You own' : '';
    if (!q) continue;
    b.querySelector('.px').textContent = usd(q.p);
    const ch = q.p / q.prev - 1, c = b.querySelector('.ch');
    c.textContent = pct(ch); c.className = 'ch ' + cls(ch);
  }
}

function renderHold(T) {
  const rows = Object.entries(T.pos).sort((a, b) => b[1].q * (priceOf(b[0]) || 0) - a[1].q * (priceOf(a[0]) || 0));
  $('hold').innerHTML = rows.length ? `<thead><tr><th>Stock</th><th>Shares</th><th>Avg cost</th><th>Price</th><th>Today</th><th>Value</th><th>Gain / loss</th></tr></thead><tbody>` +
    rows.map(([s, p]) => {
      const q = Q[s], val = q ? p.q * q.p : null, g = val == null ? null : val - p.cost, d = q ? q.p / q.prev - 1 : NaN;
      return `<tr class="pick" data-pick="${esc(s)}"><td class="name"><b>${esc(s)}</b><small>${esc(names[s] || '')}</small></td><td>${shares(p.q)}</td><td>${usd(p.cost / p.q)}</td><td>${usd(q?.p)}</td><td class="${cls(d)}">${pct(d)}</td><td>${usd(val)}</td><td class="${cls(g)}">${usd(g, true)}<br><small>${g == null ? '' : pct(g / p.cost)}</small></td></tr>`;
    }).join('') + '</tbody>'
    : `<tbody><tr><td class="empty">No positions yet. Pick a stock and buy some with your $1,000.</td></tr></tbody>`;
}

let histN = -1;
function renderHist() {
  if (histN === S.trades.length) return; histN = S.trades.length;
  $('hist').innerHTML = S.trades.length ? `<thead><tr><th>When</th><th>Action</th><th>Stock</th><th>Shares</th><th>Price</th><th>Total</th></tr></thead><tbody>` +
    [...S.trades].reverse().map(t => `<tr><td>${dt(t.t)}</td><td class="${t.q > 0 ? 'up' : 'down'}">${t.q > 0 ? 'Buy' : 'Sell'}</td><td>${esc(t.s)}</td><td>${shares(Math.abs(t.q))}</td><td>${usd(t.px)}</td><td>${usd(Math.abs(t.q * t.px))}</td></tr>`).join('') + '</tbody>'
    : `<tbody><tr><td class="empty">Your trades will show here.</td></tr></tbody>`;
}

// ---------- charts ----------
function lineChart(svg, series, opts) {
  const W = svg.clientWidth || 600, H = +svg.getAttribute('height'), pad = {l: 58, r: 8, t: 10, b: 22};
  const ys = series.flatMap(s => s.pts.map(p => p[1])).concat(opts.base ?? []).filter(v => v != null && isFinite(v));
  const xs = series.flatMap(s => s.pts.map(p => p[0]));
  if (!ys.length) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--mute)" font-size="14">${esc(opts.empty || 'Loading…')}</text>`; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); return; }
  let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
  const m = (hi - lo) * 0.08; lo -= m; hi += m;
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const X = t => pad.l + (W - pad.l - pad.r) * (x1 === x0 ? 0.5 : (t - x0) / (x1 - x0));
  const Y = v => pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / (hi - lo));
  const dec = hi - lo < 20 ? 2 : 0;
  let g = '';
  for (let i = 0; i <= 3; i++) { const v = lo + (hi - lo) * i / 3; g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" opacity=".6"/><text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">$${v.toLocaleString('en-US', {minimumFractionDigits: dec, maximumFractionDigits: dec})}</text>`; }
  if (opts.base != null) g += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(opts.base)}" y2="${Y(opts.base)}" stroke="var(--mute)" stroke-width="1.2" stroke-dasharray="4 4"/>`;
  g += `<text x="${pad.l}" y="${H - 4}" font-size="12" fill="var(--mute)">${esc(opts.fmt(x0))}</text><text x="${W - pad.r}" y="${H - 4}" text-anchor="end" font-size="12" fill="var(--mute)">${esc(opts.fmt(x1))}</text>`;
  for (const s of series) {
    const pts = s.pts.filter(p => p[1] != null);
    if (!pts.length) continue;
    g += `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('')}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" stroke-linejoin="round"/>`;
    if (s.dot) { const p = pts.at(-1); g += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4" fill="${s.color}"/>`; }
  }
  for (const mk of opts.marks || []) if (mk.t >= x0 && mk.t <= x1 + 600) g += `<circle cx="${X(Math.min(mk.t, x1))}" cy="${Y(mk.v)}" r="5" fill="${mk.buy ? 'var(--up)' : 'var(--down)'}" stroke="var(--panel)" stroke-width="2"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = g;
}

function drawTicker() {
  if (!chart || chart.s !== sel || chart.range !== range) return lineChart($('tchart'), [], {fmt: String});
  const q = Q[sel], up = q ? q.p >= (range === '1d' ? q.prev : chart.pts[0]?.[1]) : true;
  const fmt = range === '1d' ? t => new Date(t * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}) : t => new Date(t * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: range === '5y' || range === '1y' ? '2-digit' : undefined});
  lineChart($('tchart'), [{pts: chart.pts, color: up ? 'var(--up)' : 'var(--down)', w: 2.2, dot: true}], {
    fmt, base: range === '1d' ? q?.prev : undefined, empty: 'No trading yet today',
    marks: S.trades.filter(t => t.s === sel).map(t => ({t: t.t / 1000, v: t.px, buy: t.q > 0}))});
}

let chartReq = 0;
async function loadChart() {
  const id = ++chartReq; chart = null; drawTicker();
  try {
    const r = await fetch(`/api/chart?symbol=${encodeURIComponent(sel)}&range=${range}`);
    const j = await r.json(); if (id !== chartReq) return;
    if (!r.ok) throw new Error(j.error);
    chart = {s: sel, range, pts: j.pts};
    if (j.quote && !Q[sel]) Q[sel] = j.quote;
    names[sel] ||= j.quote?.name;
    renderQuote();
  } catch { if (id === chartReq) lineChart($('tchart'), [], {fmt: String, empty: 'Chart unavailable right now'}); }
}

async function loadHistory() {
  const syms = [...new Set(['SPY', ...S.trades.map(t => t.s)])];
  try {
    const r = await fetch(`/api/history?symbols=${encodeURIComponent(syms.join(','))}&from=${Math.floor(S.created / 1000)}`);
    hist = await r.json(); renderPortfolioChart();
  } catch {}
}

function renderPortfolioChart() {
  const pts = [], spy = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const created = new Date(S.created); created.setHours(0, 0, 0, 0);
  pts.push([S.created / 1000, START_CASH]); spy.push([S.created / 1000, START_CASH]);
  if (hist?.SPY && S.spy0) {
    const idx = {}; for (const s in hist) idx[s] = new Map(hist[s].map(([t, c]) => [new Date(t * 1000).toDateString(), c]));
    for (const [t, c] of hist.SPY) {
      const d = new Date(t * 1000); if (d < created || d >= today) continue;
      const eod = new Date(d); eod.setHours(23, 59, 59);
      let cash = START_CASH, v = 0; const q = {};
      for (const tr of S.trades) if (tr.t <= eod) { q[tr.s] = (q[tr.s] || 0) + tr.q; cash -= tr.q * tr.px; }
      v = cash; for (const s in q) v += q[s] * (idx[s]?.get(d.toDateString()) ?? 0);
      const ts = Math.max(t + 6.5 * 3600, S.created / 1000);
      pts.push([ts, v]); spy.push([ts, START_CASH * c / S.spy0]);
    }
  }
  for (const p of session) { pts.push([p.t / 1000, p.v]); if (p.spy != null) spy.push([p.t / 1000, p.spy]); }
  pts.sort((a, b) => a[0] - b[0]); spy.sort((a, b) => a[0] - b[0]);
  const span = (pts.at(-1)[0] - pts[0][0]);
  lineChart($('pchart'), [{pts: spy, color: 'var(--mute)', w: 1.5}, {pts, color: 'var(--acc)', w: 2.4, dot: true}], {
    base: START_CASH, fmt: t => span < 86400 * 2 ? new Date(t * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}) : new Date(t * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric'})});
  const v = pts.at(-1)[1], b = spy.at(-1)[1], d = v - b;
  $('bench').textContent = S.spy0 && Q.SPY ? (Math.abs(d) < 0.005 ? 'You are even with the S&P 500 so far.' : `You are ${d > 0 ? 'ahead of' : 'behind'} the S&P 500 by ${usd(Math.abs(d))}.`) : '';
  $('bench').className = 'sub ' + cls(d);
}

// ---------- trading ----------
function qty() {
  const a = parseFloat($('amt').value), p = priceOf(sel);
  if (!(a > 0) || !p) return 0;
  return mode === 'usd' ? a / p : a;
}
function estimate() {
  const q = qty(), p = priceOf(sel);
  $('est').textContent = q > 0 ? (mode === 'usd' ? `≈ ${shares(q)} shares at ${usd(p)}` : `≈ ${usd(q * p)} at ${usd(p)} a share`) : '\u00a0';
}
function say(t, c) { $('msg').textContent = t; $('msg').className = 'msg ' + (c || ''); }

function trade(side, all) {
  const p = priceOf(sel), b = book(), held = b.pos[sel]?.q || 0;
  if (!p) return say('Waiting for a live price…', 'down');
  let q = all ? held : qty();
  if (!(q > 0)) return say(all ? `You don't own any ${sel}.` : 'Enter an amount first.', 'down');
  const fill = Q[sel].open ? 'live price' : 'last close (market closed)';
  if (side === 'buy') {
    if (q * p > b.cash + 0.005) { q = Math.floor(b.cash / p * 1e6) / 1e6; if (q * p < 0.01) return say('You are out of cash. Sell something first.', 'down'); say(`Not enough cash, so you bought the most you can: ${usd(q * p)} of ${sel}.`); }
    else say(`Bought ${shares(q)} ${sel} for ${usd(q * p)} at the ${fill}.`, 'up');
    S.trades.push({t: Date.now(), s: sel, name: names[sel], q, px: p});
  } else {
    if (held <= 0) return say(`You don't own any ${sel}.`, 'down');
    q = Math.min(q, held);
    S.trades.push({t: Date.now(), s: sel, name: names[sel], q: -q, px: p});
    say(`Sold ${shares(q)} ${sel} for ${usd(q * p)} at the ${fill}.`);
  }
  $('amt').value = ''; save(); connect(); render(); loadHistory();
}

function select(s, name) {
  if (name) names[s] ||= name;
  sel = s; say(''); connect(); render(); loadChart();
  if (!Q[s]) fetch('/api/quotes?symbols=' + encodeURIComponent(s)).then(r => r.json()).then(onQuotes).catch(() => {});
}

// ---------- search ----------
let sTimer, sReq = 0;
$('q').addEventListener('input', () => {
  clearTimeout(sTimer);
  const v = $('q').value.trim();
  if (!v) return hideSugg();
  sTimer = setTimeout(async () => {
    const id = ++sReq;
    try {
      const list = await (await fetch('/api/search?q=' + encodeURIComponent(v))).json();
      if (id !== sReq) return;
      $('sugg').innerHTML = list.length ? list.map(x => `<li><button type="button" data-s="${esc(x.s)}" data-n="${esc(x.name)}"><span><b>${esc(x.s)}</b> ${esc(x.name)}</span><small>${esc(x.ex)}</small></button></li>`).join('') : `<li class="empty" style="padding:8px">No matches</li>`;
      $('sugg').hidden = false; $('q').setAttribute('aria-expanded', 'true');
    } catch {}
  }, 220);
});
$('q').addEventListener('keydown', e => {
  if (e.key === 'Escape') hideSugg();
  if (e.key === 'ArrowDown') { e.preventDefault(); $('sugg').querySelector('button')?.focus(); }
  if (e.key === 'Enter') { e.preventDefault(); $('sugg').querySelector('button')?.click(); }
});
$('sugg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; select(b.dataset.s, b.dataset.n); $('q').value = ''; hideSugg(); $('amt').focus(); });
$('sugg').addEventListener('keydown', e => {
  const items = [...$('sugg').querySelectorAll('button')], i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(i + 1, items.length - 1)]?.focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); i <= 0 ? $('q').focus() : items[i - 1].focus(); }
  if (e.key === 'Escape') { hideSugg(); $('q').focus(); }
});
document.addEventListener('click', e => { if (!e.target.closest('.search')) hideSugg(); });
function hideSugg() { $('sugg').hidden = true; $('q').setAttribute('aria-expanded', 'false'); }

// ---------- wiring ----------
$('ranges').innerHTML = RANGES.map(([v, l]) => `<button type="button" data-r="${v}" aria-pressed="${v === range}">${l}</button>`).join('');
$('ranges').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; range = b.dataset.r; for (const x of $('ranges').children) x.setAttribute('aria-pressed', x === b); loadChart(); });
$('watch').addEventListener('click', e => { const b = e.target.closest('button'); if (b) select(b.dataset.s); });
$('hold').addEventListener('click', e => { const r = e.target.closest('[data-pick]'); if (r) { select(r.dataset.pick); scrollTo({top: 0, behavior: 'smooth'}); } });
$('amt').addEventListener('input', estimate);
$('byUsd').onclick = () => { mode = 'usd'; $('byUsd').setAttribute('aria-pressed', 'true'); $('bySh').setAttribute('aria-pressed', 'false'); $('amtLbl').textContent = 'Amount in dollars'; estimate(); };
$('bySh').onclick = () => { mode = 'sh'; $('bySh').setAttribute('aria-pressed', 'true'); $('byUsd').setAttribute('aria-pressed', 'false'); $('amtLbl').textContent = 'Number of shares'; estimate(); };
$('tform').addEventListener('submit', e => { e.preventDefault(); trade('buy'); });
$('sell').onclick = () => trade('sell');
$('sellAll').onclick = () => trade('sell', true);
$('reset').onclick = () => $('dlg').showModal();
$('dlg').addEventListener('close', () => {
  if ($('dlg').returnValue !== 'ok') return;
  S = {created: Date.now(), spy0: Q.SPY?.p ?? null, trades: []}; session = []; hist = null; histN = -1; save();
  say('Fresh $1,000. Good luck.'); connect(); render(); loadHistory();
});
const ro = new ResizeObserver(() => { drawTicker(); renderPortfolioChart(); });
ro.observe($('tchart'));

const held0 = Object.keys(book().pos);
if (held0.length) sel = held0[0];
render(); connect(); loadChart(); loadHistory();
fetch('/api/state').then(r => r.ok ? r.json() : Promise.reject()).then(f => {
  fileState = true;
  if (f && Array.isArray(f.trades) && (f.saved || 0) >= (S.saved || 0)) {
    S = f; for (const t of S.trades) names[t.s] ||= t.name;
    session = []; histN = -1; connect(); render(); loadHistory();
  } else if (S.trades.length) save();
}).catch(() => {});
window.sandboxSelect = (s, name) => select(s, name);

// Inside the Mac app: an Update button and auto-update switch in the tab bar, driven by the native updater.
const mac = window.webkit?.messageHandlers?.pts;
if (mac) {
  $('macBar').hidden = false;
  $('macUpdate').onclick = () => mac.postMessage('update');
  $('macAuto').onchange = () => mac.postMessage('toggleAuto');
  window.ptsUpdateState = st => {
    $('macUpdate').textContent = st.label; $('macUpdate').classList.toggle('hot', !!st.hot);
    $('macUpdate').disabled = !!st.busy; $('macStatus').textContent = st.status || ''; $('macAuto').checked = !!st.auto;
  };
  mac.postMessage('ready');
}
window.sandboxQuote = s => Q[s];
}
