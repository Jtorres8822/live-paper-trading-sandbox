// Top 10 to watch: daily screen of public buy signals, with reasons and a track record.
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = n => n == null ? '—' : '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n, d = 1) => n == null ? '—' : (n >= 0 ? '+' : '−') + Math.abs(n * 100).toFixed(d) + '%';
const cap = n => n >= 1e12 ? `$${(n / 1e12).toFixed(1)}T` : n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : `$${Math.round(n / 1e6)}M`;
let data = null, timer = null, built = false;

function shell() {
  $('top10View').innerHTML = `
  <div class="t-head">
    <div><h1>Top 10 to watch</h1>
    <p class="t-sub">Stocks with the most public buy signals today: insider and large-investor purchases, merger filings and news, analyst upgrades, earnings beats and price momentum. Click a stock to see why it made the list.</p></div>
    <div class="t-meta"><span id="tWhen"></span><button type="button" id="tRefresh">Refresh now</button></div>
  </div>
  <p class="t-note"><b>This is a data screen for the sandbox, not investment advice.</b> Signals like these have historically tilted the odds slightly, not guaranteed gains, and a list of 10 stocks can easily trail the S&amp;P 500. The track record below checks every past list against real prices so you can see whether the screen is actually working.</p>
  <div id="tBody"></div>
  <div class="t-grid">
    <section class="card"><h2>Track record</h2><div id="tTrack"><p class="t-empty">Loading…</p></div></section>
    <section class="card"><h2>Which signals have paid off</h2><div id="tCats"><p class="t-empty">Loading…</p></div></section>
  </div>`;
  $('tRefresh').onclick = refresh;
  $('tBody').addEventListener('click', e => {
    const a = e.target.closest('[data-trade],[data-research]'); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    if (a.dataset.trade) { location.hash = 'trade'; window.sandboxSelect?.(a.dataset.trade, a.dataset.name); scrollTo({ top: 0 }); }
    else location.hash = 'research/' + encodeURIComponent(a.dataset.research);
  });
  built = true;
}

function render() {
  const st = data;
  if (!st?.current) {
    const p = st?.progress;
    $('tBody').innerHTML = `<div class="t-prog">${p?.total ? `Scoring stocks… ${p.done} of ${p.total}` : esc(p?.stage || 'Building today’s list…')}<div class="t-bar"><i style="width:${p?.total ? Math.round(p.done / p.total * 100) : 5}%"></i></div><p style="margin:12px 0 0;font-size:13px">The first run takes about a minute. After that the list updates once each trading day.</p></div>`;
    $('tWhen').textContent = ''; return;
  }
  const c = st.current, max = Math.max(...c.top.map(r => r.score), 1);
  const when = new Date(c.builtAt);
  $('tWhen').textContent = st.building ? `Updating… ${st.progress?.done ?? 0}/${st.progress?.total ?? ''}` : `List for ${new Date(c.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · built ${when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} · ${c.scanned} stocks scanned`;
  $('tRefresh').disabled = st.building;
  if (!c.top.length) { $('tBody').innerHTML = '<p class="t-empty">No stock had at least two kinds of buy signal today.</p>'; return; }
  $('tBody').innerHTML = `<ol class="t-list">${c.top.map((r, i) => {
    const q = window.sandboxQuote?.(r.s), px = q?.p ?? r.price, ch = q?.p && q?.prev ? q.p / q.prev - 1 : r.change;
    return `<li class="t-row"><details${i === 0 ? ' open' : ''}><summary class="t-sum">
      <span class="t-rank">${i + 1}</span>
      <span class="t-name"><b>${esc(r.s)}</b><span>${esc(r.name)} · ${cap(r.cap)}</span></span>
      <span class="t-px">${usd(px)}<small class="${ch >= 0 ? 't-up' : 't-dn'}">${pct(ch, 2)}</small></span>
      <span class="t-score"><span>Signal score <b>${r.score}</b></span><span class="t-bar"><i style="width:${Math.round(r.score / max * 100)}%"></i></span></span>
      <span class="t-tags">${r.cats.map(t => `<span class="t-tag">${esc(t)}</span>`).join('')}</span>
      <span class="t-actions"><button type="button" class="primary" data-trade="${esc(r.s)}" data-name="${esc(r.name)}">Trade</button></span>
    </summary>
    <div class="t-body"><ul class="t-why">${r.reasons.map(x => `<li><span class="p ${x.pts > 0 ? 'up' : 'dn'}">${x.pts > 0 ? '+' : '−'}${Math.abs(x.pts)}</span><span><span class="c">${esc(x.cat)}</span>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.text)}</a>` : esc(x.text)}</span></li>`).join('')}</ul>
    <div class="t-links"><a data-research="${esc(r.s)}" href="#research/${esc(r.s)}">Open in Research: history, events and backtests →</a></div></div></details></li>`;
  }).join('')}</ol>
  ${c.runnersUp?.length ? `<h2 style="margin:22px 0 10px;font-size:18px">Also scoring well</h2><div class="t-runners">${c.runnersUp.map(r => `<a data-research="${esc(r.s)}" href="#research/${esc(r.s)}">${esc(r.s)}<span>${r.score}</span></a>`).join('')}</div>` : ''}`;
}

async function poll() {
  clearTimeout(timer);
  try { data = await (await fetch('/api/screener/top10')).json(); render(); } catch { $('tBody').innerHTML = '<p class="t-empty">Couldn’t reach the server.</p>'; }
  if (data?.building || !data?.current) timer = setTimeout(poll, 2000);
  else if (!$('top10View').hidden) timer = setTimeout(poll, 60000);
}
async function refresh() {
  $('tRefresh').disabled = true;
  const r = await fetch('/api/screener/top10', { method: 'POST' });
  if (r.status === 429) { $('tWhen').textContent = (await r.json()).error; $('tRefresh').disabled = false; return; }
  setTimeout(poll, 500);
}
async function track() {
  let t; try { t = await (await fetch('/api/screener/track')).json(); } catch { return; }
  if (!t.days?.length) {
    const msg = '<p class="t-empty">The first list was made today. Starting tomorrow, every daily list is checked against live prices here: how its 10 picks did on average compared with simply holding the S&amp;P 500.</p>';
    $('tTrack').innerHTML = msg; $('tCats').innerHTML = '<p class="t-empty">After a few days this shows which kinds of signal (insider buying, mergers, analysts…) were followed by gains, and how often.</p>'; return;
  }
  const beat = t.days.filter(d => d.avg != null && d.spy != null && d.avg > d.spy).length;
  $('tTrack').innerHTML = `<p class="t-empty" style="margin-bottom:8px">Lists that beat the S&amp;P 500 since their date: <b>${beat} of ${t.days.length}</b></p>
  <table class="t-tbl"><thead><tr><th>List date</th><th>Top 10 avg</th><th>S&amp;P 500</th><th>Best pick</th></tr></thead><tbody>${t.days.slice(0, 20).map(d => {
    const best = d.picks.slice().sort((a, b) => b.r - a.r)[0];
    return `<tr><td>${esc(d.date)}</td><td class="${d.avg >= 0 ? 't-up' : 't-dn'}">${pct(d.avg)}</td><td class="${d.spy >= 0 ? 't-up' : 't-dn'}">${pct(d.spy)}</td><td>${best ? `${esc(best.s)} ${pct(best.r)}` : '—'}</td></tr>`;
  }).join('')}</tbody></table>`;
  $('tCats').innerHTML = `<table class="t-tbl"><thead><tr><th>Signal</th><th>Picks</th><th>Avg since</th><th>Went up</th></tr></thead><tbody>${t.cats.sort((a, b) => b.avg - a.avg).map(c => `<tr><td>${esc(c.cat)}</td><td>${c.n}</td><td class="${c.avg >= 0 ? 't-up' : 't-dn'}">${pct(c.avg)}</td><td>${Math.round(c.hit * 100)}%</td></tr>`).join('')}</tbody></table>`;
}

window.top10Show = () => { if (!built) shell(); poll(); track(); };
})();
