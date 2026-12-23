# System Architecture & Cost Analysis

> **Project**: Chartink Backtest Target/Stoploss Analyzer  
> **Primary Architecture**: **Firebase Hosting (Spark Plan, $0/month, no credit card)** on the user's **existing custom domain** + **Daily GitHub Actions EOD Data Pipeline (`yfinance`)** — zero serverless functions  
> **Related Docs**: [README](../README.md) · [Specification](./SPECIFICATION.md) · [Implementation Plan](./IMPLEMENTATION_PLAN.md) · [User Guide](./USER_GUIDE.md)

---

## 1. Recommended Primary Architecture ($0/month, Zero Backend)

By pre-building compact static EOD JSON files once per trading day in **GitHub Actions** and deploying them alongside the React SPA on **Firebase Hosting (Spark Plan)**, we eliminate runtime proxies, serverless cold starts, CORS headaches, and live Yahoo Finance `429` throttling completely—at **$0/month with no credit card required**.

### Architecture Overview

```mermaid
flowchart LR
    Cron[GitHub Actions Cron<br/>Mon-Fri 16:30 IST] --> Py[fetch_ohlc.py<br/>DataProvider / yfinance]
    Py --> Build[Static Dist + data/<br/>~2,100 NSE JSONs]
    Build -->|firebase deploy| CDN[Firebase Hosting CDN<br/>Spark $0 + Custom Domain]

    User([Non-Tech User]) --> UI[React + Vite SPA<br/>Client CSV / XLSX Parse]
    CDN -->|manifest.json +<br/>Brotli OHLC JSON| UI
    UI <--> IDB[(L1: IndexedDB<br/>Browser Cache)]
    UI --> Engine[TS Backtest Engine<br/>Recalc <10ms]
    Engine --> Export[Client Export<br/>CSV & 4-Sheet Excel]
```

### Why This Architecture Wins

| Design Choice | Concrete Benefit |
|---|---|
| **Zero serverless functions** | Nothing to scale, no function cold starts, no execution timeouts, and stays strictly inside Firebase's **$0 Spark Plan** (no credit card). |
| **Same custom domain for SPA + `/data/`** | Zero CORS configuration, free automatic Google-managed SSL on your existing domain, and single-connection **HTTP/2 multiplexing** for fast parallel downloads. |
| **Zero Yahoo Finance risk at user runtime** | End users never trigger Yahoo API calls. Even if 100 traders run backtests simultaneously, every request hits Firebase's global static CDN in **< 1 second**. |
| **Client-side CSV parsing & backtest engine** | Recalculating 1,000 trades when changing Target % or Stoploss % takes **< 10 ms** locally with **0 bytes** of extra network traffic. |
| **Privacy by default** | The user's Chartink CSV never leaves their browser; not even stock lists are sent to a custom API server. |
| **Modular `DataProvider` pipeline** | `scripts/fetch_ohlc.py` abstracts Yahoo Finance behind a single provider class so switching to NSE Bhavcopy or a free broker API later requires editing one Python module. |

---

## 2. End-to-End Data Flow Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant App as React App (Browser)
    participant IDB as L1 IndexedDB
    participant CDN as Firebase Hosting CDN
    participant GHA as GitHub Actions (Daily 16:30 IST)

    Note over GHA,CDN: Background Post-Market Pipeline (Mon-Fri)
    GHA->>CDN: Deploy React dist/ + data/manifest.json + data/ohlc/*.json

    Note over U,CDN: Interactive User Session (<1s load, 0 backend calls)
    U->>App: Drop Chartink CSV / XLSX
    App->>CDN: GET /data/manifest.json (~7 KB Brotli)
    CDN-->>App: lastTradingDate, aliases, symbol index
    App->>App: Parse rows, normalize symbols, show date preview
    U->>App: Click "Analyze" (Target 5%, SL 5%)
    App->>IDB: Check cached symbols matching lastTradingDate
    IDB-->>App: Return up-to-date local hits (0 bytes transferred)
    opt Uncached or stale symbols
        App->>CDN: Parallel HTTP/2 GET /data/ohlc/{SLUG}.json?v={date}
        CDN-->>App: Compact Brotli OHLC JSON (~4.5 KB each)
        App->>IDB: Persist candles locally
    end
    App->>App: Run TS backtest engine (<10ms)
    App-->>U: Interactive Dashboard + 4-Sheet Excel / CSV Export
    U->>App: Change Target to 10%, SL to 3%
    App->>App: Re-run engine locally (<10ms, 0 network calls)
```

---

## 3. Daily GitHub Actions EOD Pipeline Design

### 3.1 Schedule & Refresh Strategy
- **Triggers**:
  - `schedule`: `cron: '0 11 * * 1-5'` (**16:30 IST Monday–Friday**, 1 hour after NSE's 15:30 IST close so Yahoo EOD bars have settled).
  - `workflow_dispatch`: Manual one-click run anytime (e.g., after a special Saturday Muhurat trading session or alias update).
- **Universe**: Active NSE equity list (~2,100 stocks sourced from NSE `EQUITY_L.csv` + canonical targets in `nseAliases.json`).
- **Incremental Updates (Gentle on Yahoo Finance)**:
  - Persist the previous day's `data/ohlc/` dataset in a dedicated orphan Git branch (`ohlc-data`) or GitHub Actions cache.
  - On normal weekdays, `fetch_ohlc.py` downloads only the **last 7 trading days** (`period="7d"`, `auto_adjust=False`, `actions=True`) in throttled chunks of 50 symbols and merges new candles into existing JSONs.
  - **Automatic Split Protection**: Whenever `actions` reports a non-zero `Stock Splits` event on any ticker—or when a newly listed ticker has no prior JSON—the script automatically performs a **full 5-year re-fetch** for just that ticker so all historical OHLC bars stay 100% uniformly split-adjusted.
  - Full run time: **~2–4 minutes/day** (~60–90 min/month out of GitHub Actions' 2,000 free minutes/month on private repos, or unlimited on public repos).

### 3.2 Clean Firebase Hosting Deploys & Version Retention
- Every `firebase deploy --only hosting` publishes the React `dist/` + `data/` atomically.
- **Important Storage Hygiene Gotcha**: Firebase Hosting retains previous release versions by default, and **all retained versions count toward Spark's 10 GB storage cap**. With ~30 MB per daily deploy, 365 unpruned deploys would eventually exceed 10 GB.
- **Fix**: Set **Release Retention** in Firebase Console → Hosting → Release History to keep only the **last 5 releases** (~150 MB total, < 1.5% of the 10 GB free quota).

---

## 4. Firebase Spark Quotas, Bandwidth Math & Zero-Cost Overflow

| Resource | Firebase Spark Free Quota | Expected Usage | Headroom |
|---|---|---|---|
| **Hosting Storage** | **10 GB** | ~30 MB active (~150 MB with 5 retained versions) | **> 98% free** |
| **Custom Domain + SSL** | Included ($0) | User's existing domain | Free auto-renewing Google SSL |
| **Daily Data Transfer** | **360 MB / day** (~10 GB / month) | **~1.0 MB** per cold 200-stock backtest | **~300–350+ cold runs / day** |
| **Repeat / Same-Day Runs** | Included | **0 bytes** for cached stocks (IndexedDB + `manifest.json`) | Effectively unlimited |

### Bandwidth Calculation Breakdown
- Compact 5-year NSE stock JSON (`[date, O, H, L, C]` tuples): **~15 KB raw** → **~4–5 KB Brotli-compressed** over Firebase CDN.
- Cold 200-stock upload: `~150 KB` React app + `~7 KB` `manifest.json` + `200 × 4.5 KB` OHLC files ≈ **~1.05 MB**.
- Second run on the same day (even with a different CSV sharing stocks, or testing 20 different Target/SL % combinations): **~7 KB** (`manifest.json` check only; 0 bytes for cached symbols).

### Zero-Cost Bandwidth Overflow Upgrade (If Traffic Outgrows 360 MB/day)
If the tool goes viral and daily traffic approaches Spark's 360 MB/day cap, you can offload `/data/` at **$0/month** without touching Firebase Hosting for the React UI—just change one build env variable (`VITE_DATA_BASE_URL`):

| Overflow Option | Cost | Transfer Limit | How It Connects |
|---|---|---|---|
| **jsDelivr CDN** (backed by public GitHub `ohlc-data` branch) | **$0 / month** | Unlimited fair-use CDN | Point `VITE_DATA_BASE_URL` to `https://cdn.jsdelivr.net/gh/<user>/<repo>@ohlc-data/data` |
| **GitHub Pages** (static data repo) | **$0 / month** | 100 GB / month soft limit | Serve `/data/ohlc/*.json` from GitHub Pages with CORS enabled |
| **Cloudflare R2** | **$0 / month** *(card on file)* | **$0 egress**, 10M reads/mo | Sync `data/` from GitHub Actions to R2 public bucket |
| **Firebase Blaze Plan** | Pay-as-you-go *(card required)* | 10 GB/mo free, then `$0.15/GB` | Keeps single-host simplicity if you prefer paying pennies at high scale |

---

## 5. Why Not Google Finance?

Google Finance is frequently considered for free NSE stock data, but it is **not viable** for a reliable public backtesting web application:

1. **No Public Historical OHLC API**: Google deprecated its official Finance API years ago and offers no supported REST endpoint for historical daily Open/High/Low/Close candles.
2. **`=GOOGLEFINANCE()` Is Locked to Google Sheets & Throttles Heavily**:
   - The `=GOOGLEFINANCE("NSE:RELIANCE", "all", ...)` formula only runs inside Google Sheets—it cannot be called directly from a React web app.
   - Even if bridged via Google Apps Script, requesting 5 years of daily OHLC across 100–300+ NSE tickers routinely hits rate limits, freezes sheets, or returns intermittent `#N/A` errors, and hits Apps Script's strict 6-minute execution / daily URLFetch caps.
3. **Web Scraping `google.com/finance` Breaks & Violates ToS**:
   - Public Google Finance web pages only render downsampled line charts for multi-year windows (missing exact daily High/Low intraday touches needed for Target/Stoploss triggers).
   - Automated scraping violates Google's Terms of Service and triggers immediate CAPTCHA / IP blocks from cloud runners.

By contrast, daily batch downloads via `yfinance` (isolated behind `DataProvider` in GitHub Actions) provide complete 5-year **split-adjusted daily High/Low/Close** candles for ~2,100 NSE equities with zero user-facing throttling.

---

## 6. Hosting & Architecture Alternatives Comparison

| Option | Monthly Cost | Credit Card? | Cold Start | Runtime Yahoo Risk | Key Trade-Offs |
|---|---|---|---|---|---|
| **1. Firebase Hosting (Spark) + GitHub Actions EOD Static JSON *(Recommended Primary)*** | **$0** | **No** | **0 ms** (CDN) | **None** (daily batch only) | **360 MB/day** Spark transfer cap (~300+ cold 200-stock runs/day; trivial $0 offload to jsDelivr/R2 if needed); EOD data refreshes once daily at ~16:30 IST. |
| **2. Cloudflare Pages + Pages Functions + KV** | **$0** | **No** | **~0 ms** | Medium (live proxy on cache miss) | Supports on-demand fetching for any ticker, but faces 1,000 KV writes/day free cap, 50 subrequests/invocation, and potential Yahoo 429 bursts on cold uploads. |
| **3. Vercel Hobby + Functions + Upstash Redis Free** | **$0** | **No** | ~100–300 ms | Medium (live proxy) | Great React DX, but **Vercel Hobby ToS strictly forbids commercial use**; 10s–60s serverless timeouts; 500k/mo Upstash cap. |
| **4. Firebase Blaze (Hosting + Cloud Functions v2 + Firestore)** | Pay-as-you-go (~$0–$5) | **Yes** | ~500 ms–2s | Medium (live proxy) | Requires billing account; **gotcha**: Cloud Functions v2 stores Docker build images in **Google Cloud Artifact Registry**, which can silently accrue small monthly storage fees unless an automated cleanup policy is configured. |
| **5. React + Python FastAPI (`yfinance`) on Render Free / HF Spaces** | **$0** | **No** | **30–60 sec** | High (shared IP) | Render Free spins down after 15 min idle (poor UX for non-tech users); CSV must be uploaded to server unless compute is split. |

---

## 7. "Almost Free" & Optional Commercial Upgrade Paths

With **Firebase Spark + GitHub Actions + your existing custom domain**, your running cost is **$0/month**. Optional upgrades only apply if requirements expand later:

| Item | Cost | When You Need It | Notes |
|---|---|---|---|
| **Existing Custom Domain Renewal** | **~$10–$12 / year** *(already owned)* | Ongoing annual renewal | Connects directly to Firebase Hosting Spark with free Google-managed SSL. |
| **Zero-Cost Data CDN Offload** (jsDelivr / GitHub Pages / R2) | **$0 / month** | Exceeding 360 MB/day on Firebase Spark | Keep React app on Firebase; serve `/data/ohlc/*.json` via `VITE_DATA_BASE_URL`. |
| **Indian Broker Historical APIs** (Upstox / Angel One SmartAPI / Dhan HQ / Zerodha Kite) | **₹0 – ₹500 / month** | Personal/private pipeline wanting official NSE feed instead of `yfinance` | Swap into `DataProvider` in `fetch_ohlc.py`. Requires daily token auth; **broker ToS forbids public data redistribution** to third-party users. |
| **Commercial EOD Market Data APIs** (EODHD / Twelve Data) | **~$20 – $30 / month** | Turning the app into a commercial SaaS or needing an official SLA | EODHD (~$19.99/mo) provides split-adjusted NSE (`.NSE`) EOD data with commercial rights; plug straight into `DataProvider`. |
| **NSE Authorized Data Vendors** (TrueData / Global Datafeeds) | **₹2,000+ / month** | Exchange-licensed commercial Indian fintech product | Only needed for commercial redistribution under NSE licensing. |

---

## 8. Limitations, Legal Caveats & Risk Mitigation

### 8.1 Yahoo Finance Unofficial API Caveat
- `yfinance` reads Yahoo Finance's unofficial chart endpoints (personal/non-commercial research, no SLA).
- **Why Our Architecture Strongly Mitigates This**:
  1. Yahoo is contacted **only once per weekday from GitHub Actions** (incremental 7-day deltas), never per user click.
  2. If Yahoo temporarily glitches during a 16:30 IST run, the workflow fails safely **before** `firebase deploy`—preserving yesterday's working dataset live on Firebase Hosting rather than publishing corrupt/empty JSONs.
  3. All fetching lives inside a clean `DataProvider` abstraction (`scripts/providers/yahoo_provider.py`), making it trivial to swap to NSE Bhavcopy + corporate actions or EODHD later.

### 8.2 Daily Candle Precision & EOD Cutoff
- Daily OHLC candles cannot determine intraday sequence when both Target and Stoploss breach on the same day (`AMBIGUOUS`), and do not model brokerage, STT, GST, slippage, or circuit locks.
- Intraday trades from *today* become evaluable after the daily **~16:30–16:45 IST** post-market deploy completes.

### 8.3 Disclaimer for Public Users
Display a clear footer disclaimer on the web app:
> *"For educational and historical analysis purposes only. Uses split-adjusted daily NSE EOD data updated after market close. Past screener performance does not guarantee future returns. Not SEBI-registered investment advice."*

