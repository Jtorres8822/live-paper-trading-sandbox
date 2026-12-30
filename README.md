# Live paper trading sandbox

Trade real stocks and ETFs at live market prices with $1,000 of pretend money.

- Prices come from Yahoo Finance. The server polls every 3 seconds and pushes changes to every open browser (Server-Sent Events), so prices are about 5 seconds behind the market during US trading hours.
- Search any US stock or ETF, buy or sell by dollars or shares (fractional allowed), and watch your portfolio value, today's change and total gain/loss update live.
- Your portfolio chart is compared with putting the same $1,000 in the S&P 500 (SPY).
- Each visitor's sandbox is saved in their own browser (localStorage). No accounts, no real money.

### Research tab

Look up any index fund or stock (quick picks for SPY, VOO, VTI, QQQ, DIA, IWM, VXUS, VT, SCHD, BND, GLD):

- Full daily price history back to its first trading day, with 1M to All ranges, 50- and 200-day averages, a trend channel, log scale, a hover readout and drag-to-measure.
- A drop-from-the-high chart under the price, showing every dip and how long it lasted.
- 27 major world and market events (1987 to 2025) marked on the chart, with a table of how this fund actually moved afterwards: 1 month, 3 months, 1 year, worst fall, and time to recover.
- "Where it stands today": plain-language trend, golden/death cross, RSI momentum, distance from the high, volatility, and stretch from the long-term trend line.
- "When it looked like this before": how often it was higher 1 month, 3 months and 1 year after days with today's conditions, versus any random day.
- A rule tester (200-day trend, golden cross, RSI, buy-the-dip) against buy-and-hold with $1,000.
- Year-by-year returns, monthly seasonality, fund holdings and sectors or company fundamentals, analyst targets, earnings results, and the latest news.
- One click to trade it in the sandbox.

Everything is historical statistics, not predictions or advice.

No dependencies: just Node 18 or newer.

## Run on your computer

```
node server.js
```

Then open http://localhost:3000

Settings (optional environment variables): `PORT` (default 3000), `POLL_MS` (default 3000).

## Top 10 tab

A daily screen of about 200 US stocks: a core list of large companies, plus Yahoo's trending and most-active lists, plus every company named in a recent SEC 13D or merger filing. It scores them on public signals and lists the 10 with the most kinds of buy signal. Every point of a stock's score has a reason you can click through to:

| Signal | Source |
| --- | --- |
| Insider purchases of $500 or more (Form 4) and the net of insider buying vs selling | Yahoo Finance insider data |
| A new 5%+ stake by one investor (Schedule 13D) | SEC EDGAR full-text search |
| Merger agreements (8-K) and deal headlines | SEC EDGAR, Yahoo news |
| Analyst upgrades, downgrades and raised price targets (last 30 days) | Yahoo Finance |
| Earnings beats and misses | Yahoo Finance |
| Trend (50- and 200-day averages), 3-month momentum, overheated RSI | Daily prices |

Negative signals (downgrades, misses, lawsuits, heavy insider selling) subtract points. The list rebuilds automatically on the first visit after 6 am Eastern each trading day, or with **Refresh now**. Each day's list is saved, and the **Track record** compares every past list with the S&P 500 using live prices, broken down by signal type, so you can see which signals actually paid off. It's a data screen for the sandbox, not investment advice.

## Mac app

Download `Paper-Trading-Sandbox-mac.zip` from the latest release, unzip it, and drag **Paper Trading Sandbox** to Applications. Node and the server are bundled inside, so nothing else needs installing. Prices update live, and your portfolio is saved in `~/Library/Application Support/Paper Trading Sandbox/portfolio.json`.

The first time you open it, macOS will warn that the app is from an unidentified developer, because it isn't notarized by Apple. Right-click the app, choose **Open**, then **Open** again. You only need to do this once.

**Updates:** the **Update** button (in the tab bar and the toolbar), plus **Check for Updates…** (⌘U) in the app menu, checks this repository's latest GitHub release. It downloads `app-update.zip`, checks it against its SHA-256 file, swaps in the new code and restarts the price server. If the new version fails to start, the previous one is restored. Tick **Auto-update** to install new releases automatically; the app also checks at launch and every 6 hours.

Build it yourself (needs Xcode Command Line Tools and Node):

```
bash macos/build.sh          # → dist/Paper Trading Sandbox.app
bash macos/test-updater.sh   # updater tests against a local feed
```

Publish an update: bump `version` in `package.json`, then run `bash macos/release.sh`. Running apps pick it up from their Update button. If a release needs a new native shell, add a line `min-app: X.Y.Z` to the release notes and bump `macos/SHELL_VERSION`. Older apps will then offer to open the download page instead.

## Put it online so you can share a link (Render, free tier)

1. Put this folder in a GitHub repository.
2. Sign in at render.com, choose **New → Blueprint**, and pick the repository. `render.yaml` sets everything up.
3. Render gives you a link like `https://live-paper-trading-sandbox.onrender.com` to share.

Free Render apps go to sleep after about 15 minutes without visitors and take up to a minute to wake on the next visit. A paid instance stays awake.

Any host that runs a long-lived Node process works too (Railway, Fly.io, a VPS). Serverless hosts such as Vercel or Netlify functions are a poor fit, because the live price stream needs a connection that stays open.

## Notes

- Yahoo Finance's public endpoints are unofficial and free, with no API key, but they can change or rate-limit without notice. For a production app, swap `fetchQuotes` in `server.js` for a licensed feed such as Finnhub, Polygon or Alpaca.
- Pretend money only. Not investment advice.
