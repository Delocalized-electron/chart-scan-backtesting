import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Info,
  TrendingDown,
} from 'lucide-react';
import type { OverallSummary } from '../engine/types';

interface KpiCardsProps {
  overall: OverallSummary;
  monthlyBuyLimit: boolean;
}

function formatPct(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

function formatDays(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(1)}d`;
}

export function KpiCards({ overall, monthlyBuyLimit }: KpiCardsProps) {
  const targetShare =
    overall.validTrades > 0 ? (overall.targetHit / overall.validTrades) * 100 : null;
  const slShare =
    overall.validTrades > 0 ? (overall.stoplossHit / overall.validTrades) * 100 : null;

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {/* 1. Total Signals */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          <span>Total Signals</span>
          <Activity className="h-4 w-4 text-slate-400" />
        </div>
        <div className="mt-2 text-2xl font-bold text-slate-900">
          {overall.totalSignals.toLocaleString('en-IN')}
        </div>
        <div className="mt-1 text-xs text-slate-500">
          {overall.uniqueStocks.toLocaleString('en-IN')} unique stocks ·{' '}
          {overall.validTrades.toLocaleString('en-IN')} valid
          {monthlyBuyLimit && ` · ${overall.skipped.toLocaleString('en-IN')} skipped`}
        </div>
      </div>

      {/* 2. Target Hit */}
      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-emerald-800">
          <span>Target Hit</span>
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
        </div>
        <div className="mt-2 text-2xl font-bold text-emerald-700">
          {overall.targetHit.toLocaleString('en-IN')}
        </div>
        <div className="mt-1 text-xs text-emerald-800/80">
          {formatPct(targetShare)} of valid · Avg {formatDays(overall.avgDaysToTarget)}
        </div>
      </div>

      {/* 3. Stoploss Hit */}
      <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-rose-800">
          <span>Stoploss Hit</span>
          <TrendingDown className="h-4 w-4 text-rose-600" />
        </div>
        <div className="mt-2 text-2xl font-bold text-rose-700">
          {overall.stoplossHit.toLocaleString('en-IN')}
        </div>
        <div className="mt-1 text-xs text-rose-800/80">
          {formatPct(slShare)} of valid · Avg {formatDays(overall.avgDaysToStoploss)}
        </div>
      </div>

      {/* 4. Ambiguous (Both Hit) */}
      <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 shadow-xs">
        <div
          className="flex items-center justify-between text-xs font-medium text-amber-800"
          title="Both Target and Stoploss were breached on the exact same trading day. Excluded from Win Rate."
        >
          <span>Ambiguous</span>
          <AlertTriangle className="h-4 w-4 text-amber-600" />
        </div>
        <div className="mt-2 text-2xl font-bold text-amber-700">
          {overall.ambiguous.toLocaleString('en-IN')}
        </div>
        <div className="mt-1 text-xs text-amber-800/80">Both hit same day</div>
      </div>

      {/* 5. Open Trades */}
      <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-blue-800">
          <span>Open Trades</span>
          <Clock className="h-4 w-4 text-blue-600" />
        </div>
        <div className="mt-2 text-2xl font-bold text-blue-700">
          {overall.open.toLocaleString('en-IN')}
        </div>
        <div className="mt-1 text-xs text-blue-800/80">
          Neither hit yet{overall.errors > 0 ? ` · ${overall.errors} errors` : ''}
        </div>
      </div>

      {/* 6. Win Rate & Avg Days */}
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 shadow-xs">
        <div
          className="flex items-center justify-between text-xs font-medium text-indigo-900"
          title="Win Rate = Target Hit ÷ (Target Hit + Stoploss Hit). Ambiguous, Open, and Error rows are excluded."
        >
          <span className="inline-flex items-center gap-1">
            Win Rate
            <Info className="h-3.5 w-3.5 text-indigo-500" />
          </span>
          <Award className="h-4 w-4 text-indigo-600" />
        </div>
        <div className="mt-2 text-2xl font-bold text-indigo-700">
          {formatPct(overall.winRatePct, 2)}
        </div>
        <div className="mt-1 text-xs text-indigo-900/80">
          {overall.resolvedTrades > 0
            ? `${overall.targetHit}/${overall.resolvedTrades} resolved · Avg ${formatDays(overall.avgDaysToHit)}`
            : 'No resolved trades yet'}
        </div>
        {overall.theoreticalExpectancyPct !== null && (
          <div className="mt-0.5 text-[11px] font-medium text-indigo-700/80">
            Expectancy: {overall.theoreticalExpectancyPct >= 0 ? '+' : ''}
            {overall.theoreticalExpectancyPct.toFixed(2)}%
          </div>
        )}
      </div>
    </div>
  );
}
