# Phase 4 Deployment Checklist ($0 Firebase Spark + GitHub Actions)

> **Purpose**: Copy-paste-ready walkthrough for deploying **Chartink Backtest Analyzer** from any computer with **zero additional coding**, staying strictly on Firebase Hosting's **$0/month Spark Plan** (no credit card required).  
> **Workflow File**: [`.github/workflows/daily-eod-deploy.yml`](../.github/workflows/daily-eod-deploy.yml) · **Related Docs**: [README](../README.md) · [Architecture & Cost](./ARCHITECTURE_AND_COST.md)

---

## Step 1 — Initialize Git & Push to GitHub (`main` Branch)

1. Create a new GitHub repository (public or private) — **leave it empty** (no README, `.gitignore`, or license).
2. In the project root folder on your deployment device, run:

```bash
git init -b main
git add .
git commit -m "Initial commit: Chartink Backtest Analyzer (Phases 0-4)"
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

> **Note**: `.gitignore` already excludes `node_modules/`, `dist/`, and `public/data/`. Do **not** push local `public/data/` files onto `main` — GitHub Actions manages EOD data automatically on the separate orphan `ohlc-data` branch.

---

## Step 2 — Create the $0 Firebase Spark Project & Update `.firebaserc`

1. Go to [Firebase Console](https://console.firebase.google.com/) and click **Add project**.
2. Enter a project name (e.g., `chartink-backtest-analyzer`) and note the generated **Project ID** (e.g., `chartink-backtest-analyzer-12345`).
3. Leave billing on the default **Spark Plan ($0/month — no credit card required)**. Google Analytics can be toggled off.
4. In the left sidebar, open **Build → Hosting** and click **Get started** once to initialize Firebase Hosting for the project.
5. Open `.firebaserc` in the repository root and replace `"your-firebase-project-id"` with your real Firebase Project ID:

```json
{
  "projects": {
    "default": "<your-real-firebase-project-id>"
  }
}
```

6. Commit and push the `.firebaserc` change:

```bash
git add .firebaserc
git commit -m "Configure Firebase Hosting project ID"
git push origin main
```

*(Alternative: instead of editing `.firebaserc`, you may set a GitHub Actions Repository Variable named `FIREBASE_PROJECT_ID` under **Settings → Secrets and variables → Actions → Variables**.)*

---

## Step 3 — Add the `FIREBASE_SERVICE_ACCOUNT` GitHub Secret

1. In Firebase Console, open **Project settings** (gear icon) → **Service accounts**.
2. Click **Manage service account permissions** (opens Google Cloud IAM) or create a dedicated service account with the **Firebase Hosting Admin** (`roles/firebasehosting.admin`) role.
3. Under that service account's **Keys** tab, click **Add key → Create new key → JSON** and download the `.json` file.
4. In your GitHub repository, go to **Settings → Secrets and variables → Actions → Secrets** → **New repository secret**:
   - **Name**: `FIREBASE_SERVICE_ACCOUNT`
   - **Secret**: Paste the **entire contents** of the downloaded service account JSON file.
5. Delete the downloaded `.json` key from your local Downloads folder after saving it in GitHub Secrets.

---

## Step 4 — Set Firebase Hosting Release Retention to 5 Releases (Important)

Firebase Hosting retains older deployment versions by default, and **retained releases count toward Spark's 10 GB storage limit**. With ~30 MB per daily EOD deploy, capping retention keeps storage under ~150 MB (< 1.5% of the free quota):

1. Open **Firebase Console → Hosting → Dashboard** (click your site).
2. Under **Release history**, click the **⋮ (three dots)** menu → **Release storage settings**.
3. Set **Number of releases to keep** to **`5`** and click **Save**.

---

## Step 5 — Connect Your Existing Custom Domain (Free Auto-SSL)

1. Open **Firebase Console → Hosting → Add custom domain**.
2. Enter your domain (e.g., `backtest.yourdomain.com` or `yourdomain.com`) and click **Continue**.
3. **Verify ownership**: Add the `TXT` record shown by Firebase at your DNS registrar (Cloudflare, Namecheap, GoDaddy, Route 53, etc.).
4. **Point traffic**: Once verified, add the `A` (or `CNAME`) DNS record(s) Firebase provides.
   - If using Cloudflare DNS, start with **DNS only (grey cloud)** until Google-managed SSL finishes provisioning.
5. Wait **15–60 minutes** for Firebase to automatically issue and activate the free Google-managed HTTPS certificate, then confirm `https://<your-domain>` loads with a valid lock icon.

---

## Step 6 — Trigger Initial Full Seed & Verify Live Production

### 6.1 Run the One-Time Initial 5-Year Seed (~10–15 min)
1. In GitHub, open the **Actions** tab → select **Daily NSE EOD Refresh & Firebase Hosting Deploy**.
2. Click **Run workflow**:
   - Branch: `main`
   - `full_refresh`: **`true`** *(fetches full 5-year split-adjusted history for ~2,100 NSE equities)*
   - `skip_fetch`: **`false`**
3. Watch the job complete:
   - Runs Python & Vitest unit tests + ESLint + `npm run build`
   - Writes a single-commit orphan snapshot to the `ohlc-data` branch (so git history never bloats)
   - Deploys atomically to Firebase Hosting `live` channel
4. From this point onward, the workflow runs automatically **Monday–Friday at 16:30 IST** (`cron: '0 11 * * 1-5'`) in fast incremental 7-day mode (~2–4 minutes/day), and UI pushes to `main` reuse `ohlc-data` automatically without waiting on Yahoo Finance.

> **Fast UI-only redeploy**: You can also trigger `workflow_dispatch` with `skip_fetch: true` anytime to redeploy the frontend immediately using the existing `ohlc-data` snapshot.

### 6.2 Post-Deploy Live QA Verification
Open `https://<your-domain>` (or `https://<your-firebase-project-id>.web.app`) and verify:

- [ ] **Header EOD Freshness Badge**: Displays `"NSE EOD Data: Updated YYYY-MM-DD HH:MM IST"` with today's (or latest trading day's) date.
- [ ] **Sample CSV Smoke Test**: Click **Try Sample Chartink CSV** → **Analyze Backtest** → confirm KPI cards, Per-Stock Summary, Trade Details, and **Download Excel (.xlsx)** (4 sheets) all work cleanly.
- [ ] **Brotli Compression & Cache-Control (DevTools → Network)**:
  - `/data/manifest.json` returns `content-encoding: br` and `cache-control: public, max-age=300, s-maxage=300`.
  - `/data/ohlc/RELIANCE.json?v=...` and `/data/ohlc/M_AND_M.json?v=...` return `content-encoding: br` (~4–5 KB each) and `cache-control: public, max-age=86400, s-maxage=86400`.
- [ ] **0-Byte Repeat IndexedDB Cache**: Reload the page and re-run the same CSV — confirm **0 `/data/ohlc/*.json` requests** appear in DevTools Network tab (served from local IndexedDB).
- [ ] **Instant Parameter Recalc**: Change Target % (`5` → `10`) and Stoploss % (`5` → `3`) in the sticky bar — confirm KPIs and tables update instantaneously with **0 network calls**.
- [ ] **5-Trade Real Chartink Spot Check**: Upload a real 3–5 year Chartink backtest CSV and manually cross-check 5 random trades (including a split stock like `TATASTEEL`/`TRENT`, an ampersand ticker `M&M`, a renamed ticker like `ZOMATO → ETERNAL`, and a holiday/weekend row) against split-adjusted daily TradingView/NSE charts.
- [ ] **Spark $0 Confirmation**: Verify in Firebase Console → **Usage and billing** that the project remains on the **$0 Spark Plan**.

---

## Step 7 — Optional Local Preview Before Going Live

On your other device, you can test the full app locally before deploying:

```bash
# 1. Install frontend & Python dependencies
npm ci
pip install -r scripts/requirements.txt

# 2. Fetch a quick 25-stock local EOD sample into public/data/
python scripts/fetch_ohlc.py --limit 25

# 3. Option A — Fast Vite development server (http://localhost:5173)
npm run dev

# 4. Option B — Production build + Firebase Hosting local emulator (verifies exact Cache-Control & SPA rewrites)
npm run build
npx firebase-tools emulators:start --only hosting
```
