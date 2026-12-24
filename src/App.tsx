import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BarChart3, Clock, Database } from 'lucide-react';
import sampleChartinkCsv from './data/sampleChartink.csv?raw';
import { aggregateByStock, aggregateOverall } from './engine/aggregator';
import { runBacktest } from './engine/backtestEngine';
import { applyMonthlyBuyLimit } from './engine/monthlyBuyLimit';
import { parseBacktestFile, parseCsvText, type FileInputLike } from './engine/fileParser';
import type {
  BacktestConfig,
  ColumnMapping,
  DataManifest,
  DateFormatMode,
  FileParseResult,
  OhlcCandle,
} from './engine/types';
import {
  loadManifest,
  loadOhlcForSymbols,
  type OhlcLoadProgress,
} from './services/ohlcLoader';
import { ErrorsTable } from './components/ErrorsTable';
import { FetchProgress } from './components/FetchProgress';
import { FileDropzone } from './components/FileDropzone';
import { KpiCards } from './components/KpiCards';
import { ParameterBar } from './components/ParameterBar';
import { PreviewConfigPanel } from './components/PreviewConfigPanel';
import { StockSummaryTable } from './components/StockSummaryTable';
import { TradeDetailsTable } from './components/TradeDetailsTable';

type Step = 'upload' | 'preview' | 'loading' | 'results';
type ResultsTab = 'stocks' | 'trades' | 'errors';

interface UploadedSource {
  fileName: string;
  size: number;
  data: string | ArrayBuffer;
}

export default function App() {
  const [step, setStep] = useState<Step>('upload');
  const [manifest, setManifest] = useState<DataManifest | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);

  const [source, setSource] = useState<UploadedSource | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isReadingFile, setIsReadingFile] = useState(false);

  const [dateFormatMode, setDateFormatMode] = useState<DateFormatMode>('DMY');
  const [columnMappingOverride, setColumnMappingOverride] = useState<ColumnMapping | undefined>(
    undefined,
  );
  const [parseResult, setParseResult] = useState<FileParseResult | null>(null);

  const [config, setConfig] = useState<BacktestConfig>({ targetPct: 5, stoplossPct: 5 });
  const [monthlyBuyLimit, setMonthlyBuyLimit] = useState(false);

  // Step 3 price-loading state
  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgress, setFetchProgress] = useState<OhlcLoadProgress>({
    loaded: 0,
    total: 0,
    fromCache: 0,
    failed: 0,
  });
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [ohlcBySymbol, setOhlcBySymbol] = useState<Map<string, OhlcCandle[]>>(() => new Map());
  const [failedSymbols, setFailedSymbols] = useState<Set<string>>(() => new Set());
  const abortControllerRef = useRef<AbortController | null>(null);

  // Step 4 dashboard state
  const [activeTab, setActiveTab] = useState<ResultsTab>('stocks');
  const [selectedStockFilter, setSelectedStockFilter] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadManifest()
      .then((m) => {
        if (active) {
          setManifest(m);
          setManifestError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setManifestError(
            err instanceof Error ? err.message : 'Unable to load NSE EOD manifest.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const parseSource = useCallback(
    async (
      nextSource: UploadedSource,
      nextDateMode: DateFormatMode,
      nextMapping?: ColumnMapping,
    ): Promise<FileParseResult> => {
      const options = {
        dateFormatMode: nextDateMode,
        columnMappingOverride: nextMapping,
        aliases: manifest?.aliases,
        slugOverrides: manifest?.slugOverrides,
      };

      if (typeof nextSource.data === 'string') {
        return parseCsvText(nextSource.data, options);
      }

      const fileLike: FileInputLike = {
        name: nextSource.fileName,
        size: nextSource.size,
        data: nextSource.data,
      };
      return parseBacktestFile(fileLike, options);
    },
    [manifest],
  );

  const handleFileSelected = async (file: File) => {
    setUploadError(null);
    setIsReadingFile(true);
    try {
      const lower = file.name.toLowerCase();
      const data = lower.endsWith('.csv') ? await file.text() : await file.arrayBuffer();
      const nextSource: UploadedSource = { fileName: file.name, size: file.size, data };
      const parsed = await parseSource(nextSource, 'DMY', undefined);

      if (parsed.fileError) {
        setUploadError(parsed.fileError);
        return;
      }

      setSource(nextSource);
      setDateFormatMode('DMY');
      setColumnMappingOverride(undefined);
      setParseResult(parsed);
      setStep('preview');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to read uploaded file.');
    } finally {
      setIsReadingFile(false);
    }
  };

  const handleLoadSample = async () => {
    setUploadError(null);
    const nextSource: UploadedSource = {
      fileName: 'sampleChartink.csv',
      size: sampleChartinkCsv.length,
      data: sampleChartinkCsv,
    };
    const parsed = await parseSource(nextSource, 'DMY', undefined);
    setSource(nextSource);
    setDateFormatMode('DMY');
    setColumnMappingOverride(undefined);
    setParseResult(parsed);
    setStep('preview');
  };

  const handleDateFormatChange = async (mode: DateFormatMode) => {
    if (!source) return;
    setDateFormatMode(mode);
    const parsed = await parseSource(source, mode, columnMappingOverride);
    setParseResult(parsed);
  };

  const handleColumnMappingApply = async (mapping: ColumnMapping) => {
    if (!source) return;
    setColumnMappingOverride(mapping);
    const parsed = await parseSource(source, dateFormatMode, mapping);
    setParseResult(parsed);
  };

  const startPriceLoad = async (symbolsToLoad: string[], mergeIntoExisting: boolean) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setStep('loading');
    setIsFetching(true);
    setFetchError(null);
    setFetchProgress({
      loaded: 0,
      total: symbolsToLoad.length,
      fromCache: 0,
      failed: 0,
    });

    try {
      const activeManifest = manifest ?? (await loadManifest({ signal: controller.signal }));
      if (!manifest) {
        setManifest(activeManifest);
        setManifestError(null);
      }

      const result = await loadOhlcForSymbols(symbolsToLoad, {
        manifest: activeManifest,
        signal: controller.signal,
        onProgress: (p) => setFetchProgress(p),
      });

      const mergedOhlc = mergeIntoExisting ? new Map(ohlcBySymbol) : new Map<string, OhlcCandle[]>();
      for (const [sym, candles] of result.ohlcBySymbol.entries()) {
        mergedOhlc.set(sym, candles);
      }

      setOhlcBySymbol(mergedOhlc);
      setFailedSymbols(result.failedSymbols);
      setIsFetching(false);

      if (result.failedSymbols.size === 0) {
        setActiveTab('stocks');
        setSelectedStockFilter(null);
        setStep('results');
      }
    } catch (err) {
      setIsFetching(false);
      if (err instanceof Error && err.name === 'AbortError') {
        setStep('preview');
        return;
      }
      setFetchError(
        err instanceof Error
          ? err.message
          : 'Failed to load NSE market data. Make sure public/data/manifest.json is available.',
      );
    }
  };

  const handleAnalyze = () => {
    if (!parseResult) return;
    const uniqueSymbols = Array.from(
      new Set(
        parseResult.rows
          .filter((r) => !r.parseError && r.symbol)
          .map((r) => r.symbol),
      ),
    );
    void startPriceLoad(uniqueSymbols, false);
  };

  const handleRetryFailed = () => {
    if (failedSymbols.size === 0) return;
    void startPriceLoad(Array.from(failedSymbols), true);
  };

  const handleCancelFetch = () => {
    abortControllerRef.current?.abort();
  };

  const handleResetToUpload = () => {
    abortControllerRef.current?.abort();
    setStep('upload');
    setSource(null);
    setParseResult(null);
    setUploadError(null);
    setSelectedStockFilter(null);
    setActiveTab('stocks');
  };

  // Instant < 10 ms client-side backtest recalculation whenever Target % or Stoploss % changes
  const allTrades = useMemo(() => {
    if (!parseResult || step !== 'results') return [];
    return runBacktest(parseResult.rows, ohlcBySymbol, config, {
      lastTradingDate: manifest?.lastTradingDate,
      failedSymbols,
    });
  }, [parseResult, ohlcBySymbol, config, manifest?.lastTradingDate, failedSymbols, step]);

  const trades = useMemo(
    () => (monthlyBuyLimit ? applyMonthlyBuyLimit(allTrades) : allTrades),
    [allTrades, monthlyBuyLimit],
  );

  const stockSummaries = useMemo(
    () => (trades.length > 0 ? aggregateByStock(trades, config) : []),
    [trades, config],
  );

  const overall = useMemo(() => aggregateOverall(trades, config), [trades, config]);

  const reportInput = useMemo(
    () => ({
      fileName: source?.fileName ?? 'chartink-backtest.csv',
      config,
      manifest,
      overall,
      stockSummaries,
      trades,
      monthlyBuyLimit,
    }),
    [source?.fileName, config, manifest, overall, stockSummaries, trades, monthlyBuyLimit],
  );

  return (
    <div className="flex flex-col bg-slate-50 text-slate-900">
      {/* Top App Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <button
            type="button"
            onClick={handleResetToUpload}
            className="flex cursor-pointer items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                Chartink Backtest Analyzer
              </h1>
              <p className="text-[11px] text-slate-500">
                NSE Long-Only Target &amp; Stoploss Backtester
              </p>
            </div>
          </button>

          {/* NSE EOD Data Freshness Pill */}
          <div className="flex items-center gap-2">
            {manifest ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200"
                title={`Last trading bar: ${manifest.lastTradingDate} · ${manifest.symbolCount.toLocaleString('en-IN')} NSE stocks indexed. Today's close publishes daily after 4:30 PM IST.`}
              >
                <Database className="h-3.5 w-3.5 text-emerald-600" />
                NSE EOD Data: Updated {manifest.updatedAtIst}
              </span>
            ) : manifestError ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Local EOD dataset not found — run fetch_ohlc.py
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                Checking NSE EOD data…
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {step === 'upload' && (
          <FileDropzone
            onFileSelected={(file) => void handleFileSelected(file)}
            onLoadSample={() => void handleLoadSample()}
            error={uploadError}
            isLoadingFile={isReadingFile}
          />
        )}

        {step === 'preview' && source && parseResult && (
          <PreviewConfigPanel
            fileName={source.fileName}
            parseResult={parseResult}
            manifest={manifest}
            config={config}
            onConfigChange={setConfig}
            monthlyBuyLimit={monthlyBuyLimit}
            onMonthlyBuyLimitChange={setMonthlyBuyLimit}
            onDateFormatModeChange={(mode) => void handleDateFormatChange(mode)}
            onColumnMappingApply={(mapping) => void handleColumnMappingApply(mapping)}
            onBack={handleResetToUpload}
            onAnalyze={handleAnalyze}
          />
        )}

        {step === 'loading' && (
          <FetchProgress
            progress={fetchProgress}
            isFetching={isFetching}
            failedSymbols={Array.from(failedSymbols)}
            errorMessage={fetchError}
            onCancel={handleCancelFetch}
            onRetryFailed={handleRetryFailed}
            onContinueWithLoaded={() => {
              setActiveTab('stocks');
              setSelectedStockFilter(null);
              setStep('results');
            }}
          />
        )}

        {step === 'results' && source && (
          <div className="space-y-6">
            <ParameterBar
              fileName={source.fileName}
              config={config}
              onConfigChange={setConfig}
              monthlyBuyLimit={monthlyBuyLimit}
              onMonthlyBuyLimitChange={setMonthlyBuyLimit}
              onUploadAnother={handleResetToUpload}
              reportInput={reportInput}
            />

            <KpiCards overall={overall} monthlyBuyLimit={monthlyBuyLimit} />

            {/* Result Tabs */}
            <div className="space-y-4">
              <div className="border-b border-slate-200">
                <nav className="-mb-px flex gap-6" aria-label="Results sections">
                  <button
                    type="button"
                    onClick={() => setActiveTab('stocks')}
                    className={`cursor-pointer border-b-2 pb-3 text-sm font-semibold transition ${
                      activeTab === 'stocks'
                        ? 'border-indigo-600 text-indigo-700'
                        : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                    }`}
                  >
                    Per-Stock Summary ({stockSummaries.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('trades')}
                    className={`cursor-pointer border-b-2 pb-3 text-sm font-semibold transition ${
                      activeTab === 'trades'
                        ? 'border-indigo-600 text-indigo-700'
                        : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                    }`}
                  >
                    Trade Details ({trades.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('errors')}
                    className={`cursor-pointer border-b-2 pb-3 text-sm font-semibold transition ${
                      activeTab === 'errors'
                        ? 'border-indigo-600 text-indigo-700'
                        : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
                    }`}
                  >
                    Errors &amp; Warnings ({overall.errors})
                  </button>
                </nav>
              </div>

              {activeTab === 'stocks' && (
                <StockSummaryTable
                  stockSummaries={stockSummaries}
                  monthlyBuyLimit={monthlyBuyLimit}
                  onSelectStock={(symbol) => {
                    setSelectedStockFilter(symbol);
                    setActiveTab('trades');
                  }}
                />
              )}

              {activeTab === 'trades' && (
                <TradeDetailsTable
                  trades={trades}
                  monthlyBuyLimit={monthlyBuyLimit}
                  stockFilter={selectedStockFilter}
                  onClearStockFilter={() => setSelectedStockFilter(null)}
                />
              )}

              {activeTab === 'errors' && <ErrorsTable trades={trades} />}
            </div>
          </div>
        )}
      </main>

      {/* Public Educational Disclaimer Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-4 text-center text-[11px] leading-relaxed text-slate-500 sm:px-6">
          For educational and historical analysis purposes only. Uses split-adjusted daily NSE EOD
          data updated after market close (~4:30 PM IST, Mon–Fri). Past screener performance does
          not guarantee future returns. Not SEBI-registered investment advice.
        </div>
      </footer>
    </div>
  );
}
