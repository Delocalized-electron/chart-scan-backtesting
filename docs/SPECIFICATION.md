# Functional & Technical Specification

> **Project**: Chartink Backtest Target/Stoploss Analyzer  
> **Scope**: NSE Long-Only Post-Signal Backtesting Web Application (Stateless, $0/month)  
> **Related Docs**: [README](../README.md) · [Architecture & Cost](./ARCHITECTURE_AND_COST.md) · [Implementation Plan](./IMPLEMENTATION_PLAN.md) · [User Guide](./USER_GUIDE.md)

---

## 1. Product Goal & Non-Functional Requirements

The application enables **non-technical traders** to upload a Chartink screener backtest history CSV (or Excel re-export) in a public web browser—with no login, installation, or API key—and immediately measure how many trades hit a configurable **Target %** versus **Stoploss %** after entering at each signal date's NSE closing price.

### Core Non-Functional Targets

| Requirement | Target |
|---|---|
| **Operating Cost** | **$0/month** on **Firebase Hosting (Spark Plan, no credit card)** connected to the user's **existing custom domain** (free automatic SSL) |
| **Access Model** | Public web app on custom domain, stateless, zero authentication |
| **Privacy** | Uploaded CSV/XLSX stays 100% in the user's browser; the browser only downloads static per-symbol EOD JSON files from the same domain |
| **Data Freshness** | Updated daily post-market (**~16:30–16:45 IST, Mon–Fri**) via automated GitHub Actions EOD pipeline |
| **Typical Workload** | 200–1,000 CSV rows, 100–300 unique NSE stocks, 1–5 years historical lookback |
| **Parameter Recalculation** | **< 10 ms** client-side for 1,000 trades when changing Target % or Stoploss % (zero extra network calls) |
| **Initial Data Fetch (Cold)** | **< 1–2 seconds** for 200 unique symbols via HTTP/2 parallel static JSON downloads from Firebase CDN (~0.8–1.0 MB Brotli total) |
| **Subsequent / Cached Run** | **< 100 ms** (0 bytes transferred for cached stocks) via browser IndexedDB validated against `manifest.json` |

---

## 2. Input File Parsing & Validation

### 2.1 Supported File Formats

| Format | Extensions | Parser | Why Supported |
|---|---|---|---|
| **Chartink CSV** | `.csv` | `PapaParse` (in-browser) | Native Chartink backtest export format |
| **Excel Workbook** | `.xlsx`, `.xls` | `SheetJS (xlsx)` (in-browser) | Non-tech users frequently open Chartink CSVs in Microsoft Excel and save them as `.xlsx` |

File constraints:
- **Max file size**: `10 MB` (hard guard to prevent browser memory stalls).
- **Row soft warning**: `> 5,000 rows` displays a non-blocking warning about fetch duration if many unique symbols are present.
- **Encoding**: Auto-handle UTF-8, UTF-8 with BOM (`\uFEFF`), and Windows-1252.

### 2.2 Expected Columns & Header Normalization

Chartink's default backtest history CSV has four columns:

```csv
date,symbol,marketcapname,sector
04-07-2025,RELIANCE,Large Cap,Oil Gas & Consumable Fuels
04-07-2025,M&M,Large Cap,Automobile and Auto Components
```

Header matching is **case-insensitive**, trims whitespace, strips punctuation/BOM, and accepts common aliases:

| Canonical Field | Required | Accepted Header Aliases |
|---|---|---|
| `date` | **Yes** | `date`, `scan date`, `signal date`, `trade date`, `entry date` |
| `symbol` | **Yes** | `symbol`, `nse code`, `stock`, `ticker`, `scrip`, `tradingsymbol` |
| `marketcapname` | No | `marketcapname`, `market cap`, `marketcap`, `cap`, `mcap` |
| `sector` | No | `sector`, `industry`, `sector name` |

- If `date` or `symbol` cannot be auto-detected, the UI presents a simple **2-dropdown column mapper** before aborting so non-tech users with custom-edited spreadsheets can still proceed.
- Completely empty trailing rows are silently skipped.
- **Row identity**: Every non-empty data row receives a 1-based `rowNumber` matching its original spreadsheet line (including header offset) so users can cross-reference any row back to their file.

### 2.3 Date Parsing & Excel Re-Save Resilience

Non-tech users often open Chartink's CSV in Excel, which silently reformats `DD-MM-YYYY` dates depending on OS locale or appends timestamps. The parser must support all of the following formats cleanly:

| Observed Format | Example | Parsing Rule |
|---|---|---|
| Chartink default | `04-07-2025` | `DD-MM-YYYY` → `2025-07-04` |
| Chartink intraday/backtest timestamp | `04-07-2025 03:15 pm` or `04-07-2025 15:15` | Extract calendar date part (`DD-MM-YYYY`) → `2025-07-04`; discard time (entry is always day's NSE Close) |
| Excel slash format (India/UK locale) | `04/07/2025` or `4/7/2025` | Parse as `DD/MM/YYYY` by default → `2025-07-04` |
| ISO 8601 | `2025-07-04` | `YYYY-MM-DD` → `2025-07-04` |
| Named month (Excel export) | `04-Jul-2025` or `4 Jul 2025` | `DD-MMM-YYYY` → `2025-07-04` |
| Excel numeric serial date (`.xlsx`) | `45842` | Convert from Excel 1900 epoch (adjusting for Excel's 1900 leap-year bug) → `2025-07-04` |

**Ambiguous Date Safeguard (`DD/MM` vs `MM/DD`)**:
1. Default to Indian standard **`DD-MM-YYYY` / `DD/MM/YYYY`**.
2. Scan all rows: if any date has `firstPart <= 12` and `secondPart > 12` (e.g., `07/25/2025`), flag a **US-locale Excel re-save warning** and offer a one-click toggle (`DD/MM/YYYY` vs `MM/DD/YYYY`).
3. Always show a **Pre-Run Verification Preview** rendering parsed dates in unambiguous human format (`04 Jul 2025`) so the user visually confirms dates before running the backtest.

### 2.4 Row-Level Validation Rules

Invalid rows **never abort** the entire upload; they are isolated with a clear status and included in the **Errors & Warnings** view and export tab:
- Missing or unparseable `date` → `INVALID_ROW` (`"Invalid date format: '...'"`).
- Empty or invalid `symbol` → `INVALID_ROW` (`"Missing stock symbol"`).
- Duplicate `(date, symbol)` rows → **Evaluated independently** per confirmed requirement (each CSV row is its own trade), unless the monthly buy limit (§4.5) is on. A subtle informational badge notes if exact duplicates were present in the file.

---

## 3. NSE Symbol Normalization & Aliasing

Chartink outputs NSE trading symbols (e.g., `RELIANCE`, `M&M`, `BAJAJ-AUTO`, `ZOMATO`). Yahoo Finance requires the `.NS` suffix and URL-safe encoding.

### 3.1 Normalization Pipeline

Given raw CSV `symbol`:
1. Trim whitespace and strip surrounding quotes.
2. Convert to **UPPERCASE**.
3. Strip accidental exchange suffixes if the user edited the file: `.NS`, `.BO`, `-EQ`, `-BE`, `-BZ`, `-SM`, `-ST`.
4. Check curated **NSE Rename Alias Table** (`src/data/nseAliases.json`, also mirrored in `data/manifest.json` so alias updates roll out daily without a frontend rebuild). If matched, map to the current NSE symbol and attach a transparent note (e.g., `Mapped ZOMATO → ETERNAL`).
5. Look up the canonical symbol in `data/manifest.json` (`symbols` index) in **O(1)** before issuing any network request.
6. **Deterministic Static Filename Sanitization (`symbolToFileSlug`)**: Because static OHLC JSON files live on disk and Firebase Hosting CDN (`/data/ohlc/{SLUG}.json`), special characters like `&` can break file paths, shell globs, or query strings. Both the Python EOD pipeline and the React client use the exact same slug mapping (also confirmed inside `manifest.json`):
   - Replace `&` with `_AND_`
   - Preserve `[A-Z0-9_-]`; replace any other punctuation with `_`
   - Examples:
     - `RELIANCE` → `/data/ohlc/RELIANCE.json`
     - `M&M` → `/data/ohlc/M_AND_M.json` (fetched from Yahoo in GitHub Actions as `M&M.NS`)
     - `M&MFIN` → `/data/ohlc/M_AND_MFIN.json`
     - `J&KBANK` → `/data/ohlc/J_AND_KBANK.json`
     - `BAJAJ-AUTO` → `/data/ohlc/BAJAJ-AUTO.json`

### 3.2 Starter NSE Alias Table (`nseAliases.json`)

| Historical Chartink Symbol | Current NSE Symbol | Reason |
|---|---|---|
| `ZOMATO` | `ETERNAL` | Renamed to Eternal Ltd (2025) |
| `MCDOWELL-N` | `UNITDSPR` | Renamed to United Spirits Ltd |
| `L&TFH` | `LTF` | Renamed to L&T Finance Ltd |
| `MINDTREE` | `LTIM` | Merged into LTIMindtree |
| `CADILAHC` | `ZYDUSLIFE` | Renamed to Zydus Lifesciences |
| `INFRATEL` | `INDUSTOWER` | Merged into Indus Towers |
| `SRTRANSFIN` | `SHRIRAMFIN` | Merged into Shriram Finance |
| `MOTHERSUMI` | `MOTHERSON` | Renamed to Samvardhana Motherson |
| `NIITTECH` | `COFORGE` | Renamed to Coforge Ltd |
| `GMRINFRA` | `GMRAIRPORT` | Renamed to GMR Airports |
| `ADANITRANS` | `ADANIENSOL` | Renamed to Adani Energy Solutions |
| `TATACOFFEE` | `TATACONSUM` | Merged into Tata Consumer (note swap-ratio caveat) |

> **Delisted / Merged Stock Policy**: Do **not** silently fall back to `.BO` (BSE) or guess a parent ticker on a 404, because BSE numerical codes differ and merged-entity swap ratios distort pre-merger prices. Mark unresolved tickers explicitly as `SYMBOL_NOT_FOUND` with a helpful explanation.

---

## 4. Backtest Configuration & Mathematical Specification

### 4.1 User-Configurable Parameters

| Parameter | Type | Default | Allowed Range | Behavior |
|---|---|---|---|---|
| `targetPct` | `number` | `5` | `0.1` to `500` | Independent Target % above entry Close |
| `stoplossPct` | `number` | `5` | `0.1` to `99.9` | Independent Stoploss % below entry Close |
| `monthlyBuyLimit` | `boolean` | `false` | on / off | Buy each stock at most once a month (§4.5) |

Changing any of these re-runs the pure TypeScript engine locally over the already-fetched OHLC data in **< 10 ms** without making any network requests.

### 4.2 Trade Evaluation Rules

For each valid CSV row $r$ with canonical NSE symbol $S$ and entry date $d_0$:

1. **Historical Series**: Let $C(S) = [(d_1, O_1, H_1, L_1, C_1), \dots, (d_n, O_n, H_n, L_n, C_n)]$ be the strictly ascending daily **split-adjusted** NSE OHLC series for symbol $S$, filtered to exclude bars with `null` OHLC values.
2. **Entry Price Lookup**:
   - If $d_0 > \text{today}_{\text{IST}}$ → status = `FUTURE_DATE`.
   - Find index $k$ such that $d_k = d_0$.
   - If no bar exists for $d_0$ → status = `NON_TRADING_DATE` (weekend, NSE holiday, or pre-listing date).
   - Entry price is the NSE Close on $d_0$:
     $$P_{\text{entry}} = C_k$$
3. **Target & Stoploss Levels**:
   $$P_{\text{target}} = P_{\text{entry}} \times \left(1 + \frac{\text{targetPct}}{100}\right)$$
   $$P_{\text{SL}} = P_{\text{entry}} \times \left(1 - \frac{\text{stoplossPct}}{100}\right)$$
4. **Post-Entry Scan Window**:
   - Iterate strictly subsequent trading days $i = k+1, k+2, \dots, n$ (days with $d_i > d_0$, since entry occurs at the close of $d_0$).
   - If $k = n$ (entry date is today / latest available trading bar), there are no subsequent trading days yet → status = `OPEN`, `tradingDaysHeld = 0`, `calendarDaysHeld = 0`.
5. **Daily Intraday Touch Trigger Check**:
   - Using floating-point tolerance $\varepsilon = 10^{-9}$ to prevent binary precision misses (e.g., `100 * 1.05 = 105.00000000000001`):
     - `hitTarget` $= (H_i + \varepsilon \ge P_{\text{target}})$
     - `hitStoploss` $= (L_i - \varepsilon \le P_{\text{SL}})$
   - First day $i$ where `hitTarget || hitStoploss` resolves the trade:
     - `hitTarget && hitStoploss` → **`AMBIGUOUS`** (Both Hit on same day)
     - `hitTarget && !hitStoploss` → **`TARGET_HIT`**
     - `!hitTarget && hitStoploss` → **`STOPLOSS_HIT`**
   - If loop finishes with neither triggered → **`OPEN`**.

### 4.3 Per-Trade Output Metrics

| Metric | `TARGET_HIT` | `STOPLOSS_HIT` | `AMBIGUOUS` | `OPEN` | Error States |
|---|---|---|---|---|---|
| `hitDate` | $d_i$ | $d_i$ | $d_i$ | `null` | `null` |
| `tradingDaysHeld` | $i - k$ | $i - k$ | $i - k$ | $n - k$ | `null` |
| `calendarDaysHeld` | $\text{days}(d_i - d_0)$ | $\text{days}(d_i - d_0)$ | $\text{days}(d_i - d_0)$ | $\text{days}(d_n - d_0)$ | `null` |
| `exitOrCurrentPrice` | $P_{\text{target}}$ *(see gap note)* | $P_{\text{SL}}$ *(see gap note)* | `null` | $C_n$ (latest Close) | `null` |
| `returnPct` | $+\text{targetPct}$ | $-\text{stoplossPct}$ | `null` | $\frac{C_n - P_{\text{entry}}}{P_{\text{entry}}} \times 100$ | `null` |
| `gapFlag` | `true` if $O_i \ge P_{\text{target}}$ | `true` if $O_i \le P_{\text{SL}}$ | `true` if $O_i \ge P_{\text{target}}$ or $O_i \le P_{\text{SL}}$ | `false` | `false` |

> **Gap-Open Note**: When a stock gaps open above $P_{\text{target}}$ ($O_i > P_{\text{target}}$) or below $P_{\text{SL}}$ ($O_i < P_{\text{SL}}$), the trigger still evaluates to `TARGET_HIT` / `STOPLOSS_HIT` (since $H_i \ge O_i$ and $L_i \le O_i$). Standard `returnPct` reports the configured target/SL level (`+targetPct` / `-stoplossPct`) for clean consistency, while `gapFlag` and a `notes` annotation (e.g., `"Gap open at ₹1,082.00 (+8.2%)"`) alert the user to the actual opening fill price.

### 4.4 Aggregated Statistics (Per-Stock & Overall)

For any group of trades (single stock or entire CSV):

| Metric | Formula / Definition |
|---|---|
| `totalSignals` | Count of all CSV rows in the group |
| `targetHit` | Count of rows with `status === 'TARGET_HIT'` |
| `stoplossHit` | Count of rows with `status === 'STOPLOSS_HIT'` |
| `ambiguous` | Count of rows with `status === 'AMBIGUOUS'` |
| `open` | Count of rows with `status === 'OPEN'` |
| `errors` | Count of rows with `status ∈ {NON_TRADING_DATE, FUTURE_DATE, SYMBOL_NOT_FOUND, DATA_ERROR, INVALID_ROW}` |
| `skipped` | Count of rows with `status === 'SKIPPED'` (`0` unless `monthlyBuyLimit` is on) |
| `resolvedTrades` | `targetHit + stoplossHit` |
| `winRatePct` | `resolvedTrades > 0 ? (targetHit / resolvedTrades) * 100 : null` |
| `avgDaysToTarget` | Mean of `tradingDaysHeld` across `TARGET_HIT` rows (`null` if 0) |
| `avgDaysToStoploss` | Mean of `tradingDaysHeld` across `STOPLOSS_HIT` rows (`null` if 0) |
| `avgDaysToHit` | Mean of `tradingDaysHeld` across `TARGET_HIT` + `STOPLOSS_HIT` rows (`null` if 0) |
| `theoreticalExpectancyPct` | `resolvedTrades > 0 ? ((targetHit / resolvedTrades) * targetPct) - ((stoplossHit / resolvedTrades) * stoplossPct) : null` |

> **Why `AMBIGUOUS` is excluded from `resolvedTrades`**: Including ambiguous trades as either wins or losses biases the Win Rate artificially. Excluding them from the win-rate denominator while displaying the `Ambiguous` count prominently alongside Win Rate gives traders an honest, transparent picture.

### 4.5 Optional Monthly Buy Limit

Implemented in `src/engine/monthlyBuyLimit.ts` as a pass over the finished `TradeResult[]`. It is **off by default**; when off it does not run, and `runBacktest` is the same either way.

1. Per normalized symbol, signals are taken in ascending `entryDate` order (rows sharing a date keep file order). Output keeps the original row order.
2. A signal is bought if the symbol has no earlier buy, or if `entryDate >= addOneMonth(lastBuyDate)`. `addOneMonth` returns the same day next month, clamped to the month's last day (31 Jan → 28/29 Feb).
3. Any other signal becomes **`SKIPPED`**: price, hit and return fields are cleared, and `notes` names the buy that blocked it. The gap is measured from the last **buy**, so skipped signals never extend it.
4. `TARGET_HIT`, `STOPLOSS_HIT`, `AMBIGUOUS` and `OPEN` all count as buys. A trade that is still open does not block a new buy once the month has passed.
5. Error rows were never bought: they keep their error status and do not start a gap.
6. `SKIPPED` rows count in `totalSignals` and `skipped` only, never in `validTrades`, `resolvedTrades`, win rate, averages or expectancy.

---

## 5. Trade Outcome State Machine

The engine puts every input row in exactly one of nine deterministic states (the optional monthly buy limit in §4.5 can then replace a bought state with `SKIPPED`):

```mermaid
stateDiagram-v2
    [*] --> ValidateRow
    ValidateRow --> INVALID_ROW : Bad date or symbol
    ValidateRow --> FUTURE_DATE : Date > today IST
    ValidateRow --> LoadOHLC : Valid row

    LoadOHLC --> SYMBOL_NOT_FOUND : Absent from manifest
    LoadOHLC --> DATA_ERROR : Pending EOD / load fail
    LoadOHLC --> FindEntry : Series loaded

    FindEntry --> NON_TRADING_DATE : Entry date missing
    FindEntry --> ScanDays : Entry Close found

    ScanDays --> TARGET_HIT : High >= Target only
    ScanDays --> STOPLOSS_HIT : Low <= SL only
    ScanDays --> AMBIGUOUS : Both hit same day
    ScanDays --> OPEN : Neither hit by today
```

### Core Evaluation Reference Algorithm (TypeScript Pseudocode)

```ts
const EPS = 1e-9;

export function evaluateTrade(
  row: ParsedSignalRow,
  series: OhlcCandle[] | undefined,
  config: { targetPct: number; stoplossPct: number },
  todayIst: string
): TradeResult {
  if (row.parseError) return makeError(row, 'INVALID_ROW', row.parseError);
  if (row.date > todayIst) return makeError(row, 'FUTURE_DATE', 'Entry date is in the future');
  if (!series || series.length === 0) return makeError(row, 'SYMBOL_NOT_FOUND', 'No NSE price history found');

  const entryIdx = binarySearchDate(series, row.date);
  if (entryIdx === -1) {
    return makeError(row, 'NON_TRADING_DATE', 'Market closed (weekend/holiday) or pre-listing date');
  }

  const entryClose = series[entryIdx].close;
  const targetPrice = entryClose * (1 + config.targetPct / 100);
  const stoplossPrice = entryClose * (1 - config.stoplossPct / 100);

  for (let i = entryIdx + 1; i < series.length; i++) {
    const bar = series[i];
    const hitTarget = bar.high + EPS >= targetPrice;
    const hitSL = bar.low - EPS <= stoplossPrice;

    if (hitTarget && hitSL) {
      return makeResolved(row, 'AMBIGUOUS', entryClose, targetPrice, stoplossPrice, bar, i - entryIdx);
    }
    if (hitTarget) {
      return makeResolved(row, 'TARGET_HIT', entryClose, targetPrice, stoplossPrice, bar, i - entryIdx);
    }
    if (hitSL) {
      return makeResolved(row, 'STOPLOSS_HIT', entryClose, targetPrice, stoplossPrice, bar, i - entryIdx);
    }
  }

  const latestBar = series[series.length - 1];
  return makeOpen(row, entryClose, targetPrice, stoplossPrice, latestBar, series.length - 1 - entryIdx);
}
```

---

## 6. Critical Domain Edge-Case Matrix

| # | Edge Case | Risk if Unhandled | Specified Handling |
|---|---|---|---|
| 1 | **Stock splits & bonus issues** (e.g., 1:5 split after entry) | Raw NSE Bhavcopy drops price by 80% overnight, triggering false `STOPLOSS_HIT` on every split. | Daily Python pipeline downloads `yfinance` with `auto_adjust=False` and reads `Open`, `High`, `Low`, `Close` — where **all four OHLC fields are consistently split-adjusted** (same underlying Yahoo Chart v8 `quote` series). **Never** mix `Adj Close` (split + dividend adjusted) with `High`/`Low` (split-only). During incremental daily updates, if `actions=True` detects a new split on a ticker, automatically trigger a full 5-year re-fetch for that ticker so all historical bars stay uniformly adjusted. |
| 2 | **Same-day target & stoploss breach** | Daily candles cannot prove whether High or Low occurred first intraday. | Classify strictly as **`AMBIGUOUS`** (Both Hit). Record `hitDate` and `tradingDaysHeld`; exclude from Win Rate denominator; display count clearly. |
| 3 | **Gap-up / gap-down open** | Stock opens at +8% (above 5% target) or -7% (below 5% SL), or gaps above target then crashes below SL on the same day. | Satisfies `high >= target` / `low <= stoploss`. If only one side is breached, classify as `TARGET_HIT` / `STOPLOSS_HIT` and attach `gapFlag = true` with actual open price in `notes`. If both sides are breached on that day (even with a gap open), preserve the confirmed **`AMBIGUOUS`** rule and note `"Opened at ₹X (gap) and breached both levels same day"`. |
| 4 | **Weekend / NSE holiday / pre-listing entry date** | Exact date not found in OHLC series. | Classify as **`NON_TRADING_DATE`** with nearest prior/next NSE trading day noted in the message. Never silently shift the user's entry date without consent. |
| 5 | **Entry date is latest EOD trading day** (`d0 === manifest.lastTradingDate`) | No trading day strictly after $d_0$ exists yet. | Classify as **`OPEN`** with `tradingDaysHeld = 0`, `returnPct = 0%`. |
| 6 | **Run during live NSE hours (09:15–15:30 IST) or before 16:45 IST EOD refresh** | Today's closing bar has not been published yet; intraday prices are incomplete. | Dataset strictly serves finalized **NSE EOD candles** through `manifest.lastTradingDate` — eliminating unstable intraday noise. Display an info badge: *"Data updated through {lastTradingDate} (NSE EOD). Today's close publishes daily after 4:30 PM IST."* Any CSV row dated today prior to the 16:30 IST refresh receives status `DATA_ERROR` with a clear note: *"Pending today's NSE EOD close (updates ~4:30 PM IST)"*. |
| 7 | **Future entry dates** | Typo or Excel date swap (`MM/DD` read as future date). | Classify as **`FUTURE_DATE`**. If multiple future dates appear, suggest checking the `DD/MM` vs `MM/DD` toggle. |
| 8 | **Missing / delisted / brand-new IPO tickers** | Entire backtest crashes on one 404 or wastes requests on dead symbols. | Check `manifest.json` (`aliases` → `symbols`) in **O(1)** before fetching. If absent (delisted stock or brand-new IPO prior to next daily sync), classify only that ticker's rows as **`SYMBOL_NOT_FOUND`** with zero network 404s while all other stocks succeed. |
| 9 | **Ampersand & hyphenated NSE symbols** (`M&M`, `M&MFIN`, `BAJAJ-AUTO`) | Unsanitized `&` breaks static file paths or URL parameters. | Use deterministic `symbolToFileSlug()` (`M&M` → `/data/ohlc/M_AND_M.json`) indexed in `manifest.json`; Python `yfinance` fetches `M&M.NS` directly. |
| 10 | **Repeated signals for same stock** | Deduplicating rows drops valid re-entries; re-fetching per row wastes bandwidth. | Download `/data/ohlc/{SLUG}.json` **once per unique normalized symbol** (or read from IndexedDB), then evaluate **every CSV row independently**. Users who don't want repeat buys can turn on the monthly buy limit (§4.5). |
| 11 | **Null / missing OHLC bars on halt days** | `null >= targetPrice` coerces `null` to `0` in JS (`0 <= stoplossPrice` becomes `true`!). | Strip any candle where `open`, `high`, `low`, or `close` is `null`, `NaN`, or `<= 0` during the daily Python EOD build **and** guard in the TypeScript engine. |
| 12 | **Excel CSV re-save date mangling** | `DD-MM-YYYY` turns into `DD/MM/YYYY`, `DD-MMM-YY`, timestamps, or Excel serial numbers. | Support all 6 formats in parser + show human-readable Pre-Run Preview (`04 Jul 2025`) before running. |

---

## 7. Static Market-Data Contract (`GET /data/manifest.json` & `GET /data/ohlc/{SLUG}.json`)

Because the architecture runs with **zero serverless functions** on **Firebase Hosting (Spark Plan)**, all historical NSE data is pre-generated daily after market close by GitHub Actions and served as static, Brotli-compressed JSON files from the **same custom domain** (eliminating CORS, cold starts, and Yahoo runtime rate limits completely).

### 7.1 Manifest Endpoint (`GET /data/manifest.json`)

Fetched once per page session (~25 KB raw, **~7 KB Brotli**). Acts as the authoritative symbol registry, alias directory, and cache-invalidation key.

```json
{
  "schemaVersion": 1,
  "dataVersion": "2026-12-22T11:14:22Z",
  "updatedAtIst": "2026-12-22 16:44 IST",
  "lastTradingDate": "2026-12-22",
  "lookbackYears": 5,
  "symbolCount": 2118,
  "aliases": {
    "ZOMATO": "ETERNAL",
    "MCDOWELL-N": "UNITDSPR",
    "L&TFH": "LTF",
    "MINDTREE": "LTIM"
  },
  "slugOverrides": {
    "M&M": "M_AND_M",
    "M&MFIN": "M_AND_MFIN",
    "J&KBANK": "J_AND_KBANK"
  },
  "symbols": [
    "20MICRONS",
    "360ONE",
    "ABB",
    "BAJAJ-AUTO",
    "ETERNAL",
    "M&M",
    "RELIANCE",
    "TCS"
  ]
}
```

- **Why `symbols` array + `slugOverrides` map?** Over 99% of NSE symbols are already filename-safe (`RELIANCE`, `TCS`, `BAJAJ-AUTO`). Listing canonical symbols in a compact sorted array plus a tiny `slugOverrides` object for the ~10 symbols containing `&` keeps `manifest.json` under ~7 KB over the wire while still guaranteeing 100% deterministic URL resolution:
  ```ts
  const slug = manifest.slugOverrides[symbol] ?? symbolToFileSlug(symbol);
  const url = `/data/ohlc/${slug}.json?v=${manifest.lastTradingDate}`;
  ```
- **Missing Symbol Short-Circuit**: Before making any fetch, check `manifest.symbols` (loaded into a JS `Set`). Any ticker not present in the set is immediately classified as `SYMBOL_NOT_FOUND` with zero HTTP traffic.

### 7.2 Per-Symbol OHLC File (`GET /data/ohlc/{SLUG}.json`)

One compact JSON file per active NSE stock (~15 KB raw for 5 years / ~1,250 trading days → **~4–5 KB Brotli-compressed** over Firebase CDN). Positional tuples `[date, open, high, low, close]` cut JSON payload size by ~60% compared to keyed objects.

```json
{
  "s": "RELIANCE",
  "y": "RELIANCE.NS",
  "u": "2026-12-22",
  "c": [
    ["2021-12-22", 1183.5, 1191.0, 1176.25, 1184.9],
    ["2021-12-23", 1189.0, 1196.4, 1181.1, 1182.75]
  ]
}
```

| Field | Meaning | Notes |
|---|---|---|
| `s` | Canonical NSE symbol | Uppercase, e.g., `"RELIANCE"`, `"M&M"` |
| `y` | Source provider ticker | E.g., `"RELIANCE.NS"` (audit metadata) |
| `u` | Latest trading date in file | ISO `YYYY-MM-DD` (IST trading calendar) |
| `c` | Candles array | Strictly ascending `[date, open, high, low, close]`, split-adjusted, rounded to 2 decimal places (`0.05` NSE tick-safe; 4 dp allowed for tiny penny stocks `< ₹10`) |

### 7.3 Static Fetching & Error Handling

| Condition | Client Behavior |
|---|---|
| Symbol present in `manifest.symbols` & cached in IndexedDB with matching `u === manifest.lastTradingDate` | Read from IndexedDB in ~1 ms (**0 bytes network transfer**) |
| Symbol present in `manifest.symbols` & uncached/stale | Fetch `/data/ohlc/{SLUG}.json?v={lastTradingDate}` via HTTP/2 pool (**max 12 concurrent requests**); persist to IndexedDB |
| Symbol absent from `manifest.symbols` (after checking `manifest.aliases`) | Immediately classify rows as `SYMBOL_NOT_FOUND` (0 HTTP requests) |
| Transient network drop / timeout on a file | Auto-retry once with 500 ms backoff; if still failing, mark as `DATA_ERROR` and expose **"Retry Failed (N)"** button |

---

## 8. Multi-Layer Caching & Spark Bandwidth Optimization

Firebase Hosting Spark Plan provides **10 GB storage** (our ~2,100 NSE JSON files use only **~30 MB**, < 0.3% of quota) and **360 MB/day free transfer**. Our 2-layer caching strategy keeps bandwidth consumption minimal:

### 8.1 Cache Layers

| Layer | Storage | Key Format | Invalidation Policy |
|---|---|---|---|
| **L1 — Browser Cache** | **IndexedDB** (`chartink-analyzer-db`, store `ohlc_v1`) | `{canonicalSymbol}` | Checked against `manifest.lastTradingDate` on every run; valid until the next post-market EOD deploy (~24h weekdays, ~72h weekends) |
| **L2 — CDN Edge Cache** | **Firebase Hosting Global CDN** (automatic Brotli + HTTP/2) | `/data/ohlc/{SLUG}.json?v={lastTradingDate}` | Immutable per `v={lastTradingDate}` query string; `manifest.json` uses short `max-age=300` (5 min) so clients pick up the 16:45 IST daily deploy promptly |

### 8.2 `firebase.json` Cache-Control Header Rules

```json
{
  "hosting": {
    "public": "dist",
    "cleanUrls": true,
    "headers": [
      {
        "source": "/data/manifest.json",
        "headers": [{ "key": "Cache-Control", "value": "public, max-age=300, s-maxage=300" }]
      },
      {
        "source": "/data/ohlc/**",
        "headers": [{ "key": "Cache-Control", "value": "public, max-age=86400, s-maxage=86400" }]
      },
      {
        "source": "/assets/**",
        "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
      }
    ]
  }
}
```

### 8.3 Daily Bandwidth Math (Spark 360 MB/day Cap)
- **Cold 200-stock backtest**: ~150 KB app bundle + ~7 KB `manifest.json` + (200 × ~4.5 KB Brotli) ≈ **~1.05 MB total**.
- **Warm same-day re-run (different CSV with overlapping stocks or new Target/SL %)**: **0 bytes** for cached stocks (~7 KB for `manifest.json` check only).
- **Daily Capacity on $0 Spark Plan**: **~300–350+ completely cold 200-stock runs per day** (and effectively unlimited warm/repeat runs).

---

## 9. UI/UX Wireflow for Non-Tech Users

The UI is designed around **zero-jargon clarity** and **progressive disclosure** across 4 clean steps:

```mermaid
flowchart LR
    S1[1. Upload CSV/XLSX<br/>or Try Sample] --> S2[2. Preview & Config<br/>Target % / SL %]
    S2 --> S3[3. Load EOD Prices<br/>IndexedDB + CDN <1s]
    S3 --> S4[4. Interactive Report<br/>KPIs, Tables, Export]
    S4 -. Instant <10ms<br/>Recalc .-> S4
```

### Step-by-Step UX Requirements

1. **Step 1 — Upload Screen**:
   - Large drag-and-drop dropzone accepting `.csv`, `.xlsx`, `.xls`.
   - **"Load Sample Chartink CSV"** button (50 realistic NSE rows across 15 stocks) so first-time users can test the app in one click.
   - Subtle data freshness pill in header: *"NSE EOD Data: Updated 22 Dec 2026, 4:44 PM IST"*.
   - Privacy reassurance note: *"Your file never leaves your browser. Backtesting runs 100% locally on your device."*
2. **Step 2 — Pre-Run Preview & Config Bar**:
   - Displays summary pill: `428 rows · 142 unique NSE stocks · 12 Jan 2023 to 22 Dec 2026`.
   - Shows first 8 parsed rows with human-formatted dates (`12 Jan 2023`), normalized symbols (`ZOMATO → ETERNAL`), and any warnings (e.g., invalid rows, symbols not in `manifest.json`, or date-format toggle).
   - Prominent **Target %** (default `5%`) and **Stoploss %** (default `5%`) inputs with quick preset chips (`3%`, `5%`, `10%`, `15%`).
   - Primary CTA button: **"Analyze Backtest"**.
3. **Step 3 — Fast EOD Price Load**:
   - Checks L1 IndexedDB first; downloads only uncached/stale symbols from `/data/ohlc/{SLUG}.json` using an HTTP/2 concurrency pool of 12 parallel requests.
   - Brief progress bar: `"Loading NSE prices: 142 / 142 stocks (46 from local cache)"` — typically completes in **< 1 second** on broadband.
   - If a network glitch drops any file, show a **"Retry Failed (N)"** button without losing already-loaded stocks.
4. **Step 4 — Interactive Results Dashboard**:
   - **Sticky Parameter Bar**: Users can change Target % or Stoploss % directly on the results page and watch every KPI card and table update live in **< 10 ms**!
   - **Top KPI Summary Cards**:
     - Total Signals & Valid Trades
     - Target Hit (count & % of valid)
     - Stoploss Hit (count & % of valid)
     - Win Rate % (with tooltip: `Target Hit ÷ (Target Hit + Stoploss Hit)`)
     - Ambiguous & Open Trades
     - Avg Days to Target vs Avg Days to Stoploss (trading days)
   - **Three Result Tabs**:
     - **Tab 1: Per-Stock Summary** (default) — Search by stock/sector, filter by Market Cap, sort by any column (Win Rate, Target Hits, Total Signals, Avg Days). Clicking a stock row filters Tab 2 to that stock.
     - **Tab 2: Trade Details** — Every individual CSV row with status color badges (Green = Target Hit, Red = Stoploss Hit, Amber = Ambiguous, Blue = Open, Gray = Error), filterable by Status or Stock.
     - **Tab 3: Errors & Warnings** — Actionable breakdown of `NON_TRADING_DATE`, `SYMBOL_NOT_FOUND`, `INVALID_ROW`, and symbol alias mappings.
   - **Export Toolbar**:
     - **Download Excel Report (`.xlsx`)** (primary CTA — multi-sheet formatted workbook)
     - **Download Stock Summary (`.csv`)**
     - **Download Trade Details (`.csv`)**

---

## 10. CSV & Multi-Sheet Excel (`.xlsx`) Export Schema

All exports are generated **100% client-side** (zero server upload). Filenames include parameters and timestamp:  
`chartink-backtest-T5-SL5-2026-12-22.xlsx`, or `chartink-backtest-T5-SL5-once-a-month-2026-12-22.xlsx` when the monthly buy limit is on.

### 10.1 Multi-Sheet Excel Workbook Structure

| Sheet # | Sheet Name | Contents |
|---|---|---|
| 1 | `Overview` | Metadata (source filename, generated timestamp IST, NSE EOD data cutoff date, Target %, Stoploss %, evaluation basis, and the buy limit when on) + Overall Summary KPIs + plain-English metric definitions |
| 2 | `Stock Summary` | One row per unique stock, sorted by `Total Signals` descending |
| 3 | `Trade Details` | One row per input CSV row in original order, with full pricing & outcome audit trail |
| 4 | `Errors & Warnings` | Filtered list of error rows (`NON_TRADING_DATE`, `SYMBOL_NOT_FOUND`, `FUTURE_DATE`, `INVALID_ROW`, `DATA_ERROR`) plus any symbol alias renames applied |

### 10.2 `Stock Summary` Columns (Excel Sheet 2 & Stock Summary CSV)

| Column | Type | Example |
|---|---|---|
| `Symbol` | Text | `RELIANCE` |
| `Yahoo Symbol` | Text | `RELIANCE.NS` |
| `Sector` | Text | `Oil Gas & Consumable Fuels` |
| `Market Cap` | Text | `Large Cap` |
| `Total Signals` | Integer | `12` |
| `Target Hit` | Integer | `7` |
| `Stoploss Hit` | Integer | `3` |
| `Ambiguous (Both Hit)` | Integer | `1` |
| `Open` | Integer | `1` |
| `Errors` | Integer | `0` |
| `Win Rate (%)` | Decimal (2 dp) | `70.00` |
| `Avg Days to Target` | Decimal (1 dp) | `8.4` |
| `Avg Days to Stoploss` | Decimal (1 dp) | `5.3` |
| `Avg Days to Hit` | Decimal (1 dp) | `7.5` |
| `Skipped` *(only when the monthly buy limit is on)* | Integer | `2` |

### 10.3 `Trade Details` Columns (Excel Sheet 3 & Trade Details CSV)

| Column | Type | Example |
|---|---|---|
| `Row #` | Integer | `2` |
| `Entry Date` | Date (`YYYY-MM-DD`) | `2025-07-04` |
| `Raw Symbol` | Text | `ZOMATO` |
| `Normalized Symbol` | Text | `ETERNAL` |
| `Market Cap` | Text | `Large Cap` |
| `Sector` | Text | `Consumer Services` |
| `Entry Close (₹)` | Decimal (2 dp) | `245.50` |
| `Target Price (₹)` | Decimal (2 dp) | `257.78` |
| `Stoploss Price (₹)` | Decimal (2 dp) | `233.23` |
| `Status` | Text | `TARGET_HIT` |
| `Hit Date` | Date (`YYYY-MM-DD`) | `2025-07-11` |
| `Trading Days Held` | Integer | `5` |
| `Calendar Days Held` | Integer | `7` |
| `Exit / Current Price (₹)` | Decimal (2 dp) | `257.78` |
| `Return (%)` | Decimal (2 dp) | `5.00` |
| `Gap Open Flag` | Boolean | `FALSE` |
| `Notes` | Text | `Mapped ZOMATO -> ETERNAL.NS` |

> **CSV Encoding Note**: Prefix exported `.csv` files with UTF-8 BOM (`\uFEFF`) so Microsoft Excel on Windows displays `₹` and text columns cleanly without encoding glitches.
