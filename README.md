# Chartink Backtest Target & Stoploss Analyzer — Solution Plan & Documentation

A complete, production-grade implementation plan and documentation suite for building a **100% free ($0/month), public, no-login web application** that lets non-technical traders upload a **Chartink screener backtest CSV** (or Excel re-export) and measure exact **Target Hit vs. Stoploss Hit** outcomes on NSE stocks.

> **Status**: Documentation & Architecture Blueprint (no application code scaffolded yet). Tailored for a developer who knows coding and **React**.

---

## Problem & Core Features

Given a Chartink backtest history CSV (`date, symbol, marketcapname, sector`, `DD-MM-YYYY`):

- **Trade Rule (Long-Only NSE)**: Buy each stock on the CSV signal date at its **NSE Closing Price**, then evaluate every strictly subsequent NSE trading day (`d > entryDate`) through today using **daily intraday High/Low**:
  - `targetPrice = entryClose × (1 + targetPct / 100)` → triggered when `day.high >= targetPrice`
  - `stoplossPrice = entryClose × (1 - stoplossPct / 100)` → triggered when `day.low <= stoplossPrice`
- **Configurable Parameters**: Independent **Target %** and **Stoploss %** inputs (both default to **5%**). Changing either percentage recalculates 1,000+ trades in **< 10 ms** inside the browser with **zero extra network requests**.
- **Honest Outcome Classification**:
  - `TARGET_HIT` · `STOPLOSS_HIT` · `AMBIGUOUS` *(both breached on the exact same trading day)* · `OPEN` *(neither hit yet)* · Row-level Errors (`NON_TRADING_DATE`, `FUTURE_DATE`, `SYMBOL_NOT_FOUND`, `INVALID_ROW`).
  - Repeat signals for the same stock are **evaluated independently** (each CSV row = one trade) unless the optional **Buy each stock only once a month** checkbox is on, while historical OHLC data is fetched only once per unique symbol.
- **Built for Non-Tech Users**:
  - Stateless public web app on your **existing custom domain** (free HTTPS) — drag-and-drop `.csv` or `.xlsx`, one-click sample CSV demo, visual date preview (`04 Jul 2025`) to catch Excel date-mangling, **< 1 second** static CDN price loading, and zero login.
  - **Privacy-first**: Uploaded CSV stays 100% inside the user's browser; the browser simply downloads pre-built public NSE EOD JSON files from the same domain.
- **Complete Outputs & Exports**:
  - **Overall Summary KPIs** (Win Rate on resolved trades, Target/SL/Ambiguous/Open counts, Avg Days to Target vs. Stoploss).
  - **Per-Stock Summary Table** (searchable, sortable, filterable by Sector/Market Cap).
  - **Per-Trade Audit Table** (entry close, target/SL prices, status, hit date, trading & calendar days held, exit/current price, return %, gap-open notes).
  - **Client-side CSV & 4-Sheet Excel (`.xlsx`) Report Downloads**.

---

## Architecture at a Glance ($0/month, Zero Serverless Functions)

```mermaid
flowchart LR
    Cron[GitHub Actions<br/>Daily 16:30 IST] --> Py[fetch_ohlc.py<br/>~2,100 NSE JSONs]
    Py -->|firebase deploy| CDN[Firebase Hosting Spark<br/>$0 + Custom Domain]
    CDN -->|manifest.json +<br/>Brotli OHLC| Web[React + TS SPA<br/>Client Engine <10ms]
    Web <--> IDB[(Browser IndexedDB<br/>0-Byte Cache)]
    User([Non-Tech User]) --> Web
```

- **Hosting & Domain**: **Firebase Hosting (Spark Plan, $0/month, no credit card)** connected to your **existing custom domain** with free automatic Google-managed SSL.
- **Daily EOD Data Pipeline (Zero Runtime Backend)**: A scheduled **GitHub Actions** cron job (`Mon–Fri 16:30 IST`) runs a modular Python `yfinance` script (`scripts/fetch_ohlc.py`) for ~2,100 active NSE equities, outputs compact static JSONs (`/data/ohlc/{SLUG}.json` + `/data/manifest.json`, ~30 MB total vs. Spark's 10 GB free storage), and deploys alongside the React build.
- **Zero Yahoo 429 Risk & Sub-Second Loads**: End users download Brotli-compressed static JSONs directly from Firebase CDN (~4.5 KB/stock → ~1 MB per cold 200-stock run) and cache them in **IndexedDB** gated by `manifest.json` (0 bytes on repeat runs).

---

## Free-Tier & "Almost Free" Cost Summary

| Tier / Component | Monthly Cost | Notes |
|---|---|---|
| **Primary Stack**: Firebase Hosting (Spark) + Existing Custom Domain + Daily GitHub Actions EOD Pipeline | **$0 / month** | No credit card required. 10 GB free storage (~30 MB used), 360 MB/day transfer (~300–350+ cold 200-stock runs/day), free SSL, zero cold starts. |
| **Zero-Cost Bandwidth Overflow**: Offload `/data/ohlc/*.json` to jsDelivr / GitHub Pages / Cloudflare R2 | **$0 / month** | Single env-var switch (`VITE_DATA_BASE_URL`) if traffic ever exceeds Firebase Spark's 360 MB/day transfer cap. |
| **Existing Custom Domain Renewal** | **~$10–$12 / year** | Already owned; connects directly to Firebase Hosting Spark with free SSL. |
| **Optional Paid / Commercial**: Firebase Blaze (`$0.15/GB` overflow) or EODHD Commercial NSE API (`~$20/mo`) | **Pay-as-you-go / $20+ / mo** | Needed only for high-scale commercial SaaS or licensed data redistribution. |

---

## Documentation Index

| Document | Audience | What's Inside |
|---|---|---|
| [**Functional & Technical Specification**](./docs/SPECIFICATION.md) | Developer / Architect | Input parsing (CSV & Excel date resilience), NSE symbol normalization, rename alias table & static filename slugging (`M&M → M_AND_M.json`), exact math formulas, outcome state machine, 12-item edge-case matrix, static `manifest.json` & `/data/ohlc/{SLUG}.json` contract, IndexedDB + CDN caching, UI wireflow, and 4-sheet Excel export schema. |
| [**Price & Hit Calculation Algorithm**](./docs/PRICE_AND_HIT_ALGORITHM.md) | Developer / Quant / Reviewer | Code-accurate step-by-step algorithm from split-adjusted `yfinance` OHLC rounding and incremental split re-fetches to `WeakMap` sanitization, `binarySearchDate` pre-checks, `EPS = 1e-9` Target/Stoploss trigger math, gap-open & `AMBIGUOUS` rules, 5 worked numerical traces, KPI aggregation, and complexity/caveats. |
| [**Architecture & Cost Analysis**](./docs/ARCHITECTURE_AND_COST.md) | Developer / Decision Maker | Firebase Hosting Spark + GitHub Actions Mermaid diagrams, incremental daily pipeline & release-retention hygiene, 360 MB/day bandwidth math & zero-cost overflow options, **"Why Not Google Finance?"** breakdown, 5-way hosting comparison (Firebase Spark, Cloudflare, Vercel, Firebase Blaze, Render/HF), and upgrade/ToS guidance. |
| [**Phased Implementation Plan**](./docs/IMPLEMENTATION_PLAN.md) | React Developer | Recommended libraries, concrete repository structure (`firebase.json`, `scripts/fetch_ohlc.py`, `.github/workflows/daily-eod-deploy.yml`), step-by-step **Phases 0–5** build guide (~5.5–7 days MVP), mandatory 14+ Vitest edge-case matrix, real Chartink QA checklist, and Definition of Done per phase. |
| [**Phase 4 Deployment Checklist**](./docs/DEPLOYMENT_CHECKLIST.md) | Maintainer / Deployer | Copy-paste-ready deployment guide for GitHub + Firebase Spark ($0): git push, `.firebaserc` project ID, `FIREBASE_SERVICE_ACCOUNT` secret, 5-release retention, custom domain DNS/SSL, initial `workflow_dispatch` full seed, live QA checks, and local emulator preview. |
| [**Non-Tech User Guide**](./docs/USER_GUIDE.md) | End Users / Traders | Plain-English walkthrough: exporting Chartink backtest CSV, uploading & checking dates, configuring Target/Stoploss %, understanding Target/SL/Ambiguous/Open & Win Rate %, daily 4:30 PM IST EOD refresh schedule, exporting Excel reports, and troubleshooting splits, holidays, brand-new IPOs, and Excel date swaps. |

---

## Build Roadmap Summary

1. **Phase 0 (0.5 day)** — Vite + React + TypeScript + Tailwind + Vitest + Firebase Hosting Spark & emulator setup.
2. **Phase 1 (1.5–2 days)** — Pure TypeScript CSV/XLSX parser, NSE normalizer (`symbolToFileSlug`), backtest engine & full Vitest suite.
3. **Phase 2 (1–1.5 days)** — Modular Python EOD pipeline (`scripts/fetch_ohlc.py` + `DataProvider`) and browser static JSON loader + IndexedDB cache.
4. **Phase 3 (2 days)** — 4-step non-tech React UI, EOD freshness badge, sticky instant-recalc parameter bar, interactive tables, and CSV + 4-sheet `.xlsx` export.
5. **Phase 4 (1 day)** — Firebase Hosting Spark deploy, custom domain DNS + SSL, 5-release retention setting, daily GitHub Actions workflow, and real Chartink QA.
6. **Phase 5 (0.5–1 day, Optional)** — Zero-cost bandwidth overflow CDN (`VITE_DATA_BASE_URL` → jsDelivr/R2) and pluggable alternative `DataProvider` (NSE Bhavcopy / Broker / Commercial API).
