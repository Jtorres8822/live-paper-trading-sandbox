// Daily "Top 10 to watch" screener.
// Scores stocks on public signals: insider purchases, large single-investor stakes (SEC 13D),
// merger filings and news, analyst upgrades, earnings surprises, trend/momentum and headlines.
// Every point comes with a plain-language reason. Results and a daily history are saved to DATA_DIR.

const fs = require('fs');
const path = require('path');
const { quoteSummary } = require('./research-api');

const UA = 'Mozilla/5.0';
const SEC_UA = 'PaperTradingSandbox/1.1';
const DAY = 86400;
const DATA_DIR = process.env.DATA_DIR || (process.env.STATE_FILE ? path.dirname(process.env.STATE_FILE) : path.join(__dirname, 'data'));
const FILE = path.join(DATA_DIR, 'screener.json');
const HIST = path.join(DATA_DIR, 'screener-history.json');

// Core universe: large, liquid US companies across sectors.
const CORE = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'BRK-B', 'AVGO', 'LLY', 'JPM', 'V', 'MA', 'UNH', 'XOM', 'COST', 'WMT', 'HD', 'PG', 'JNJ',
  'NFLX', 'ORCL', 'CRM', 'AMD', 'ADBE', 'INTC', 'QCOM', 'TXN', 'MU', 'AMAT', 'PANW', 'CRWD', 'NOW', 'SHOP', 'UBER', 'ABNB', 'PLTR', 'SNOW', 'COIN', 'SQ',
  'BAC', 'WFC', 'GS', 'MS', 'C', 'SCHW', 'AXP', 'BLK', 'PYPL', 'SOFI', 'KO', 'PEP', 'MCD', 'SBUX', 'NKE', 'DIS', 'CMCSA', 'T', 'VZ', 'TMUS',
  'PFE', 'MRK', 'ABBV', 'BMY', 'AMGN', 'GILD', 'MRNA', 'ISRG', 'TMO', 'CVS', 'BA', 'CAT', 'DE', 'GE', 'LMT', 'RTX', 'HON', 'UPS', 'F', 'GM', 'CVX', 'COP', 'OXY', 'NEE', 'RIVN', 'DAL', 'HOOD', 'RBLX', 'ARM', 'SMCI'];

let current = null, running = null, progress = null;

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, headers = {}, timeout = 12000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`${r.status} ${url.slice(0, 60)}`);
  return r.json();
}
const raw = v => v && typeof v === 'object' && 'raw' in v ? v.raw : v;
const money = n => n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`;
const dateStr = t => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const etDate = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const tidy = s => String(s || '').replace(/\s+/g, ' ').trim();
const titleCase = s => tidy(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

// ---------- SEC EDGAR full-text search ----------
async function secSearch(params, days) {
  const end = new Date(), start = new Date(Date.now() - days * DAY * 1000);
  const f = d => d.toISOString().slice(0, 10);
  const url = `https://efts.sec.gov/LATEST/search-index?${params}&dateRange=custom&startdt=${f(start)}&enddt=${f(end)}`;
  try {
    const j = await getJSON(url, { 'User-Agent': SEC_UA });
    return (j.hits?.hits || []).map(h => h._source);
  } catch { return []; }
}
// "Company Name  (TICK, TICK-W)  (CIK 000…)" → {name, tickers}
function parseName(s) {
  const m = /^(.*?)\s+\(([A-Z0-9.\-, ]+)\)\s+\(CIK/.exec(s || '');
  return m ? { name: tidy(m[1]), tickers: m[2].split(',').map(x => x.trim()).filter(Boolean) } : { name: tidy(String(s).replace(/\(CIK.*$/, '')), tickers: [] };
}
async function secSignals() {
  const out = {}; // ticker -> [{kind, date, text, url}]
  const add = (t, e) => (out[t] ||= []).push(e);
  const link = s => s.adsh && s.ciks?.[0] ? `https://www.sec.gov/Archives/edgar/data/${+s.ciks[0]}/${s.adsh.replace(/-/g, '')}/${s.adsh}-index.htm` : null;
  const [d13, m8k] = await Promise.all([
    secSearch('forms=SCHEDULE%2013D', 30),
    secSearch('forms=8-K&q=%22agreement%20and%20plan%20of%20merger%22', 30),
  ]);
  for (const s of d13) {
    const names = (s.display_names || []).map(parseName);
    const issuer = names.find(n => n.tickers.length), filer = names.find(n => !n.tickers.length) || names[1];
    if (!issuer) continue;
    const amend = /\/A$/.test(s.form || s.file_type || '');
    add(issuer.tickers[0], { kind: amend ? '13D/A' : '13D', date: s.file_date, filer: filer ? titleCase(filer.name) : 'An investor', url: link(s) });
  }
  for (const s of m8k) {
    for (const n of (s.display_names || []).map(parseName)) if (n.tickers.length) add(n.tickers[0], { kind: 'merger8k', date: s.file_date, url: link(s) });
  }
  return out;
}

// ---------- Yahoo lists ----------
async function yahooLists() {
  const syms = new Set();
  try { (await getJSON('https://query1.finance.yahoo.com/v1/finance/trending/US?count=30')).finance.result[0].quotes.forEach(q => syms.add(q.symbol)); } catch {}
  for (const id of ['most_actives', 'day_gainers', 'undervalued_growth_stocks', 'growth_technology_stocks']) {
    try { (await getJSON(`https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds=${id}&count=25`)).finance.result[0].quotes.forEach(q => syms.add(q.symbol)); } catch {}
  }
  return [...syms].filter(s => /^[A-Z][A-Z0-9.\-]{0,6}$/.test(s));
}

// ---------- per-stock analysis ----------
const MERGER = /\b(merger|merges? with|to acquire|acquires|acquired by|acquisition of|buyout|takeover|take-private|go(es|ing)? private|tender offer|agrees? to (buy|sell)|deal to (buy|acquire)|in talks to (buy|acquire|merge)|bid for)\b/i;
const STAKE = /\b(acquires?|buys?|bought)\b.{0,30}\b(shares|stake)\b/i;
const GOOD = /\b(record|beats?|raises? (guidance|outlook|forecast)|upgrade[sd]?|approval|approved|wins? (contract|deal)|partnership|surges?|soars?|buyback|repurchase|all-time high)\b/i;
const BAD = /\b(lawsuit|sued|probe|investigation|downgrade[sd]?|miss(es|ed)?|cuts? (guidance|outlook|forecast)|recall|bankruptcy|plunges?|tumbles?|fraud|layoffs?|delist)\b/i;

async function analyze(sym, sec) {
  const now = Date.now() / 1000;
  const [qs, chart, news] = await Promise.all([
    quoteSummary(sym, ['price', 'summaryDetail', 'financialData', 'insiderTransactions', 'netSharePurchaseActivity', 'upgradeDowngradeHistory', 'earningsHistory']),
    getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1y&interval=1d`).catch(() => null),
    getJSON(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=0&newsCount=10`).catch(() => null),
  ]);
  const p = qs.price || {}, fd = qs.financialData || {};
  const price = raw(p.regularMarketPrice), cap = raw(p.marketCap), type = p.quoteType;
  if (type !== 'EQUITY' || !(price >= 5) || !(cap >= 3e8)) return null;
  const R = [], add = (cat, pts, text, url) => R.push({ cat, pts, text, ...(url ? { url } : {}) });
  const cr = chart?.chart?.result?.[0], ts = cr?.timestamp || [], cl = cr?.indicators?.quote?.[0]?.close || [];
  const sinceBuy = t => {
    const i = ts.findIndex(x => x >= t); if (i < 0 || cl[i] == null) return '';
    const ch = price / cl[i] - 1; return ` The stock is ${ch >= 0 ? 'up' : 'down'} ${Math.abs(ch * 100).toFixed(0)}% since.`;
  };

  // 1. Insider purchases (Form 4) of $500+
  const tx = (qs.insiderTransactions?.transactions || []).filter(t => raw(t.startDate) > now - 90 * DAY);
  const buys = tx.filter(t => /^purchase/i.test(t.transactionText || '') && raw(t.value) >= 500);
  if (buys.length) {
    const total = buys.reduce((s, t) => s + raw(t.value), 0), big = buys.reduce((a, b) => raw(b.value) > raw(a.value) ? b : a);
    const pts = total >= 1e6 ? 22 : total >= 1e5 ? 15 : 10;
    add('Insider buying', pts, `${buys.length} insider purchase${buys.length > 1 ? 's' : ''} worth ${money(total)} in 90 days. Largest: ${titleCase(big.filerName)} (${/unknown/i.test(big.filerRelation || '') || !big.filerRelation ? 'large shareholder' : tidy(big.filerRelation)}) bought ${money(raw(big.value))} on ${dateStr(raw(big.startDate))}.${sinceBuy(raw(big.startDate))}`);
  }
  const sells = tx.filter(t => /^sale/i.test(t.transactionText || '')).reduce((s, t) => s + (raw(t.value) || 0), 0);
  const np = qs.netSharePurchaseActivity || {};
  if (raw(np.buyInfoCount) > raw(np.sellInfoCount) && raw(np.netInfoShares) > 0) add('Insider buying', 4, `More insider buys than sells over 6 months (${raw(np.buyInfoCount)} vs ${raw(np.sellInfoCount)}).`);
  if (sells > 5e6 && !buys.length) add('Insider buying', -4, `Insiders sold ${money(sells)} in 90 days with no purchases (often routine, but worth knowing).`);
  if (raw(np.netInstBuyingPercent) > 0.02) add('Big investors', 5, `Institutions increased their holdings by ${(raw(np.netInstBuyingPercent) * 100).toFixed(1)}% last quarter.`);

  // 2. Large single-investor stakes (13D) and 3. merger filings
  for (const e of sec[sym] || []) {
    if (e.kind === '13D') add('Big investors', 15, `${e.filer} disclosed a new 5%+ stake (Schedule 13D) on ${e.date}. Activists often push for changes or a sale.`, e.url);
    else if (e.kind === '13D/A') add('Big investors', 4, `${e.filer} updated its 5%+ stake filing (13D/A) on ${e.date}.`, e.url);
    else if (e.kind === 'merger8k') add('Merger', 12, `Filed a merger agreement with the SEC on ${e.date}. If it is being bought, its price usually moves close to the deal price and then stalls.`, e.url);
  }
  const items = (news?.news || []).filter(n => n.providerPublishTime > now - 14 * DAY && /^https:\/\//.test(n.link || ''));
  const mn = items.find(n => MERGER.test(n.title) && !STAKE.test(n.title) && !/\b(to buy|buy now)\?/i.test(n.title));
  const sn = items.find(n => STAKE.test(n.title));
  if (sn) add('Big investors', 5, `Stake news: "${tidy(sn.title)}" (${sn.publisher}, ${dateStr(sn.providerPublishTime)}).`, sn.link);
  if (mn) add('Merger', 8, `Deal news: "${tidy(mn.title)}" (${mn.publisher}, ${dateStr(mn.providerPublishTime)}).`, mn.link);
  let good = 0, bad = 0;
  for (const n of items) {
    if (n === mn || n === sn) continue;
    if (GOOD.test(n.title) && good < 2) { good++; add('News', 3, `Positive headline: "${tidy(n.title)}" (${n.publisher}).`, n.link); }
    else if (BAD.test(n.title) && bad < 2) { bad++; add('News', -5, `Negative headline: "${tidy(n.title)}" (${n.publisher}).`, n.link); }
  }

  // 4. Analysts
  const ud = (qs.upgradeDowngradeHistory?.history || []).filter(h => h.epochGradeDate > now - 30 * DAY);
  const ups = ud.filter(h => h.action === 'up'), downs = ud.filter(h => h.action === 'down');
  const raised = ud.filter(h => h.currentPriceTarget > 0 && h.priorPriceTarget > 0 && h.currentPriceTarget > h.priorPriceTarget);
  if (ups.length) add('Analysts', Math.min(16, ups.length * 8), `${ups.length} analyst upgrade${ups.length > 1 ? 's' : ''} in 30 days (${ups.slice(0, 3).map(h => `${h.firm}: ${h.fromGrade || '?'} → ${h.toGrade}`).join('; ')}).`);
  if (downs.length) add('Analysts', -Math.min(16, downs.length * 8), `${downs.length} analyst downgrade${downs.length > 1 ? 's' : ''} in 30 days (${downs.slice(0, 2).map(h => `${h.firm}: ${h.fromGrade} → ${h.toGrade}`).join('; ')}).`);
  if (raised.length >= 2) add('Analysts', 5, `${raised.length} analysts raised their price targets in 30 days.`);
  const tgt = raw(fd.targetMeanPrice), nA = raw(fd.numberOfAnalystOpinions);
  if (tgt && nA >= 5 && tgt / price - 1 > 0.15) add('Analysts', 6, `Average analyst target ${money(tgt).replace('$', '$')} is ${Math.round((tgt / price - 1) * 100)}% above today's price (${nA} analysts).`);

  // 5. Earnings surprises
  const eh = (qs.earningsHistory?.history || []).filter(e => raw(e.surprisePercent) != null);
  const lastE = eh.at(-1);
  if (lastE && raw(lastE.surprisePercent) > 0.05) add('Earnings', 6, `Beat earnings estimates by ${Math.round(raw(lastE.surprisePercent) * 100)}% last quarter.`);
  if (eh.length >= 4 && eh.slice(-4).every(e => raw(e.surprisePercent) > 0)) add('Earnings', 4, 'Beat estimates 4 quarters in a row.');
  if (lastE && raw(lastE.surprisePercent) < -0.05) add('Earnings', -5, `Missed earnings estimates by ${Math.round(-raw(lastE.surprisePercent) * 100)}% last quarter.`);

  // 6. Trend and momentum
  let mom = null;
  const r = chart?.chart?.result?.[0];
  if (r?.timestamp?.length > 60) {
    const c = r.indicators.quote[0].close.filter(x => x != null), n = c.length, last = c[n - 1];
    const avg = k => n >= k ? c.slice(n - k).reduce((s, x) => s + x, 0) / k : null;
    const m50 = avg(50), m200 = avg(200), r3 = last / c[Math.max(0, n - 64)] - 1, hi = Math.max(...c);
    let g = 0, l = 0; for (let i = n - 14; i < n; i++) { const d = c[i] - c[i - 1]; d > 0 ? g += d : l -= d; }
    const rsi = l ? 100 - 100 / (1 + g / l) : 100;
    mom = { r3, rsi, fromHigh: last / hi - 1 };
    if (m50 && m200 && last > m50 && m50 > m200) add('Momentum', 8, `Uptrend: price is above its 50-day average, which is above its 200-day average.`);
    else if (m200 && last < m200) add('Momentum', -6, `Below its 200-day average, so the long-term trend is down.`);
    if (r3 > 0.05) add('Momentum', Math.min(10, Math.round(r3 * 30)), `Up ${Math.round(r3 * 100)}% over the past 3 months.`);
    if (rsi > 75) add('Momentum', -5, `Momentum is overheated (RSI ${Math.round(rsi)}); sharp run-ups often pause.`);
  }

  const score = R.reduce((s, x) => s + x.pts, 0);
  const cats = [...new Set(R.filter(x => x.pts > 0).map(x => x.cat))];
  return { s: sym, name: p.longName || p.shortName || sym, price, cap, change: raw(p.regularMarketChangePercent), score, cats, reasons: R.sort((a, b) => b.pts - a.pts), mom };
}

// ---------- build ----------
async function build(reason) {
  if (running) return running;
  running = (async () => {
    const t0 = Date.now();
    progress = { stage: 'Reading SEC filings and market lists', done: 0, total: 0 };
    const [sec, lists] = await Promise.all([secSignals(), yahooLists()]);
    const secSyms = Object.keys(sec).filter(t => /^[A-Z][A-Z0-9.\-]{0,6}$/.test(t));
    const universe = [...new Set([...CORE, ...lists, ...secSyms])].slice(0, 220);
    progress = { stage: 'Scoring stocks', done: 0, total: universe.length };
    const results = [];
    let i = 0;
    const worker = async () => {
      while (i < universe.length) {
        const s = universe[i++];
        try { const a = await analyze(s, sec); if (a) results.push(a); } catch {}
        progress.done++;
        await sleep(150);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    results.sort((a, b) => b.score - a.score);
    const top = results.filter(r => r.cats.length >= 2 && r.score > 0).slice(0, 10);
    const spy = await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/SPY?range=1d&interval=1d').then(j => j.chart.result[0].meta.regularMarketPrice).catch(() => null);
    current = { date: etDate(), builtAt: Date.now(), seconds: Math.round((Date.now() - t0) / 1000), scanned: results.length, universe: universe.length, reason, spy, top, runnersUp: results.filter(r => !top.includes(r)).slice(0, 15).map(r => ({ s: r.s, name: r.name, score: r.score, cats: r.cats, price: r.price })) };
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(current));
    // daily history for the track record (one entry per ET date)
    const hist = readHist().filter(h => h.date !== current.date);
    hist.push({ date: current.date, spy, picks: top.map(r => ({ s: r.s, price: r.price, score: r.score, cats: r.cats })) });
    fs.writeFileSync(HIST, JSON.stringify(hist.slice(-400)));
    progress = null;
    return current;
  })().finally(() => { running = null; });
  return running;
}
function readHist() { try { return JSON.parse(fs.readFileSync(HIST, 'utf8')); } catch { return []; } }

function load() { try { current = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {} }
function stale() {
  if (!current) return true;
  const etHour = +new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
  return current.date !== etDate() && etHour >= 6; // new trading day (from 6am ET)
}
function start() {
  load();
  const tick = () => { if (stale()) build('daily').catch(e => console.warn('screener failed:', e.message)); };
  setTimeout(tick, 5000);
  setInterval(tick, 30 * 60e3);
}

// Track record: how each past list has done since its date, using live prices.
async function track() {
  const hist = readHist().filter(h => h.picks.length && h.date !== etDate());
  if (!hist.length) return { days: [] };
  const syms = [...new Set(hist.flatMap(h => h.picks.map(p => p.s)).concat('SPY'))];
  const px = {};
  for (let k = 0; k < syms.length; k += 20) {
    try {
      const j = await getJSON(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${encodeURIComponent(syms.slice(k, k + 20).join(','))}&range=1d&interval=1d`);
      for (const r of j.spark?.result || []) px[r.symbol] = r.response?.[0]?.meta?.regularMarketPrice;
    } catch {}
  }
  const byCat = {};
  const days = hist.slice(-60).reverse().map(h => {
    const rets = h.picks.filter(p => px[p.s] && p.price).map(p => { const r = px[p.s] / p.price - 1; for (const c of p.cats || []) (byCat[c] ||= []).push(r); return { s: p.s, r }; });
    const avg = rets.length ? rets.reduce((s, x) => s + x.r, 0) / rets.length : null;
    return { date: h.date, avg, spy: h.spy && px.SPY ? px.SPY / h.spy - 1 : null, picks: rets };
  });
  const cats = Object.entries(byCat).map(([c, a]) => ({ cat: c, n: a.length, avg: a.reduce((s, x) => s + x, 0) / a.length, hit: a.filter(x => x > 0).length / a.length }));
  return { days, cats };
}

async function handle(u, req, send) {
  const kind = u.pathname.split('/').pop();
  if (kind === 'top10') {
    if (req.method === 'POST') {
      if (current && Date.now() - current.builtAt < 15 * 60e3 && !running) return send(429, { error: 'The list was refreshed less than 15 minutes ago.' });
      build('manual').catch(() => {});
      return send(202, { started: true });
    }
    if (!current && !running) build('first run').catch(() => {});
    return send(200, { current, building: !!running, progress });
  }
  if (kind === 'track') return send(200, await track());
  return send(404, { error: 'unknown' });
}

module.exports = { start, handle, build };
