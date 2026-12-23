import { AlertTriangle, ArrowRight, Loader2, RefreshCw, XCircle } from 'lucide-react';
import type { OhlcLoadProgress } from '../services/ohlcLoader';

interface FetchProgressProps {
  progress: OhlcLoadProgress;
  isFetching: boolean;
  failedSymbols: readonly string[];
  errorMessage?: string | null;
  onCancel: () => void;
  onRetryFailed: () => void;
  onContinueWithLoaded: () => void;
}

export function FetchProgress({
  progress,
  isFetching,
  failedSymbols,
  errorMessage,
  onCancel,
  onRetryFailed,
  onContinueWithLoaded,
}: FetchProgressProps) {
  const completed = progress.loaded + progress.failed;
  const pct = progress.total > 0 ? Math.min(100, Math.round((completed / progress.total) * 100)) : 0;

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {isFetching ? (
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
          )}
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {isFetching
                ? 'Loading NSE Historical EOD Prices…'
                : 'Some Stock Files Could Not Be Loaded'}
            </h2>
            <p className="text-xs text-slate-500">
              Loading NSE prices: <strong>{progress.loaded}</strong> /{' '}
              <strong>{progress.total}</strong> stocks
              {progress.fromCache > 0 && ` (${progress.fromCache} from local cache)`}
            </p>
          </div>
        </div>

        <span className="font-mono text-sm font-semibold text-indigo-700">{pct}%</span>
      </div>

      {/* Progress Bar */}
      <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-200 ${
            failedSymbols.length > 0 && !isFetching ? 'bg-amber-500' : 'bg-indigo-600'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      {errorMessage && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMessage}
        </div>
      )}

      {isFetching ? (
        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <XCircle className="h-4 w-4 text-slate-500" />
            Cancel
          </button>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {failedSymbols.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <strong>{failedSymbols.length}</strong> stock(s) failed due to a temporary network
              error: {failedSymbols.slice(0, 10).join(', ')}
              {failedSymbols.length > 10 ? ` +${failedSymbols.length - 10} more` : ''}.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3">
            {failedSymbols.length > 0 && (
              <button
                type="button"
                onClick={onRetryFailed}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Failed ({failedSymbols.length})
              </button>
            )}
            <button
              type="button"
              onClick={onContinueWithLoaded}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              View Results Anyway
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
