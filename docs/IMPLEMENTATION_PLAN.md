# Phased Implementation Plan (React + TypeScript + Firebase Spark)

> **Audience**: Developer comfortable with coding and React  
> **Target Stack**: React + TypeScript + Vite + Tailwind CSS + **Firebase Hosting (Spark Plan, $0/month)** + Existing Custom Domain + **Daily GitHub Actions Python EOD Pipeline (`yfinance`)**  
> **Estimated Effort**: ~5.5–7 days for full production MVP (Phases 0–4) + ~0.5–1 day optional upgrades (Phase 5)  
> **Related Docs**: [README](../README.md) · [Specification](./SPECIFICATION.md) · [Architecture & Cost](./ARCHITECTURE_AND_COST.md) · [User Guide](./USER_GUIDE.md)

---

## 1. Recommended Libraries & Tooling

Keep dependencies lean, browser-friendly, and well-maintained:

| Category | Library / Tool | Purpose & Rationale |
|---|---|---|
| **UI & Build** | `react`, `react-dom`, `vite`, `typescript` | Fast local HMR, compact static bundle for Firebase Hosting CDN |
| **Styling & Icons** | `tailwindcss`, `lucide-react` | Clean, responsive UI with minimal CSS overhead |
| **File Parsing** | `papaparse`, `xlsx` (SheetJS CE) | Reliable browser CSV parsing + `.xlsx`/`.xls` upload support (Excel re-saves) |
| **Data Tables** | `@tanstack/react-table` | Headless sorting, search, status filtering, and pagination for 1,000+ rows |
| **Excel Export** | `exceljs` *(lazy-loaded via `import()`)* | Multi-sheet `.xlsx` generation with styled headers, frozen panes, and numeric formatting without bloating initial page load |
| **Browser Cache** | `idb` (~1 KB) | Clean async/await wrapper over IndexedDB for L1 OHLC storage (0-byte repeat runs) |
| **Testing** | `vitest`, `@testing-library/react` | Sub-second unit tests for parsing, slug normalization, and backtest math |
| **Daily EOD Pipeline** | Python 3.11+, `yfinance`, `pandas`, `requests` | Runs inside GitHub Actions (Mon–Fri 16:30 IST) to build static per-symbol JSONs |
| **Hosting CLI** | `firebase-tools` (`FirebaseExtended/action-hosting-deploy`) | Local hosting emulator (`firebase emulators:start`) and automated CI deploys |

---

## 2. Target Repository Folder Structure

Zero serverless functions or backend directories—only the static React SPA (`src/`), the daily EOD generator (`scripts/`), the GitHub Actions workflow, and Firebase Hosting config (`firebase.json`, `.firebaserc`).

```text
chartink-backtest-analyzer/
├── .github/
│   └── workflows/
│       └── daily-eod-deploy.yml        # Mon-Fri 16:30 IST cron + manual + main deploy
├── scripts/                            # Daily Python EOD pipeline (runs in GH Actions)
│   ├── requirements.txt                # yfinance, pandas, requests
│   ├── fetch_ohlc.py                   # Orchestrator: NSE list -> incremental fetch -> JSONs
│   └── providers/
│       ├── base.py                     # Abstract DataProvider interface
│       └── yahoo_provider.py           # yfinance split-adjusted implementation (swappable)
├── public/
│   └── data/                           # Populated by fetch_ohlc.py (gitignored on main)
│       ├── manifest.json               # Metadata, aliases, slugOverrides, symbols[]
│       └── ohlc/                       # Compact per-symbol JSONs (RELIANCE.json, M_AND_M.json)
├── src/
│   ├── data/
│   │   ├── nseAliases.json             # ZOMATO->ETERNAL, MCDOWELL-N->UNITDSPR, etc.
│   │   └── sampleChartink.csv          # Built-in 50-row sample for one-click demo
│   ├── engine/                         # Pure TypeScript (zero React/DOM deps)
│   │   ├── types.ts                    # Shared domain types & status union
│   │   ├── dateParser.ts               # Multi-format Indian/Excel date parser
│   │   ├── symbolNormalizer.ts         # Suffix stripping, alias lookup & symbolToFileSlug()
│   │   ├── fileParser.ts               # Unified CSV (PapaParse) + XLSX (SheetJS)
│   │   ├── backtestEngine.ts           # Deterministic trade evaluator (O(log N + D))
│   │   ├── aggregator.ts               # Per-stock & overall KPI aggregation
│   │   └── backtest.worker.ts          # Optional Web Worker wrapper for >2k rows
│   ├── services/
│   │   ├── ohlcCache.ts                # L1 IndexedDB cache (idb), gated by lastTradingDate
│   │   ├── ohlcLoader.ts               # Reads manifest.json + parallel HTTP/2 JSON loader
│   │   └── exporter.ts                 # UTF-8 BOM CSV + lazy-loaded 4-sheet Excel
│   ├── components/
│   │   ├── FileDropzone.tsx            # Drag-and-drop + "Load Sample CSV" + EOD badge
│   │   ├── PreviewConfigPanel.tsx      # Parsed date preview, mapper, Target/SL %
│   │   ├── FetchProgress.tsx           # Fast CDN/IndexedDB load progress + retry CTA
│   │   ├── ParameterBar.tsx            # Sticky Target/SL % for <10ms recalc
│   │   ├── KpiCards.tsx                # Overall win rate, counts, avg days
│   │   ├── StockSummaryTable.tsx       # Searchable, sortable per-stock metrics
│   │   ├── TradeDetailsTable.tsx       # Row-level audit table with status badges
│   │   ├── ErrorsTable.tsx             # Actionable non-trading/missing-ticker log
│   │   └── ExportToolbar.tsx           # Excel (.xlsx) & CSV download buttons
│   ├── App.tsx
│   └── main.tsx
├── tests/
│   ├── dateParser.test.ts
│   ├── symbolNormalizer.test.ts
│   ├── backtestEngine.test.ts
│   └── aggregator.test.ts
├── firebase.json                       # Hosting public: "dist", cleanUrls & Cache-Control
├── .firebaserc                         # Firebase project ID alias
├── vite.config.ts
├── package.json
└── README.md
```

---

## 3. Phased Build Plan

### Phase 0 — Repository, Tooling & Firebase Spark Project Setup
**Estimated Time**: 0.5 day

#### Tasks
1. Scaffold Vite + React + TypeScript project (`npm create vite@latest -- --template react-ts`).
2. Configure Tailwind CSS, ESLint, Prettier, and Vitest (`vite.config.ts`).
3. Create a free **Firebase project** in Firebase Console (stays strictly on the **$0 Spark Plan**, no billing account or credit card required).
4. Install `firebase-tools` locally, run `firebase login` and `firebase init hosting` (set public directory to `dist`, configure SPA rewrite if needed, do **not** enable Cloud Functions).
5. Configure `firebase.json` with the `Cache-Control` rules from [SPECIFICATION.md §8.2](./SPECIFICATION.md#82-firebasejson-cache-control-header-rules) (`manifest.json` 5-min cache, `/data/ohlc/**` 24-hour cache, `/assets/**` immutable).
6. Add `public/data/` to `.gitignore` on `main` so large JSON binaries never bloat your application commit history; commit a tiny 10-stock dev fixture under `tests/fixtures/` for local offline dev.

#### Definition of Done (Phase 0)
- `npm run dev` serves the React shell cleanly.
- `npm run build && firebase emulators:start --only hosting` serves the built app locally with exact `Cache-Control` headers.
- `npm test` executes Vitest cleanly.

---

### Phase 1 — Input Parser, NSE Normalizer & Pure TypeScript Backtest Engine
**Estimated Time**: 1.5–2 days

Build the entire domain core in `src/engine/` with **zero React or network dependencies** so every calculation is deterministic, fast, and exhaustively unit-tested before touching UI or the Python pipeline.

#### Tasks
1. Define core types in `src/engine/types.ts` (`ParsedSignalRow`, `OhlcCandle`, `TradeStatus`, `TradeResult`, `StockSummary`, `OverallSummary`, `BacktestConfig`, `DataManifest`).
2. Implement `src/engine/dateParser.ts`:
   - Parse `DD-MM-YYYY`, `DD-MM-YYYY HH:MM am/pm`, `DD/MM/YYYY`, `YYYY-MM-DD`, `DD-MMM-YYYY`, and Excel serial numbers.
   - Implement automatic `MM/DD/YYYY` ambiguity detection flag (`suspectedUsDateFormat`).
3. Implement `src/engine/symbolNormalizer.ts` and populate `src/data/nseAliases.json` (12+ renamed/merged NSE tickers):
   - Strip `.NS`, `.BO`, `-EQ`, `-BE`, `-BZ`, `-SM`, `-ST`.
   - Implement deterministic `symbolToFileSlug(symbol)` (`&` → `_AND_`, matching Python's slug helper).
4. Implement `src/engine/fileParser.ts`:
   - Auto-detect `.csv` vs `.xlsx`/`.xls`.
   - Case-insensitive header matching + 2-dropdown column-mapping override support.
   - Row-level `INVALID_ROW` isolation (never crash on a malformed row).
5. Implement `src/engine/backtestEngine.ts`:
   - Binary search for entry date $d_0$; scan strictly $i > k$ with $\varepsilon = 10^{-9}$ tolerance.
   - Enforce exact state machine (`TARGET_HIT`, `STOPLOSS_HIT`, `AMBIGUOUS`, `OPEN`, `NON_TRADING_DATE`, `FUTURE_DATE`, `SYMBOL_NOT_FOUND`, `DATA_ERROR`, `INVALID_ROW`).
   - Record `gapFlag`, `tradingDaysHeld`, `calendarDaysHeld`, `exitOrCurrentPrice`, `returnPct`, and `notes`.
6. Implement `src/engine/aggregator.ts`:
   - Per-stock grouping (preserving Sector/Market Cap from CSV).
   - Overall summary stats (`winRatePct` on resolved trades only, `avgDaysToTarget`, `avgDaysToStoploss`, `avgDaysToHit`, `theoreticalExpectancyPct`).

#### Mandatory Vitest Unit Test Suite (`tests/`)

| Test File | Required Test Cases |
|---|---|
| `dateParser.test.ts` | `04-07-2025` → `2025-07-04`; `04-07-2025 03:15 pm` → `2025-07-04`; `4/7/2025` → `2025-07-04`; `2025-07-04` → `2025-07-04`; `04-Jul-2025` → `2025-07-04`; Excel serial `45842` → `2025-07-04`; US-format detection on `07/25/2025`; invalid string returns parse error. |
| `symbolNormalizer.test.ts` | ` reliance ` → `RELIANCE`; `TCS-EQ` → `TCS`; `INFY.NS` → `INFY`; `M&M` → slug `M_AND_M`; `M&MFIN` → slug `M_AND_MFIN`; `BAJAJ-AUTO` → slug `BAJAJ-AUTO`; `ZOMATO` → `ETERNAL` with alias note; `MCDOWELL-N` → `UNITDSPR`. |
| `backtestEngine.test.ts` | 1. Clean `TARGET_HIT` on day +3 (`high >= target`).<br>2. Clean `STOPLOSS_HIT` on day +2 (`low <= SL`).<br>3. Exact boundary touch with floating-point precision (`entry = 100.10`, `target = 5%`).<br>4. Same-day both hit → `AMBIGUOUS` (even if stock also gapped open).<br>5. Gap-up open (`open > target`) → `TARGET_HIT` + `gapFlag = true` + note.<br>6. Gap-down open (`open < SL`) → `STOPLOSS_HIT` + `gapFlag = true`.<br>7. Entry date is latest EOD bar → `OPEN` with `tradingDaysHeld = 0`.<br>8. Neither hit through latest EOD bar → `OPEN` with mark-to-market `returnPct`.<br>9. Weekend / holiday entry date → `NON_TRADING_DATE`.<br>10. Future date → `FUTURE_DATE`.<br>11. Missing ticker (absent from manifest) → `SYMBOL_NOT_FOUND`.<br>12. Null/zero OHLC candle inside series safely ignored (does not trigger false `STOPLOSS_HIT`).<br>13. Multiple rows for same stock (same & different dates) evaluated independently.<br>14. Independent Target % (10%) and Stoploss % (3%) produce asymmetric levels. |
| `aggregator.test.ts` | Win rate excludes `AMBIGUOUS`, `OPEN`, and error rows; zero resolved trades yields `winRatePct = null`; `avgDaysToTarget` / `avgDaysToStoploss` / `avgDaysToHit` exact arithmetic; performance smoke test: 1,000 trades across 200 stocks evaluates in **< 20 ms**. |

#### Definition of Done (Phase 1)
- All Vitest suites pass (`npm test`) with 100% pass rate on the 14+ engine edge cases.
- 1,000-row benchmark completes in **< 20 ms** in Node/jsdom.

---

### Phase 2 — Daily Python EOD Pipeline (`fetch_ohlc.py`) & Browser Static Loader + IndexedDB
**Estimated Time**: 1–1.5 days

#### Tasks
1. Create modular provider abstraction in `scripts/providers/base.py`:
   ```python
   class DataProvider(ABC):
       @abstractmethod
       def fetch_batch(self, symbols: list[str], period: str) -> dict[str, SymbolSeries]: ...
   ```
2. Implement `scripts/providers/yahoo_provider.py`:
   - Fetch `{SYMBOL}.NS` in chunks of 50 with `yf.download(..., auto_adjust=False, actions=True, progress=False)` and polite 1–2s pauses between chunks.
   - Read strictly `Open`, `High`, `Low`, `Close` (**split-adjusted only**, never `Adj Close`).
   - Convert index timestamps to IST `YYYY-MM-DD`, strip `NaN`/non-positive bars, round prices cleanly, and emit compact `[date, O, H, L, C]` tuples.
3. Implement `scripts/fetch_ohlc.py`:
   - Fetch active NSE equity list (`EQUITY_L.csv`, falling back to a committed seed list if NSE throttles the CSV download) + merge canonical targets from `src/data/nseAliases.json`.
   - **Incremental mode** (default when prior `public/data/ohlc/` exists): fetch `period="7d"`, merge new trading dates, and automatically trigger a full `period="5y"` re-fetch for any symbol with a non-zero `Stock Splits` action or no prior JSON.
   - Apply deterministic `symbol_to_file_slug()` (`&` → `_AND_`), write `public/data/ohlc/{SLUG}.json` and `public/data/manifest.json` (`dataVersion`, `updatedAtIst`, `lastTradingDate`, `aliases`, `slugOverrides`, `symbols`).
   - **Safety Gate**: Abort with non-zero exit code if valid symbol count drops below 90% of expected (~1,800+ stocks) so a transient Yahoo outage **never** overwrites good data on Firebase Hosting.
4. Implement browser data services:
   - `src/services/ohlcCache.ts`: L1 IndexedDB (`idb`) storing `{ symbol, lastTradingDate, candles }`.
   - `src/services/ohlcLoader.ts`:
     - Respects configurable `VITE_DATA_BASE_URL` (defaults to `""`, i.e., same-domain `/data/...`).
     - Fetches `/data/manifest.json` once per session.
     - Short-circuits symbols absent from `manifest.symbols` directly to `SYMBOL_NOT_FOUND` (0 HTTP calls).
     - Serves symbols whose IndexedDB `lastTradingDate === manifest.lastTradingDate` locally (0 bytes transferred).
     - Downloads remaining symbols via HTTP/2 pool (**max 12 concurrent fetches**) with 1 automatic retry on transient network drops, persisting results to IndexedDB.

#### Definition of Done (Phase 2)
- Running `python scripts/fetch_ohlc.py --limit 25` locally generates valid `public/data/manifest.json` + 25 compact stock JSONs including `RELIANCE.json`, `M_AND_M.json`, and `ETERNAL.json`.
- Running it a second time completes in incremental mode in seconds and preserves all 5-year history.
- Browser `ohlcLoader` loads 25 stocks from local Firebase emulator in **< 300 ms** cold, and sends **0 `/data/ohlc/*` requests** on page reload (verified in DevTools Network tab).

---

### Phase 3 — Non-Tech React UI, Interactive Dashboard & Multi-Sheet Export
**Estimated Time**: 2 days

#### Tasks
1. **Step 1 (`FileDropzone.tsx`)**:
   - Drag-and-drop card + file picker for `.csv`, `.xlsx`, `.xls`.
   - One-click **"Try Sample Chartink CSV"** button loading `src/data/sampleChartink.csv`.
   - Header badge showing `manifest.updatedAtIst` (*"NSE EOD Data: Updated 22 Dec 2026, 4:44 PM IST"*).
   - Clear privacy notice explaining 100% local browser execution.
2. **Step 2 (`PreviewConfigPanel.tsx`)**:
   - Summary pill (`rows · unique stocks · date span`), first 8 parsed rows with human dates (`04 Jul 2025`), alias badges, and pre-flight warning if any CSV tickers are absent from `manifest.symbols`.
   - US-date-format toggle (`DD/MM` vs `MM/DD`) if flagged + fallback 2-dropdown column mapper.
   - Target % & Stoploss % numeric inputs (default `5` / `5`) + quick preset chips.
3. **Step 3 (`FetchProgress.tsx`)**:
   - Fast progress bar (`Loading NSE prices: 142 / 142 stocks (46 from local cache)`), Cancel button, and Retry Failed banner if a user's internet briefly drops.
4. **Step 4 (Dashboard)**:
   - `ParameterBar.tsx`: Sticky Target % / Stoploss % editor triggering instant client-side recalculation via `useMemo` (or Web Worker if `rows.length > 2000`).
   - `KpiCards.tsx`: 6 clean summary cards with hover tooltips explaining Win Rate, Ambiguous, and Trading Days.
   - `StockSummaryTable.tsx`: `@tanstack/react-table` with search, Market Cap / Sector filters, sortable columns, and click-to-drill-down into Trade Details.
   - `TradeDetailsTable.tsx`: Color-coded status pills, status filter chips (`All`, `Target Hit`, `Stoploss Hit`, `Ambiguous`, `Open`, `Errors`), pagination (`50 / 100 / 250`).
   - `ErrorsTable.tsx`: Actionable breakdown of `NON_TRADING_DATE`, `SYMBOL_NOT_FOUND`, `DATA_ERROR` (e.g., pending today's EOD close), `INVALID_ROW`, and applied symbol alias mappings.
5. **Exports (`src/services/exporter.ts` + `ExportToolbar.tsx`)**:
   - Stock Summary CSV & Trade Details CSV with UTF-8 BOM (`\uFEFF`) for clean Windows Excel opening.
   - Lazy-loaded `exceljs` multi-sheet `.xlsx` generator creating all 4 sheets (`Overview`, `Stock Summary`, `Trade Details`, `Errors & Warnings`) with bold frozen header rows, currency/percentage formatting, EOD cutoff timestamp, and auto-fitted column widths.

#### Definition of Done (Phase 3)
- Complete 4-step workflow works end-to-end on desktop and mobile widths.
- Changing Target % from `5` → `10` and Stoploss % from `5` → `3` updates KPI cards and all tables in **< 10 ms** with **0 network requests**.
- Downloaded `.xlsx` opens cleanly in Microsoft Excel, LibreOffice Calc, and Google Sheets with all 4 sheets properly formatted.

---

### Phase 4 — Firebase Spark Deployment, Custom Domain, Daily Workflow & QA
**Estimated Time**: 1 day

#### Tasks
1. **Connect Existing Custom Domain in Firebase Console**:
   - Firebase Console → Hosting → **Add custom domain** → enter your domain.
   - Add the verification TXT record + A/CNAME records at your domain registrar.
   - Wait for Google-managed SSL certificate provisioning (~15–60 min) and verify HTTPS redirect works.
2. **Configure Release Retention (Important for Spark 10 GB Limit)**:
   - Firebase Console → Hosting → Release History → set version retention to **5 releases** (~150 MB max storage).
3. **Wire GitHub Actions Daily Workflow (`.github/workflows/daily-eod-deploy.yml`)**:
   - Generate a Firebase service account JSON (Firebase Console → Project Settings → Service Accounts) with `Firebase Hosting Admin` role and store as GitHub secret `FIREBASE_SERVICE_ACCOUNT`.
   - Workflow steps:
     1. Checkout `main` + restore cached `public/data/` from `ohlc-data` branch (or GitHub Actions cache).
     2. Run `python scripts/fetch_ohlc.py` (passes safety gate >= 90% valid NSE tickers).
     3. Commit refreshed `data/` snapshot back to `ohlc-data` branch (for tomorrow's incremental delta).
     4. Run `npm ci && npm test && npm run build` (copies `public/data/` into `dist/data/`).
     5. Deploy atomically via `FirebaseExtended/action-hosting-deploy@v0` (`channelId: live`).
   - Run `workflow_dispatch` once manually for the initial full 5-year seed (~10–15 min one-time run); subsequent daily incremental runs take ~2–4 min.
4. **Real Chartink QA Checklist**:
   - Export a real 300–1,000 row backtest CSV from Chartink spanning 3–5 years.
   - Spot-check 5 random trades manually against TradingView / NSE charts (verify Entry Close, Target Price, SL Price, Hit Date, and Trading Days).
   - Specifically verify:
     - Recent split/bonus stock (`TATASTEEL`, `IRCTC`, `BAJFINANCE`, `TRENT`).
     - Ampersand ticker (`M&M` → `/data/ohlc/M_AND_M.json`).
     - Renamed ticker (`ZOMATO` → `ETERNAL`, `MCDOWELL-N` → `UNITDSPR`).
     - Excel-resaved `.xlsx` and `.csv` uploads.
     - Weekend / NSE holiday row (`NON_TRADING_DATE`).
     - DevTools Network tab: confirm Brotli encoding (`content-encoding: br`), ~1 MB cold 200-stock transfer, and **0 bytes** on repeat run.

#### Definition of Done (Phase 4)
- Live app works on your custom domain over HTTPS with zero console errors and **< 1–2s** cold 200-stock load.
- Automated `daily-eod-deploy.yml` cron succeeds end-to-end and updates `manifest.json` after 16:30 IST.
- All 5 spot-checked trades match TradingView split-adjusted daily charts accurately.
- Firebase Usage dashboard confirms **$0 Spark Plan** with no billing card attached.

---

### Phase 5 (Optional Upgrades) — Bandwidth Overflow CDN & Pluggable Data Providers
**Estimated Time**: 0.5–1 day *(only needed if traffic exceeds 360 MB/day or you want an alternative data feed)*

#### Tasks
1. **Zero-Cost Bandwidth Overflow (> 300 cold runs/day)**:
   - Because `daily-eod-deploy.yml` already pushes `data/` to the `ohlc-data` Git branch, set one env var in CI:
     `VITE_DATA_BASE_URL=https://cdn.jsdelivr.net/gh/<user>/<repo>@ohlc-data` (or a Cloudflare R2 / GitHub Pages URL).
   - Stop bundling `dist/data/` into Firebase Hosting; Firebase now serves only the ~150 KB React SPA (supporting **2,000+ daily visitors** inside Spark's 360 MB/day cap!).
2. **Swap Market Data Source via `DataProvider`**:
   - Add `scripts/providers/nse_bhavcopy_provider.py` (official NSE EOD archives + split-adjustment factor table) or a broker/commercial provider (`upstox_provider.py`, `eodhd_provider.py`) implementing `DataProvider` without touching a single line of React or TypeScript.

#### Definition of Done (Phase 5)
- `VITE_DATA_BASE_URL` switch routes OHLC downloads to overflow CDN seamlessly with CORS working.
- Swapping `--provider` flag in `fetch_ohlc.py` produces the exact same `manifest.json` and `ohlc/{SLUG}.json` schema.

---

## 4. Phase Effort Summary

| Phase | Deliverable | Est. Effort | Cumulative Status |
|---|---|---|---|
| **Phase 0** | Repo, Vite + Tailwind + Vitest + Firebase Spark setup | 0.5 day | Local dev & emulator ready |
| **Phase 1** | Parser, Normalizer, Engine + 14+ Vitest edge cases | 1.5–2 days | Core math 100% verified |
| **Phase 2** | Modular Python EOD Pipeline + Static Loader + IndexedDB | 1–1.5 days | Incremental EOD data & L1 cache ready |
| **Phase 3** | Non-Tech React UI, Interactive Tables & 4-Sheet Excel Export | 2 days | Feature-complete locally |
| **Phase 4** | Custom Domain HTTPS, Daily GH Actions Cron & Real CSV QA | 1 day | **Production MVP Live ($0/mo)** |
| **Phase 5** | *(Optional)* jsDelivr/R2 Bandwidth Offload & Alt `DataProvider` | 0.5–1 day | High-traffic / provider-resilient |
