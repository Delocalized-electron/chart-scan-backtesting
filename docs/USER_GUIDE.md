# User Guide — Chartink Backtest Target & Stoploss Analyzer

> **Who is this guide for?** Traders and investors who want to check how often their Chartink screener picks hit a Target % or Stoploss %—with **no coding, no login, and no setup required**.

---

## What This Tool Does (in 30 Seconds)

When you upload a **Chartink backtest history CSV** (or Excel file), this tool simulates a simple rule for **every row** in your file:

1. **Buy** the NSE stock on the date shown in your CSV at that day's **NSE Closing Price**.
2. Set your **Target Price** (default **+5%**) and **Stoploss Price** (default **-5%**). You can change either percentage freely (for example, 10% Target and 3% Stoploss).
3. Check every NSE trading day **after** the entry date up to today:
   - If the stock's daily **High** reaches or crosses your Target → **Target Hit** ✅
   - If the stock's daily **Low** reaches or drops below your Stoploss → **Stoploss Hit** ❌
   - Whichever happens **first** closes the trade.
4. Show you a clear **Stock-by-Stock Summary**, **Overall Win Rate**, **Trade-by-Trade Breakdown**, and a ready-to-share **Excel Report**.

### Quick Example
Suppose your Chartink CSV lists `RELIANCE` on `04-07-2025`, and `RELIANCE` closed at **₹1,000** that day:
- With default **5% Target** and **5% Stoploss**:
  - **Target Price** = ₹1,050 (`₹1,000 + 5%`)
  - **Stoploss Price** = ₹950 (`₹1,000 - 5%`)
- On the next trading days (starting the day *after* `04-07-2025`):
  - If `RELIANCE` touches **₹1,050 or higher** before touching ₹950 → **Target Hit**!
  - If `RELIANCE` drops to **₹950 or lower** before touching ₹1,050 → **Stoploss Hit**!

---

## Step 1: Export Your Backtest File from Chartink

1. Open your screener on **Chartink.com** and scroll to the **Backtest Results** section.
2. Choose your preferred backtest time range (e.g., 1 year, 3 years, or 5 years).
3. Click **Download CSV** to save the backtest history file to your computer.
   - Chartink's default file contains columns like `date`, `symbol`, `marketcapname`, and `sector` with dates in `DD-MM-YYYY` format (such as `04-07-2025`).
   - **Opened it in Excel first?** No problem—you can upload either `.csv` or `.xlsx` files directly.

---

## Step 2: Upload & Configure Target / Stoploss %

1. Open the web app in your browser (desktop or mobile—no account or sign-in needed).
2. **Drag and drop** your Chartink `.csv` or `.xlsx` file into the upload box (or click **Choose File**).
   - *Just exploring?* Click **"Load Sample Chartink CSV"** to see how it works immediately with sample NSE data.
3. **Quickly verify the Preview table**:
   - The app shows the first few rows with dates written out clearly (like **`04 Jul 2025`**) so you can confirm the day and month look right.
   - Check the total row count and number of unique NSE stocks detected.
4. **Set your Target % and Stoploss %**:
   - Both start at **5%** by default.
   - Type any numbers you want (e.g., Target `8%`, Stoploss `4%`) or tap a quick preset button.
   - *Optional:* tick **Buy each stock only once a month** if you don't want repeat signals counted as extra trades. After a buy, that stock's signals are skipped until the same date next month (bought 4 July → next buy possible from 4 August). It is off by default, and you can also switch it on the results page.
5. Click **Analyze Backtest**.
   - NSE end-of-day (EOD) prices load directly from the app's fast CDN—typically in **under 1–2 seconds** for 200 stocks on your first run, and **instantly** (zero download) if you run another check later the same day!

---

## Step 3: Understand Your Results

Once prices are loaded, you can explore your results—and **change Target % or Stoploss % at the top of the page anytime** to recalculate everything instantly without waiting!

### Understanding Trade Statuses

Every row in your CSV gets one clear outcome:

| Status | Badge | What It Means |
|---|---|---|
| **Target Hit** | 🟢 Green | On a trading day after entry, the stock's **High** hit your Target Price before its Low ever hit your Stoploss. |
| **Stoploss Hit** | 🔴 Red | On a trading day after entry, the stock's **Low** hit your Stoploss Price before its High ever hit your Target. |
| **Ambiguous (Both Hit)** | 🟡 Amber | On the **exact same trading day**, the stock's High crossed your Target **and** its Low crossed your Stoploss. Because daily price data does not tell us whether the high or low happened first during market hours, the tool honestly labels it **Ambiguous** instead of guessing. |
| **Open** | 🔵 Blue | From the day after entry right up to today, **neither** Target nor Stoploss has been touched yet. The trade is still running, and the tool shows its current gain/loss %. |
| **Skipped** | ⚪ Gray | Only appears when **Buy each stock only once a month** is ticked. The stock was already bought within the past month, so this signal was not bought. The Notes column shows which buy it was. Skipped signals don't count in the win rate or averages. |
| **Error** | ⚪ Gray | The row could not be evaluated (for example, a weekend/holiday date or a delisted ticker). See the **Errors & Warnings** tab for exact reasons. |

### Understanding Key Metrics

- **Total Signals**: Every row in your CSV for that stock. If the same stock appeared 5 times in your Chartink screener on different dates (or even the same date), **all 5 rows are evaluated independently** as 5 separate trades. With **Buy each stock only once a month** ticked, Total Signals still counts all 5, and the ones not bought are shown as Skipped.
- **Win Rate (%)**:
  $$\text{Win Rate \%} = \frac{\text{Target Hit}}{\text{Target Hit} + \text{Stoploss Hit}} \times 100$$
  - *Why aren't Open or Ambiguous trades counted in Win Rate?* Open trades haven't finished yet, and Ambiguous trades could have been either a win or a loss. Keeping them visible in their own columns keeps your Win Rate honest.
- **Avg Days to Hit / Avg Days to Target / Avg Days to Stoploss**: Average number of **NSE trading days** (excluding weekends and holidays) it took from entry until the target or stoploss was hit.
- **Exit / Current Price & Return %**:
  - For **Target Hit**: Target Price and `+Target %`.
  - For **Stoploss Hit**: Stoploss Price and `-Stoploss %`.
  - For **Open**: Latest NSE Closing Price and current unrealized return %.

### Navigating the Three Tabs

1. **Stock Summary** *(default view)*: One row per stock showing Target Hits, Stoploss Hits, Ambiguous, Open, Win Rate %, Avg Days to Hit, plus Sector and Market Cap.
   - Use the **Search box** or **Sector / Market Cap filters** to narrow down stocks.
   - Click any column header to sort (for example, sort by **Target Hit** or **Win Rate %**).
   - **Tip**: Click any stock name to jump straight to all individual trades for that stock!
2. **Trade Details**: Every individual row from your CSV with Entry Date, Entry Close, Target Price, Stoploss Price, Status, Hit Date, Days Held, and Return %. Filter by Status (e.g., view only `Open` or only `Ambiguous` trades).
3. **Errors & Warnings**: Lists any rows that couldn't be priced (like holidays or delisted tickers) and notes any automatic symbol renames (e.g., `ZOMATO → ETERNAL`).

---

## Step 4: Download Your Excel or CSV Report

Click the export buttons at the top right of the dashboard to save your results:

- **Download Excel Report (`.xlsx`)** *(Recommended)* — Creates a clean, formatted 4-sheet workbook:
  1. **`Overview`**: Your Target/Stoploss settings, date of analysis, and overall summary stats.
  2. **`Stock Summary`**: Per-stock breakdown table ready for filtering or sharing.
  3. **`Trade Details`**: Complete row-by-row audit trail (including both trading days and calendar days held).
  4. **`Errors & Warnings`**: Any skipped rows or renamed symbols so nothing is hidden.
- **Download Stock Summary (`.csv`)** / **Download Trade Details (`.csv`)** — Plain CSV files compatible with Microsoft Excel, Google Sheets, and LibreOffice Calc.

---

## Troubleshooting & Frequently Asked Questions

### 1. Why do historical prices look lower than what I remember from 2–3 years ago?
**Stock splits and bonus shares!** If a company did a 1:5 split after your Chartink signal date, historical prices are **split-adjusted** so the price doesn't show a fake 80% crash on split day. Both your Entry Close and post-entry High/Low use the exact same split-adjusted scale, so your **% Target and % Stoploss calculations remain 100% accurate**.

### 2. Why did a row show `Non-Trading Date`?
The date in your CSV fell on a **Saturday, Sunday, NSE market holiday**, or **before the stock was listed on NSE**. Check your CSV row date—if you entered or edited dates manually in Excel, check whether the day and month got swapped.

### 3. My dates look wrong in the Preview (e.g., `04/07/2025` showed as April 7 instead of July 4)
Microsoft Excel sometimes converts `DD-MM-YYYY` dates into US format (`MM/DD/YYYY`) when you open and re-save a CSV. On the Preview screen, switch the **Date Format** toggle between `DD/MM/YYYY` and `MM/DD/YYYY` until the preview shows the right month names (e.g., `04 Jul 2025`).

### 4. Why did a stock show `Symbol Not Found`?
This happens if a stock is not currently in the daily NSE active equity dataset (~2,100 listed NSE stocks)—for example, if it was **delisted, suspended, merged**, recently renamed to a symbol not yet in the rename list, or is a **brand-new IPO** listed today prior to the 4:30 PM IST daily refresh. Well-known NSE renames (like `ZOMATO → ETERNAL`, `MCDOWELL-N → UNITDSPR`, `L&TFH → LTF`) are mapped automatically, and one missing stock never stops the rest of your file from being analyzed.

### 5. What does the "Gap Open" note mean on a trade?
If a stock closed at ₹1,000 yesterday and **opened** the next morning directly at ₹1,080 (a +8% gap up), it immediately crossed your ₹1,050 (+5%) Target. The tool marks it **Target Hit** (or **Stoploss Hit** on a gap down) and adds a note showing the actual opening price so you're aware of the gap.

### 6. When do today's NSE closing prices appear?
NSE end-of-day (EOD) prices are automatically refreshed **every weekday after market close (~4:30–4:45 PM IST)**. You can see the exact latest date in the header badge (*"NSE EOD Data: Updated ..."*). If you upload a CSV containing **today's date before 4:30 PM IST**, those same-day rows will show a note saying today's closing price is pending—just re-run after 4:45 PM IST to include today's finalized candle!

### 7. Is my Chartink screener CSV kept private?
**Yes.** Your CSV file is read and analyzed **100% inside your own browser**—it is never uploaded to or stored on any server. Your browser simply downloads the pre-built public NSE daily price files for the stocks in your CSV.

### 8. Where do the NSE daily prices come from (and why not Google Finance)?
Historical NSE daily Open, High, Low, and Close prices are refreshed once each evening after market close from split-adjusted market data feeds. Google Finance is not used because Google does not offer a public historical OHLC API, and Google Sheets' `=GOOGLEFINANCE()` formula throttles or returns `#N/A` errors when checking hundreds of NSE stocks over 5 years.

---

## Important Note

This tool is built for **historical analysis and educational research**. Real-world trading returns will differ due to brokerage, STT, GST, stamp duty, bid-ask slippage, circuit limits, and overnight gaps. Past screener backtest results do not guarantee future performance.
