// Live paper trading sandbox: a tiny dependency-free Node server.
// - Polls Yahoo Finance for live quotes every POLL_MS and streams them to browsers (Server-Sent Events)
// - Proxies price history, intraday charts and ticker search
// - Serves the front end from ./public
// Run: node server.js   (Node 18+)

const http = require('http');
const fs = require('fs');
const path = require('path');
const research = require('./research-api');
const screener = require('./screener');

const PORT = +process.env.PORT || 3000;
const POLL_MS = +process.env.POLL_MS || 3000;
const HOST = process.env.HOST || undefined;          // the Mac app sets 127.0.0.1
const STATE_FILE = process.env.STATE_FILE || null;   // the Mac app keeps the portfolio in a file
const VERSION = require('./package.json').version;

// When launched by the Mac app, exit if the app goes away.
if (process.env.PARENT_PID) setInterval(() => { try { process.kill(+process.env.PARENT_PID, 0); } catch { process.exit(0); } }, 3000);
const UA = 'Mozilla/5.0 (paper-trading-sandbox)';
const YF = 'https://query1.finance.yahoo.com';
const DEFAULTS = ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'BRK-B', 'JPM', 'V', 'WMT', 'COST', 'NFLX', 'AMD', 'PLTR', 'DIS', 'KO', 'XOM'];
const SYM = /^[A-Z0-9.\-^=]{1,15}$/;

// ---------- Yahoo helpers ----------
async function yf(url, timeout = 8000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`Yahoo ${r.status}`);
  return r.json();
}

const cache = new Map(); // key -> {t, v}
async function cached(key, ttl, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttl) return c.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return v;
}

function quoteFromMeta(m) {
  const reg = m.currentTradingPeriod?.regular;
  const now = Date.now() / 1000;
  return {
    s: m.symbol,
    name: m.shortName || m.longName || m.symbol,
    p: m.regularMarketPrice,
    prev: m.chartPreviousClose ?? m.previousClose,
    t: m.regularMarketTime,
    hi: m.regularMarketDayHigh, lo: m.regularMarketDayLow,
    cur: m.currency,
    open: !!(reg && now >= reg.start && now < reg.end),
  };
}

// ---------- live quote poller ----------
const quotes = new Map();   // symbol -> quote
const clients = new Set();  // {res, syms:Set}
const extra = new Map();    // symbol -> last requested ms (symbols beyond defaults)

function watched() {
  const s = new Set(DEFAULTS);
  for (const c of clients) for (const x of c.syms) s.add(x);
  const cutoff = Date.now() - 10 * 60e3;
  for (const [x, t] of extra) t > cutoff ? s.add(x) : extra.delete(x);
  return [...s];
}

async function fetchQuotes(syms) {
  const out = [];
  for (let i = 0; i < syms.length; i += 20) {
    const chunk = syms.slice(i, i + 20);
    try {
      const j = await yf(`${YF}/v7/finance/spark?symbols=${encodeURIComponent(chunk.join(','))}&range=1d&interval=1d&_=${Date.now()}`);
      for (const r of j.spark?.result || []) {
        const m = r.response?.[0]?.meta;
        if (m?.regularMarketPrice != null) out.push(quoteFromMeta(m));
      }
    } catch (e) { console.warn('quote fetch failed:', e.message); }
  }
  return out;
}

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const fresh = await fetchQuotes(watched());
    const changed = [];
    for (const q of fresh) {
      const old = quotes.get(q.s);
      if (old && q.t < old.t) continue; // stale CDN copy: keep the newer quote
      q.at = Date.now();
      quotes.set(q.s, q);
      if (!old || old.p !== q.p || old.t !== q.t || old.open !== q.open) changed.push(q);
    }
    if (changed.length) broadcast(changed);
  } finally { polling = false; }
}

function broadcast(list) {
  for (const c of clients) {
    const mine = list.filter(q => c.all || c.syms.has(q.s));
    if (mine.length) c.res.write(`event: quotes\ndata: ${JSON.stringify(mine)}\n\n`);
  }
}

setInterval(() => { if (clients.size) poll(); }, POLL_MS);
setInterval(() => { for (const c of clients) c.res.write(`: ping\n\n`); }, 20000);

// ---------- HTTP ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const PUB = path.join(__dirname, 'public');

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
const syms = v => [...new Set(String(v || '').toUpperCase().split(',').map(s => s.trim()).filter(s => SYM.test(s)))].slice(0, 60);

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      const c = { res, syms: new Set([...DEFAULTS, ...syms(u.searchParams.get('symbols'))]) };
      clients.add(c);
      const missing = [...c.syms].filter(s => !quotes.has(s));
      if (missing.length) await poll();
      const snap = [...c.syms].map(s => quotes.get(s)).filter(Boolean);
      res.write(`retry: 3000\nevent: quotes\ndata: ${JSON.stringify(snap)}\n\n`);
      req.on('close', () => clients.delete(c));
      return;
    }
    if (u.pathname === '/api/quotes') {
      const list = syms(u.searchParams.get('symbols'));
      const need = list.filter(s => !quotes.has(s) || Date.now() - quotes.get(s).at > POLL_MS);
      if (need.length) for (const q of await fetchQuotes(need)) { const o = quotes.get(q.s); if (o && q.t < o.t) continue; q.at = Date.now(); quotes.set(q.s, q); }
      for (const s of list) extra.set(s, Date.now());
      return send(res, 200, list.map(s => quotes.get(s)).filter(Boolean));
    }
    if (u.pathname === '/api/chart') {
      const [s] = syms(u.searchParams.get('symbol'));
      const range = ({ '1d': ['1d', '5m', 30e3], '5d': ['5d', '15m', 60e3], '1mo': ['1mo', '1d', 600e3], '1y': ['1y', '1d', 600e3], '5y': ['5y', '1wk', 3600e3] })[u.searchParams.get('range')] || ['1d', '5m', 30e3];
      if (!s) return send(res, 400, { error: 'bad symbol' });
      const data = await cached(`c:${s}:${range[0]}`, range[2], async () => {
        const j = await yf(`${YF}/v8/finance/chart/${encodeURIComponent(s)}?range=${range[0]}&interval=${range[1]}`);
        const r = j.chart?.result?.[0];
        if (!r) throw new Error('no data');
        const c = r.indicators.quote[0].close;
        const pts = (r.timestamp || []).map((t, i) => [t, c[i] == null ? null : +c[i].toFixed(4)]).filter(p => p[1] != null);
        return { quote: quoteFromMeta(r.meta), pts };
      });
      return send(res, 200, data);
    }
    if (u.pathname === '/api/history') {
      // daily closes since a unix time, for portfolio value history
      const list = syms(u.searchParams.get('symbols')).slice(0, 30);
      const from = Math.max(0, +u.searchParams.get('from') || 0);
      const out = {};
      await Promise.all(list.map(async s => {
        try {
          out[s] = await cached(`h:${s}:${Math.floor(from / 86400)}`, 600e3, async () => {
            const j = await yf(`${YF}/v8/finance/chart/${encodeURIComponent(s)}?period1=${from - 86400 * 7}&period2=${Math.floor(Date.now() / 1000)}&interval=1d`);
            const r = j.chart.result[0], c = r.indicators.quote[0].close;
            return (r.timestamp || []).map((t, i) => [t, c[i]]).filter(p => p[1] != null);
          });
        } catch { out[s] = []; }
      }));
      return send(res, 200, out);
    }
    if (u.pathname === '/api/search') {
      const q = String(u.searchParams.get('q') || '').slice(0, 40).trim();
      if (!q) return send(res, 200, []);
      const data = await cached(`s:${q.toLowerCase()}`, 3600e3, async () => {
        const j = await yf(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`);
        return (j.quotes || []).filter(x => ['EQUITY', 'ETF'].includes(x.quoteType) && SYM.test(x.symbol))
          .map(x => ({ s: x.symbol, name: x.shortname || x.longname || x.symbol, ex: x.exchDisp || '' }));
      });
      return send(res, 200, data);
    }
    if (u.pathname.startsWith('/api/screener/')) {
      return screener.handle(u, req, (code, body) => send(res, code, body)).catch(e => send(res, 502, { error: e.message }));
    }
    if (u.pathname.startsWith('/api/research/')) {
      return research(u, (code, body) => send(res, code, body), cached, v => syms(v)[0]);
    }
    if (u.pathname === '/healthz') return send(res, 200, { ok: true, version: VERSION, clients: clients.size, quotes: quotes.size });
    if (u.pathname === '/api/state') {
      if (!STATE_FILE) return send(res, 404, { error: 'no state file' });
      if (req.method === 'GET') {
        return fs.readFile(STATE_FILE, 'utf8', (err, txt) => send(res, 200, err ? 'null' : txt));
      }
      if (req.method === 'PUT') {
        let body = '';
        req.on('data', d => { body += d; if (body.length > 2e6) req.destroy(); });
        req.on('end', () => {
          try { JSON.parse(body); } catch { return send(res, 400, { error: 'bad json' }); }
          const tmp = STATE_FILE + '.tmp';
          fs.writeFile(tmp, body, err => err ? send(res, 500, { error: err.message }) : fs.rename(tmp, STATE_FILE, e2 => send(res, e2 ? 500 : 200, { ok: !e2 })));
        });
        return;
      }
      return send(res, 405, { error: 'method' });
    }

    // static files
    let f = path.normalize(path.join(PUB, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
    if (!f.startsWith(PUB)) return send(res, 403, 'forbidden', 'text/plain');
    fs.readFile(f, (err, buf) => {
      if (err) return send(res, 404, 'not found', 'text/plain');
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  } catch (e) {
    if (!res.headersSent) send(res, 502, { error: e.message });
    else res.end();
  }
});

if (process.env.SCREENER !== 'off') screener.start();
server.listen(PORT, HOST, () => console.log(`Paper trading sandbox v${VERSION} running at http://${HOST || 'localhost'}:${PORT}  (quotes every ${POLL_MS / 1000}s)`));
