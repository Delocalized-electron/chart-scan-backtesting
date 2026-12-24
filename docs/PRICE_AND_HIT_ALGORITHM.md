# Price & Hit Calculation Algorithm

> **Project**: Chartink Backtest Target/Stoploss Analyzer  
> **Scope**: Exact, code-accurate specification of historical price preparation, entry resolution, Target/Stoploss hit detection, and KPI aggregation  
> **Authoritative Implementation**: [`scripts/providers/yahoo_provider.py`](../scripts/providers/yahoo_provider.py) · [`scripts/fetch_ohlc.py`](../scripts/fetch_ohlc.py) · [`src/engine/backtestEngine.ts`](../src/engine/backtestEngine.ts) · [`src/engine/aggregator.ts`](../src/engine/aggregator.ts)  
> **Related Docs**: [README](../README.md) · [Specification](./SPECIFICATION.md) · [Architecture & Cost](./ARCHITECTURE_AND_COST.md) · [Implementation Plan](./IMPLEMENTATION_PLAN.md) · [User Guide](./USER_GUIDE.md)

---

## 1. Overview & Pipeline Summary

Every Chartink signal row passes through a deterministic, six-stage pipeline: daily post-market Python scripts prepare split-adjusted NSE OHLC JSON files, and the client-side TypeScript engine evaluates each signal row independently against its stock's sanitized daily candles before aggregating per-stock and overall KPIs.

```mermaid
flowchart LR
    A[yfinance NSE OHLC<br/>auto_adjust=False] --> B[Split Check, IST Date<br/>& NSE Rounding]
    B --> C[Static JSON Files<br/>/data/ohlc/SLUG.json]
    C --> D[decodeOhlcFile &<br/>Sanitize WeakMap]
    D --> E[Pre-Checks:<br/>Row / Date / Data]
    E --> F[binarySearchDate<br/>Entry Close]
    F --> G[Compute Target &<br/>Stoploss Levels]
    G --> H[Scan i = entryIdx + 1<br/>High/Low + EPS]
    H --> I[TARGET_HIT /<br/>STOPLOSS_HIT]
    H --> J[AMBIGUOUS<br/>Both Same Day]
    H --> K[OPEN<br/>Mark-to-Market]
    I & J & K --> L[Aggregate Per-Stock<br/>& Overall KPIs]
```

---

## 2. Stage 1: Historical Price Sourcing, Split Adjustment & Rounding

Price integrity starts offline in the daily GitHub Actions EOD pipeline (`scripts/providers/yahoo_provider.py` and `scripts/fetch_ohlc.py`) and is reinforced on the client inside `src/engine/backtestEngine.ts`.

### 2.1 `yfinance` Download Parameters (`YahooDataProvider._download_chunk`)

Symbols are downloaded in throttled chunks (`chunk_size = 50`, `pause_seconds = 1.5`, `max_retries = 2`) with `.NS` appended (`{SYMBOL}.NS`):

```python
yf.download(
    tickers=yahoo_tickers if len(yahoo_tickers) > 1 else yahoo_tickers[0],
    period=period,          # "7d" for incremental runs, "5y" for initial/split re-fetch
    interval="1d",
    auto_adjust=False,      # Keeps Open/High/Low/Close split-adjusted only
    actions=True,           # Exposes the "Stock Splits" column for split detection
    group_by="ticker",
    progress=False,
    threads=True,
)
```

### 2.2 Why Split-Adjusted OHLC (Never `Adj Close`)

`extract_symbol_series_from_dataframe()` strictly extracts **`Open`, `High`, `Low`, `Close`** and ignores **`Adj Close`**:

- With `auto_adjust=False`, Yahoo Finance returns **`Open`, `High`, `Low`, and `Close` all adjusted uniformly for stock splits and bonus issues**, while excluding cash dividend adjustments.
- Because entry (`Close`) and post-entry triggers (`High`, `Low`) share the exact same split-adjusted scale, a 1:5 split or 1:1 bonus never creates a phantom -50% to -80% overnight crash.
- Mixing `Adj Close` (split **and** dividend adjusted) with `High`/`Low` (split-only) would systematically distort the entry-to-High/Low ratio and produce false Target/Stoploss hits.

### 2.3 IST Date Normalization, Invalid-Bar Filtering & NSE Rounding

Each row in the ticker DataFrame passes through three deterministic cleanup steps:

1. **IST Calendar Date Conversion (`_timestamp_to_ist_iso`)**:
   - Any timezone-aware timestamp is converted via `tz_convert("Asia/Kolkata")` and formatted as ISO `YYYY-MM-DD`.
   - Duplicate dates are collapsed via a date map (`by_date[date_str]`), then emitted in strictly ascending date order.
2. **Invalid-Bar Filtering (`_is_valid_price` & `sanitize_candles`)**:
   - A candle is kept **only** if all four prices (`Open`, `High`, `Low`, `Close`) are finite numbers strictly greater than `0.0`.
   - Any `None`, `NaN`, `Infinity`, non-numeric, `0`, or negative value drops the bar completely so halt/missing candles can never coerce to `0` and falsely trigger a stoploss.
3. **NSE Price Rounding (`round_nse_price`)**:
   ```python
   def round_nse_price(value: float) -> float:
       return round(value, 4) if value < 10.0 else round(value, 2)
   ```
   - **Prices `< ₹10.00`**: rounded to **4 decimal places** to preserve sub-paisa precision for low-priced stocks.
   - **Prices `>= ₹10.00`**: rounded to **2 decimal places** (compatible with NSE's ₹0.05 tick size while keeping static JSON files compact at ~15 KB raw / ~4.5 KB Brotli).

### 2.4 Incremental 7-Day Merge & Automatic 5-Year Split Re-Fetch (`run_pipeline`)

- For symbols with an existing valid `/data/ohlc/{SLUG}.json`, `run_pipeline()` fetches only `period="7d"` (`incremental_list`) and merges new candles into existing history via `merge_candles(existing_candles, incoming_candles)` (newer bars overwrite overlapping dates, then sorted ascending).
- **Automatic Split Protection**: `extract_symbol_series_from_dataframe()` checks the `"Stock Splits"` column on every bar. If any finite value satisfies `split_val != 0.0`, `has_split_event = True` is flagged with the affected `split_dates`. `run_pipeline()` immediately moves that ticker into `split_refetch_list` and re-downloads the full **`period="5y"`** (`LOOKBACK_YEARS = 5`) history so every prior candle is rewritten on the new post-split scale.
- **90% Safety Gate**: Before writing any `/data/ohlc/{SLUG}.json` or `manifest.json`, `run_pipeline()` enforces `valid_count >= ceil(len(symbols) * 0.90)` (`SAFETY_GATE_MIN_RATIO = 0.90`), aborting cleanly if upstream Yahoo data suffers a widespread outage.

### 2.5 Client-Side Decoding, Sanitization & `WeakMap` Cache (`src/engine/backtestEngine.ts`)

When the browser loads `/data/ohlc/{SLUG}.json`:

1. `decodeOhlcFile(payload)` converts each compact 5-element tuple `[date, open, high, low, close]` from `payload.c` into an `OhlcCandle` object and passes it through `sanitizeOhlcSeries()`.
2. `sanitizeOhlcSeries(series)` defensively enforces `isValidCandle(bar)` (`date.length === 10` and `open, high, low, close` are numbers with `0 < v < Infinity`, which also rejects `NaN`) and strictly ascending `date` ordering (sorting only if out-of-order bars are found).
3. **`WeakMap` Fast Path (`sanitizedSeriesCache`)**: Results are memoized in a `WeakMap<readonly OhlcCandle[], SanitizedCacheEntry>` validated by `(length, firstDate, lastDate)`. When a user changes Target % or Stoploss % in the UI, `sanitizeOhlcSeries()` returns the cached array in $O(1)$ without rescanning ~1,250 candles per stock. Inside `runBacktest()`, a per-run `sanitizedMap` also ensures each unique symbol is sanitized at most once across repeated CSV rows.

---

## 3. Stage 2: Entry Price & Pre-Check Resolution

`evaluateTradeWithSanitizedSeries()` in `src/engine/backtestEngine.ts` executes an exact ordered validation sequence before touching price math. The **first** matching guard terminates the row immediately:

| Order | Guard Condition | Resulting Status | Notes / Message |
|---|---|---|---|
| **1** | `row.parseError \|\| !row.date \|\| !row.symbol` | `INVALID_ROW` | `row.parseError ?? "Invalid input row"` |
| **2** | `row.date > todayIst` | `FUTURE_DATE` | `"Entry date is in the future"` |
| **3** | `failedSymbols?.has(row.symbol)` | `DATA_ERROR` | `"Failed to load NSE price history for {symbol}"` |
| **4** | `!sanitizedSeries \|\| sanitizedSeries.length === 0` | `SYMBOL_NOT_FOUND` | `"No NSE price history found for {symbol}"` |
| **5** | `binarySearchDate(sanitizedSeries, row.date)` returns `index === -1` **AND** `lastTradingDate && row.date === todayIst && row.date > lastTradingDate && !isWeekendIsoDate(row.date)` | `DATA_ERROR` | `"Pending today's NSE EOD close (updates ~4:30 PM IST)"` |
| **6** | `binarySearchDate(sanitizedSeries, row.date)` returns `index === -1` (all other cases) | `NON_TRADING_DATE` | Nearest trading day note via `buildNonTradingDateNote()` |

### Binary Search & Nearest-Day Diagnostics (`binarySearchDate`)

Because `sanitizedSeries` is guaranteed date-ascending (ISO `YYYY-MM-DD` strings sort identically lexicographically and chronologically), entry lookup uses an $O(\log N)$ binary search with unsigned right shift (`mid = (lo + hi) >>> 1`):

- **Found (`index >= 0`)**: Sets the trade's entry price strictly to that date's NSE Closing Price:
  $$\text{entryClose} = \text{sanitizedSeries}[\text{entryIdx}].\text{close}$$
- **Not Found (`index === -1`)**: Returns `insertionIndex = lo`, which `buildNonTradingDateNote()` uses to produce an actionable message:
  - `insertionIndex === 0` → `"Pre-listing date or before available history (first NSE bar: {series[0].date})"`
  - Both `series[insertionIndex - 1]` and `series[insertionIndex]` exist → `"Market closed (weekend/holiday) on {entryDate}. Nearest NSE trading days: {prior} (prior), {next} (next)"`
  - Only `series[insertionIndex - 1]` exists → `"Market closed (weekend/holiday) on {entryDate}. Nearest prior NSE trading day: {prior}"`

*(Any alias rename note such as `Mapped ZOMATO -> ETERNAL` is preserved and prepended with `"; "` via `joinNotes()` on both error and evaluated rows.)*

---

## 4. Stage 3: Target & Stoploss Price Formulas

Given `entryClose`, `config.targetPct`, and `config.stoplossPct` (both independent, defaulting to `5`):

$$\text{targetPrice} = \text{entryClose} \times \left(1 + \frac{\text{targetPct}}{100}\right)$$

$$\text{stoplossPrice} = \text{entryClose} \times \left(1 - \frac{\text{stoplossPct}}{100}\right)$$

Both thresholds are retained at full IEEE-754 double precision in `backtestEngine.ts` (never prematurely rounded) so boundary checks match exact percentage moves.

### Floating-Point Tolerance (`EPS = 1e-9`)

Binary floating-point arithmetic can introduce ~`10⁻¹⁴` representation errors that break naive `>=` / `<=` boundary comparisons on exact percentage touches:

| Side | Concrete IEEE-754 Example | Exact Binary Value in JS | Naive Check | With `EPS = 1e-9` |
|---|---|---|---|---|
| **Stoploss** | `entryClose = 100.10`, `stoplossPct = 5` (exact SL = `95.095`) | `100.10 * (1 - 5/100)` = `95.0949999999999846523` | `95.095 <= sl` → **`false`** *(missed hit!)* | `95.095 - 1e-9 <= sl` → **`true`** |
| **Target** | `entryClose = 100.00`, `targetPct = 10` (exact Target = `110.00`) | `100 * (1 + 10/100)` = `110.000000000000014211` | `110.00 >= target` → **`false`** *(missed hit!)* | `110.00 + 1e-9 >= target` → **`true`** |
| **Target** | `entryClose = 100.10`, `targetPct = 5` (exact Target = `105.105`) | `100.10 * (1 + 5/100)` = `105.105000000000003979` | Safe only when literal matches exact rounded float | `bar.high + 1e-9 >= target` → **`true`** |

Because `EPS = 1e-9` is five orders of magnitude smaller than the smallest rounded price unit (`0.0001` for sub-₹10 stocks, `0.01` for `>= ₹10` stocks), it eliminates IEEE-754 boundary misses without ever triggering a false hit on a genuine near-miss.

---

## 5. Stage 4: Post-Entry Hit Detection Algorithm

### 5.1 Why Entry Day Itself Is Excluded (`i = entryIdx + 1`)

Because trade entry occurs at the **NSE Closing Price** of `entryDate` (`sanitizedSeries[entryIdx]`), the intraday `High` and `Low` recorded on `entryDate` already occurred **before** the position was entered. Therefore, hit evaluation begins strictly on the next NSE trading day:

```ts
for (let i = entryIdx + 1; i < sanitizedSeries.length; i++)
```

If `entryIdx === sanitizedSeries.length - 1` (the entry date is the latest available EOD candle), the loop performs 0 iterations and falls straight through to **`OPEN`** with `tradingDaysHeld = 0` and `returnPct = 0`.

### 5.2 Exact Algorithm Pseudocode (Matches `evaluateTradeWithSanitizedSeries`)

```ts
const entryClose = sanitizedSeries[entryIdx].close;
const targetPrice = entryClose * (1 + config.targetPct / 100);
const stoplossPrice = entryClose * (1 - config.stoplossPct / 100);

for (let i = entryIdx + 1; i < sanitizedSeries.length; i++) {
  const bar = sanitizedSeries[i];
  const hitTarget   = bar.high + EPS >= targetPrice;
  const hitStoploss = bar.low  - EPS <= stoplossPrice;

  if (!hitTarget && !hitStoploss) continue;

  const tradingDaysHeld  = i - entryIdx;
  const calendarDaysHeld = calendarDaysBetween(row.date, bar.date);
  const gapUp            = bar.open + EPS >= targetPrice;
  const gapDown          = bar.open - EPS <= stoplossPrice;
  const openReturnPct    = ((bar.open - entryClose) / entryClose) * 100;

  if (hitTarget && hitStoploss) {
    // 1) Both levels breached on the same trading day -> AMBIGUOUS
    return { status: 'AMBIGUOUS', hitDate: bar.date, tradingDaysHeld, calendarDaysHeld,
             exitOrCurrentPrice: null, returnPct: null, gapFlag: gapUp || gapDown, ... };
  }
  if (hitTarget) {
    // 2) Only Target breached -> TARGET_HIT
    return { status: 'TARGET_HIT', hitDate: bar.date, tradingDaysHeld, calendarDaysHeld,
             exitOrCurrentPrice: targetPrice, returnPct: config.targetPct, gapFlag: gapUp, ... };
  }
  // 3) Only Stoploss breached -> STOPLOSS_HIT
  return { status: 'STOPLOSS_HIT', hitDate: bar.date, tradingDaysHeld, calendarDaysHeld,
           exitOrCurrentPrice: stoplossPrice, returnPct: -config.stoplossPct, gapFlag: gapDown, ... };
}

// 4) Neither level breached through the latest EOD bar -> OPEN
const latestBar        = sanitizedSeries[sanitizedSeries.length - 1];
const tradingDaysHeld  = sanitizedSeries.length - 1 - entryIdx;
const calendarDaysHeld = calendarDaysBetween(row.date, latestBar.date);
const returnPct        = ((latestBar.close - entryClose) / entryClose) * 100;
return { status: 'OPEN', hitDate: null, tradingDaysHeld, calendarDaysHeld,
         exitOrCurrentPrice: latestBar.close, returnPct, gapFlag: false, ... };
```

### 5.3 Gap-Open Detection & Outcome Decision Matrix

| Condition on First Trigger Day $i$ | `status` | `hitDate` | `tradingDaysHeld` | `calendarDaysHeld` | `exitOrCurrentPrice` | `returnPct` | `gapFlag` | Generated `notes` |
|---|---|---|---|---|---|---|---|---|
| `hitTarget && hitStoploss` | **`AMBIGUOUS`** | `bar.date` | `i - entryIdx` | `days(row.date, bar.date)` | `null` | `null` | `gapUp \|\| gapDown` | If `gapFlag`: `"Opened at ₹X (gap ±Y%) and breached both levels same day"`; else `"Target and stoploss both breached on same trading day"` |
| `hitTarget && !hitStoploss` | **`TARGET_HIT`** | `bar.date` | `i - entryIdx` | `days(row.date, bar.date)` | `targetPrice` | `+config.targetPct` | `gapUp` (`bar.open + EPS >= targetPrice`) | If `gapUp`: `"Gap open at ₹X (+Y%)"`; else `""` |
| `!hitTarget && hitStoploss` | **`STOPLOSS_HIT`** | `bar.date` | `i - entryIdx` | `days(row.date, bar.date)` | `stoplossPrice` | `-config.stoplossPct` | `gapDown` (`bar.open - EPS <= stoplossPrice`) | If `gapDown`: `"Gap open at ₹X (-Y%)"`; else `""` |
| Loop finishes (no hit) | **`OPEN`** | `null` | `(len - 1) - entryIdx` | `days(row.date, latestBar.date)` | `latestBar.close` | `((latestBar.close - entryClose) / entryClose) * 100` | `false` | `""` *(or `row.aliasNote` if renamed)* |

> **Gap-Open Note**: When a stock gaps open above `targetPrice` (`gapUp = true`) or below `stoplossPrice` (`gapDown = true`), `bar.high >= bar.open` and `bar.low <= bar.open` guarantee the trigger fires. If both levels are breached on that same day—even after a gap open—the engine **still classifies the trade as `AMBIGUOUS`** and records the gap open price in `notes`.

---

## 6. Stage 5: Worked Numerical Examples

All examples below use **Target = 5%**, **Stoploss = 5%** unless noted otherwise.

### Example 1: Clean `TARGET_HIT` (Intraday High Touch, No Gap)

**Signal**: `RELIANCE` on `2025-07-04` (Friday). `entryClose = ₹1,000.00` → `targetPrice = ₹1,050.00`, `stoplossPrice = ₹950.00`.

| Index | Date | Open | High | Low | Close | `hitTarget` (`H >= 1050`) | `hitStoploss` (`L <= 950`) | Action |
|---|---|---|---|---|---|---|---|---|
| `entryIdx` | `2025-07-04` (Fri) | 990.00 | 1,060.00 | 985.00 | **1,000.00** | *Skipped (entry day)* | *Skipped (entry day)* | Record `entryClose = 1,000.00` |
| `+1` | `2025-07-07` (Mon) | 1,005.00 | 1,032.00 | 992.00 | 1,020.00 | `false` | `false` | Continue |
| `+2` | `2025-07-08` (Tue) | 1,022.00 | 1,048.50 | 1,010.00 | 1,040.00 | `false` | `false` | Continue |
| `+3` | `2025-07-09` (Wed) | 1,042.00 | **1,054.00** | 1,035.00 | 1,046.00 | **`true`** | `false` | **STOP → `TARGET_HIT`** |

- **Output**: `status = 'TARGET_HIT'`, `hitDate = '2025-07-09'`, `tradingDaysHeld = 3`, `calendarDaysHeld = 5` (Fri → Wed), `exitOrCurrentPrice = 1050.00`, `returnPct = +5.00%`, `gapFlag = false` (`1042 < 1050`), `notes = ""`.

---

### Example 2: Clean `STOPLOSS_HIT` with Gap Down

**Signal**: `INFY` on `2025-08-11` (Monday). `entryClose = ₹1,500.00` → `targetPrice = ₹1,575.00`, `stoplossPrice = ₹1,425.00`.

| Index | Date | Open | High | Low | Close | `hitTarget` (`H >= 1575`) | `hitStoploss` (`L <= 1425`) | Action |
|---|---|---|---|---|---|---|---|---|
| `entryIdx` | `2025-08-11` (Mon) | 1,490.00 | 1,510.00 | 1,488.00 | **1,500.00** | *Skipped* | *Skipped* | Record `entryClose = 1,500.00` |
| `+1` | `2025-08-12` (Tue) | 1,495.00 | 1,505.00 | 1,460.00 | 1,470.00 | `false` | `false` | Continue |
| `+2` | `2025-08-13` (Wed) | **1,380.00** | 1,410.00 | **1,372.00** | 1,395.00 | `false` | **`true`** | **STOP → `STOPLOSS_HIT` (`gapDown = true`)** |

- **Gap Math**: `bar.open = 1,380.00 <= 1,425.00` → `gapDown = true`; `openReturnPct = ((1380 - 1500) / 1500) * 100 = -8.00%`.
- **Output**: `status = 'STOPLOSS_HIT'`, `hitDate = '2025-08-13'`, `tradingDaysHeld = 2`, `calendarDaysHeld = 2`, `exitOrCurrentPrice = 1425.00`, `returnPct = -5.00%`, `gapFlag = true`, `notes = "Gap open at ₹1,380.00 (-8.00%)"`.

---

### Example 3: Same-Day `AMBIGUOUS` Hit

**Signal**: `TATAELXSI` on `2025-09-01` (Monday). `entryClose = ₹500.00` → `targetPrice = ₹525.00`, `stoplossPrice = ₹475.00`.

| Index | Date | Open | High | Low | Close | `hitTarget` (`H >= 525`) | `hitStoploss` (`L <= 475`) | Action |
|---|---|---|---|---|---|---|---|---|
| `entryIdx` | `2025-09-01` (Mon) | 495.00 | 505.00 | 492.00 | **500.00** | *Skipped* | *Skipped* | Record `entryClose = 500.00` |
| `+1` | `2025-09-02` (Tue) | 502.00 | 518.00 | 490.00 | 508.00 | `false` | `false` | Continue |
| `+2` | `2025-09-03` (Wed) | 510.00 | **532.00** | **470.00** | 498.00 | **`true`** | **`true`** | **STOP → `AMBIGUOUS`** |

- **Output**: `status = 'AMBIGUOUS'`, `hitDate = '2025-09-03'`, `tradingDaysHeld = 2`, `calendarDaysHeld = 2`, `exitOrCurrentPrice = null`, `returnPct = null`, `gapFlag = false`, `notes = "Target and stoploss both breached on same trading day"`. Excluded from `resolvedTrades` and Win Rate denominator.

---

### Example 4: `OPEN` Trade (Mark-to-Market Unrealized Return %)

**Signal**: `TCS` on `2026-12-16` (Wednesday), latest EOD bar is `2026-12-22` (Tuesday). `entryClose = ₹4,000.00` → `targetPrice = ₹4,200.00`, `stoplossPrice = ₹3,800.00`.

| Index | Date | Open | High | Low | Close | `hitTarget` (`H >= 4200`) | `hitStoploss` (`L <= 3800`) | Action |
|---|---|---|---|---|---|---|---|---|
| `entryIdx` | `2026-12-16` (Wed) | 3,980.00 | 4,015.00 | 3,970.00 | **4,000.00** | *Skipped* | *Skipped* | Record `entryClose = 4,000.00` |
| `+1` | `2026-12-17` (Thu) | 4,010.00 | 4,080.00 | 3,990.00 | 4,050.00 | `false` | `false` | Continue |
| `+2` | `2026-12-18` (Fri) | 4,060.00 | 4,140.00 | 4,020.00 | 4,110.00 | `false` | `false` | Continue |
| `+3` | `2026-12-21` (Mon) | 4,105.00 | 4,175.00 | 4,070.00 | 4,130.00 | `false` | `false` | Continue |
| `+4` *(last)* | `2026-12-22` (Tue) | 4,125.00 | 4,160.00 | 4,090.00 | **4,114.00** | `false` | `false` | Loop ends → **`OPEN`** |

- **Unrealized Return Math**: `((4114.00 - 4000.00) / 4000.00) * 100 = +2.85%`.
- **Output**: `status = 'OPEN'`, `hitDate = null`, `tradingDaysHeld = 4`, `calendarDaysHeld = 6`, `exitOrCurrentPrice = 4114.00`, `returnPct = +2.85%`, `gapFlag = false`, `notes = ""`.

---

### Example 5: Stock Split Continuity (Why % Hits Remain Invariant)

Suppose a stock undergoes a **1:5 stock split** after the entry date (`2024-06-03`), while genuinely rising **+6%** in market value over the next two trading days:

| Day | Raw Unadjusted Prices (Broken) | Split-Adjusted OHLC (`auto_adjust=False`) | Outcome Comparison (5% Target / 5% SL) |
|---|---|---|---|
| Entry (`2024-06-03`) | Close = `₹1,000.00` (`Target = 1,050`, `SL = 950`) | Close = **`₹200.00`** (`Target = ₹210.00`, `SL = ₹190.00`) | Both represent identical ownership value |
| Day `+1` (Ex-Split `2024-06-04`) | Open `₹202`, High `₹206`, Low `₹199`, Close `₹204` | Open `₹202.00`, High `₹206.00`, Low `₹199.00`, Close `₹204.00` | Raw triggers **false `STOPLOSS_HIT` (-80%)**; Split-adjusted stays open (+2%) |
| Day `+2` (`2024-06-05`) | High `₹212`, Low `₹203`, Close `₹210` | High **`₹212.00`**, Low `₹203.00`, Close `₹210.00` | Split-adjusted triggers true **`TARGET_HIT`** (`212 >= 210`, +5% reached) |

Mathematically, dividing every OHLC bar by split factor $k$ preserves all percentage ratios identically:
$$\frac{H_i / k}{C_{\text{entry}} / k} = \frac{H_i}{C_{\text{entry}}} \ge 1 + \frac{\text{targetPct}}{100}$$

---

## 7. Stage 6: Per-Stock & Overall Metric Aggregation

Implemented in `src/engine/aggregator.ts` via `aggregateByStock()` and `aggregateOverall()`.

### 7.1 Status Grouping & Exact Formulas

`ERROR_TRADE_STATUSES` is defined strictly as:
```ts
Set(['NON_TRADING_DATE', 'FUTURE_DATE', 'SYMBOL_NOT_FOUND', 'DATA_ERROR', 'INVALID_ROW'])
```

For any group of trades (one stock or the entire file):

| Metric | Formula | Null Condition / Notes |
|---|---|---|
| `totalSignals` | Count of all rows in group | Every CSV row counts once |
| `skipped` | Count of `SKIPPED` rows | Always `0` unless the monthly buy limit is on (§7.3) |
| `resolvedTrades` | $\text{targetHit} + \text{stoplossHit}$ | Excludes `AMBIGUOUS`, `OPEN`, and error statuses |
| `validTrades` *(overall)* | $\text{targetHit} + \text{stoplossHit} + \text{ambiguous} + \text{open}$ | All rows with valid entry price evaluation |
| `uniqueStocks` *(overall)* | Count of distinct non-empty normalized `trade.symbol` values | Empty-symbol `INVALID_ROW` entries excluded |
| `winRatePct` | $\dfrac{\text{targetHit}}{\text{resolvedTrades}} \times 100$ | `null` when `resolvedTrades === 0` |
| `avgDaysToTarget` | $\dfrac{\sum_{\text{TARGET\_HIT}} \text{tradingDaysHeld}}{\text{targetHit}}$ | `null` when `targetHit === 0` (uses **trading days**, not calendar days) |
| `avgDaysToStoploss` | $\dfrac{\sum_{\text{STOPLOSS\_HIT}} \text{tradingDaysHeld}}{\text{stoplossHit}}$ | `null` when `stoplossHit === 0` |
| `avgDaysToHit` | $\dfrac{\text{targetDaysSum} + \text{stoplossDaysSum}}{\text{resolvedTrades}}$ | `null` when `resolvedTrades === 0` |
| `theoreticalExpectancyPct` | $\left(\dfrac{\text{targetHit}}{\text{resolvedTrades}} \times \text{targetPct}\right) - \left(\dfrac{\text{stoplossHit}}{\text{resolvedTrades}} \times \text{stoplossPct}\right)$ | `null` when `resolvedTrades === 0` |

### 7.2 Per-Stock Grouping & Sorting Rules (`aggregateByStock`)

1. Rows with an empty normalized `trade.symbol` (e.g., `INVALID_ROW` with a blank symbol column) are skipped from the per-stock table (while still counted in `aggregateOverall.totalSignals` and `aggregateOverall.errors`).
2. If multiple rows for the same symbol have sparse metadata, `sector` and `marketCap` are backfilled from the first row carrying a non-empty value.
3. Per-stock summaries are sorted deterministically by:
   - **Primary**: `totalSignals` **descending** (`b.totalSignals - a.totalSignals`)
   - **Tie-breaker**: `symbol` **ascending** lexicographically (`a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0`)

### 7.3 Optional Monthly Buy Limit (Runs Before Aggregation)

Implemented in `src/engine/monthlyBuyLimit.ts` as a pass over the finished `TradeResult[]`. It is **off by default**; when off it does not run, and `runBacktest` is the same either way.

1. Per normalized symbol, signals are taken in ascending `entryDate` order (rows sharing a date keep file order). Output keeps the original row order.
2. A signal is bought if the symbol has no earlier buy, or if `entryDate >= addOneMonth(lastBuyDate)`. `addOneMonth` returns the same day next month, clamped to the month's last day (31 Jan → 28/29 Feb).
3. Any other signal becomes **`SKIPPED`**: price, hit and return fields are cleared, and `notes` names the buy that blocked it. The gap is measured from the last **buy**, so skipped signals never extend it.
4. `TARGET_HIT`, `STOPLOSS_HIT`, `AMBIGUOUS` and `OPEN` all count as buys. A trade that is still open does not block a new buy once the month has passed.
5. Error rows were never bought: they keep their error status and do not start a gap.
6. `SKIPPED` rows count in `totalSignals` and `skipped` only, never in `validTrades`, `resolvedTrades`, win rate, averages or expectancy.

---

## 8. Complexity, Performance & Modeling Caveats

### 8.1 Time & Space Complexity

Let $R$ = number of CSV rows, $U$ = unique normalized symbols, $N$ = candles per symbol (~1,250 for 5 years of NSE trading days), and $D$ = post-entry trading days scanned until hit (or until latest bar for `OPEN`):

| Operation | Time Complexity | Space Complexity |
|---|---|---|
| Per-symbol sanitization (`sanitizeOhlcSeries`) | $O(N)$ once per symbol ($O(1)$ on parameter tweaks via `WeakMap`) | $O(U \cdot N)$ |
| Entry lookup (`binarySearchDate`) | $O(\log N)$ per trade | $O(1)$ |
| Post-entry hit scan | $O(D)$ per trade ($D \le N$) | $O(1)$ |
| **Single trade evaluation** | **$O(\log N + D)$** | $O(1)$ |
| **Full backtest (`runBacktest`) + Aggregation** | **$O(R \cdot (\log N + D_{\text{avg}}))$** (amortized after 1st sanitization) | $O(U \cdot N + R)$ |

- **Measured Benchmark**: ~**5.4 ms** for **1,000 trades across 200 unique stocks**, keeping live Target % / Stoploss % adjustments well below the `< 10 ms` interactive recalculation target with zero network calls.

### 8.2 Transparent Modeling Caveats

1. **Theoretical Target/SL Exit vs. Gap-Open Slippage**: On `TARGET_HIT` and `STOPLOSS_HIT`, `exitOrCurrentPrice` reports `targetPrice` / `stoplossPrice` and `returnPct` reports `+targetPct` / `-stoplossPct` for clean statistical consistency. On overnight gaps that jump past the threshold, real execution happens near `bar.open` (better on gap-ups, worse on gap-downs); the engine surfaces this transparently via `gapFlag = true` and `notes = "Gap open at ₹X (±Y%)"`.
2. **Daily Candle Intraday-Order Limitation**: Daily OHLC bars do not contain minute-level timestamps. When a single day breaches both Target and Stoploss, the engine refuses to guess and marks the trade **`AMBIGUOUS`**, excluding it from `resolvedTrades` / Win Rate while keeping it visible in its own count.
3. **Zero Friction / Execution Costs**: Brokerage, STT, GST, SEBI turnover fees, stamp duty, bid-ask slippage, and upper/lower circuit locks are **not** modeled.
4. **Independent Row Evaluation**: Every CSV row is evaluated independently as its own trade—even when a stock signals multiple times before an earlier signal resolves—unless the optional monthly buy limit (§7.3) is on. Portfolio capital limits and position sizing are intentionally out of scope.
5. **Dividend Exclusion**: Split-adjusted OHLC excludes cash dividends so entry `Close` and intraday `High`/`Low` remain strictly commensurate.
