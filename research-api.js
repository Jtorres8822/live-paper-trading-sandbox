// Research endpoints: full price history, fund/company profile, news.
// All data from Yahoo Finance's public (unofficial) endpoints.

const UA = 'Mozilla/5.0';
const Q1 = 'https://query1.finance.yahoo.com';
const Q2 = 'https://query2.finance.yahoo.com';

// Yahoo's profile endpoint needs a session cookie + "crumb" token.
let session = null; // {cookie, crumb, t}
async function getSession(force) {
  if (!force && session && Date.now() - session.t < 6 * 3600e3) return session;
  const r = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  const cookie = (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  const c = await fetch(`${Q2}/v1/test/getcrumb`, { headers: { 'User-Agent': UA, Cookie: cookie }, signal: AbortSignal.timeout(8000) });
  const crumb = (await c.text()).trim();
  if (!c.ok || !crumb || crumb.includes(' ')) throw new Error('Could not get Yahoo session');
  session = { cookie, crumb, t: Date.now() };
  return session;
}

async function quoteSummary(sym, modules) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const s = await getSession(attempt > 0);
    const r = await fetch(`${Q2}/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=${modules.join(',')}&crumb=${encodeURIComponent(s.crumb)}`,
      { headers: { 'User-Agent': UA, Cookie: s.cookie }, signal: AbortSignal.timeout(10000) });
    if (r.status === 401 || r.status === 403) continue;
    const j = await r.json();
    if (j.quoteSummary?.result?.[0]) return j.quoteSummary.result[0];
    throw new Error(j.quoteSummary?.error?.description || 'No profile data');
  }
  throw new Error('Yahoo refused the profile request');
}

// unwrap Yahoo {raw, fmt} values
const raw = v => v && typeof v === 'object' && 'raw' in v ? v.raw : (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0 ? null : v);
function flat(o) {
  if (!o || typeof o !== 'object') return o;
  if (Array.isArray(o)) return o.map(flat);
  if ('raw' in o) return o.raw;
  const out = {};
  for (const [k, v] of Object.entries(o)) { const f = flat(v); if (f != null && !(typeof f === 'object' && !Array.isArray(f) && !Object.keys(f).length)) out[k] = f; }
  return out;
}

async function history(sym) {
  const now = Math.floor(Date.now() / 1000);
  const r = await fetch(`${Q1}/v8/finance/chart/${encodeURIComponent(sym)}?period1=-2208988800&period2=${now}&interval=1d&events=div%7Csplit&includeAdjustedClose=true`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Yahoo ${r.status}`);
  const j = await r.json();
  const res = j.chart?.result?.[0];
  if (!res?.timestamp) throw new Error(j.chart?.error?.description || 'No history for that symbol');
  const q = res.indicators.quote[0], adj = res.indicators.adjclose?.[0]?.adjclose || q.close;
  const t = [], c = [], a = [], v = [];
  res.timestamp.forEach((ts, i) => {
    if (q.close[i] == null || adj[i] == null) return;
    t.push(ts); c.push(+q.close[i].toFixed(4)); a.push(+adj[i].toFixed(4)); v.push(q.volume[i] || 0);
  });
  const ev = res.events || {};
  const m = res.meta;
  return {
    symbol: m.symbol, name: m.longName || m.shortName || m.symbol, type: m.instrumentType, currency: m.currency,
    exchange: m.fullExchangeName, price: m.regularMarketPrice, hi52: m.fiftyTwoWeekHigh, lo52: m.fiftyTwoWeekLow,
    t, c, a, v,
    dividends: Object.values(ev.dividends || {}).map(d => [d.date, d.amount]).sort((x, y) => x[0] - y[0]),
    splits: Object.values(ev.splits || {}).map(s => [s.date, s.splitRatio]).sort((x, y) => x[0] - y[0]),
  };
}

async function profile(sym) {
  const s = flat(await quoteSummary(sym, ['price', 'summaryDetail', 'defaultKeyStatistics', 'fundProfile', 'topHoldings', 'assetProfile', 'financialData', 'recommendationTrend', 'calendarEvents', 'earningsHistory']));
  const p = s.price || {}, sd = s.summaryDetail || {}, ks = s.defaultKeyStatistics || {}, fp = s.fundProfile || {}, th = s.topHoldings || {}, ap = s.assetProfile || {}, fd = s.financialData || {};
  const sectors = (th.sectorWeightings || []).map(o => Object.entries(o)[0]).filter(([, w]) => w > 0).sort((x, y) => y[1] - x[1]);
  return {
    kind: p.quoteType, name: p.longName || p.shortName,
    marketCap: p.marketCap ?? sd.marketCap, totalAssets: sd.totalAssets ?? ks.totalAssets,
    yield: sd.yield ?? sd.dividendYield ?? sd.trailingAnnualDividendYield, pe: sd.trailingPE, fwdPe: sd.forwardPE, beta: sd.beta ?? ks.beta3Year ?? ks.beta,
    expense: fp.feesExpensesInvestment?.annualReportExpenseRatio ?? sd.expenseRatio, category: fp.categoryName ?? ks.category, family: fp.family,
    inception: ks.fundInceptionDate, ytd: ks.ytdReturn, threeYr: ks.threeYearAverageReturn, fiveYr: ks.fiveYearAverageReturn,
    holdings: (th.holdings || []).slice(0, 10).map(h => ({ s: h.symbol, name: h.holdingName, w: h.holdingPercent })),
    sectors: sectors.slice(0, 11),
    stockPct: th.stockPosition, bondPct: th.bondPosition, cashPct: th.cashPosition,
    sector: ap.sector, industry: ap.industry, employees: ap.fullTimeEmployees, country: ap.country, website: ap.website,
    summary: ap.longBusinessSummary,
    revenueGrowth: fd.revenueGrowth, earningsGrowth: fd.earningsGrowth, profitMargin: fd.profitMargins, debtToEquity: fd.debtToEquity,
    targetMean: fd.targetMeanPrice, targetHigh: fd.targetHighPrice, targetLow: fd.targetLowPrice, analysts: fd.numberOfAnalystOpinions, rec: fd.recommendationKey,
    recTrend: (s.recommendationTrend?.trend || [])[0] || null,
    nextEarnings: s.calendarEvents?.earnings?.earningsDate?.[0] ?? null,
    earnings: (s.earningsHistory?.history || []).map(e => ({ q: e.quarter, est: e.epsEstimate, act: e.epsActual, surprise: e.surprisePercent })),
  };
}

async function news(sym) {
  const r = await fetch(`${Q2}/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=0&newsCount=15`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  return (j.news || []).filter(n => /^https:\/\//.test(n.link || '')).map(n => ({ t: n.providerPublishTime, title: n.title, pub: n.publisher, link: n.link, related: (n.relatedTickers || []).slice(0, 6) }));
}

module.exports = async function research(u, send, cached, symOf) {
  const sym = symOf(u.searchParams.get('symbol'));
  if (!sym) return send(400, { error: 'Enter a ticker symbol' });
  const kind = u.pathname.split('/').pop();
  try {
    if (kind === 'history') return send(200, await cached(`rh:${sym}`, 3600e3, () => history(sym)));
    if (kind === 'profile') return send(200, await cached(`rp:${sym}`, 6 * 3600e3, () => profile(sym)));
    if (kind === 'news') return send(200, await cached(`rn:${sym}`, 300e3, () => news(sym)));
    return send(404, { error: 'unknown' });
  } catch (e) {
    return send(502, { error: e.message });
  }
};

module.exports.quoteSummary = quoteSummary;
module.exports.flat = flat;
