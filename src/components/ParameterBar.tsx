import { Upload } from 'lucide-react';
import type { BacktestConfig } from '../engine/types';
import type { ExportReportInput } from '../services/exporter';
import { ExportToolbar } from './ExportToolbar';
import { MonthlyBuyLimitCheckbox } from './MonthlyBuyLimitCheckbox';
import { PRESET_CONFIGS } from './presets';

interface ParameterBarProps {
  fileName: string;
  config: BacktestConfig;
  onConfigChange: (next: BacktestConfig) => void;
  monthlyBuyLimit: boolean;
  onMonthlyBuyLimitChange: (next: boolean) => void;
  onUploadAnother: () => void;
  reportInput: ExportReportInput;
}

export function ParameterBar({
  fileName,
  config,
  onConfigChange,
  monthlyBuyLimit,
  onMonthlyBuyLimitChange,
  onUploadAnother,
  reportInput,
}: ParameterBarProps) {
  const handleNumberChange = (field: keyof BacktestConfig, raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    if (field === 'targetPct' && (parsed < 0.1 || parsed > 500)) return;
    if (field === 'stoplossPct' && (parsed < 0.1 || parsed > 99.9)) return;
    onConfigChange({ ...config, [field]: parsed });
  };

  return (
    <div className="sticky top-0 z-20 -mx-4 border-b border-slate-200 bg-white/95 px-4 py-3 shadow-xs backdrop-blur-sm sm:-mx-6 sm:px-6">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onUploadAnother}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5 text-slate-500" />
            New File
          </button>

          <span className="hidden max-w-44 truncate text-xs font-medium text-slate-500 sm:inline">
            {fileName}
          </span>

          <div className="flex flex-wrap items-center gap-2.5 border-slate-200 sm:border-l sm:pl-3">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <span>Target</span>
              <div className="relative w-20">
                <input
                  type="number"
                  min={0.1}
                  max={500}
                  step={0.5}
                  value={config.targetPct}
                  onChange={(e) => handleNumberChange('targetPct', e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2 py-1 pr-5 text-xs font-bold text-emerald-700 focus:border-emerald-500 focus:outline-none"
                />
                <span className="pointer-events-none absolute inset-y-0 right-1.5 flex items-center text-[11px] text-slate-400">
                  %
                </span>
              </div>
            </label>

            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <span>Stoploss</span>
              <div className="relative w-20">
                <input
                  type="number"
                  min={0.1}
                  max={99.9}
                  step={0.5}
                  value={config.stoplossPct}
                  onChange={(e) => handleNumberChange('stoplossPct', e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2 py-1 pr-5 text-xs font-bold text-rose-700 focus:border-rose-500 focus:outline-none"
                />
                <span className="pointer-events-none absolute inset-y-0 right-1.5 flex items-center text-[11px] text-slate-400">
                  %
                </span>
              </div>
            </label>

            <div className="hidden items-center gap-1 md:flex">
              {PRESET_CONFIGS.map((preset) => {
                const active =
                  config.targetPct === preset.targetPct &&
                  config.stoplossPct === preset.stoplossPct;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onConfigChange({
                        targetPct: preset.targetPct,
                        stoplossPct: preset.stoplossPct,
                      })
                    }
                    className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <MonthlyBuyLimitCheckbox
              checked={monthlyBuyLimit}
              onChange={onMonthlyBuyLimitChange}
            />
          </div>
        </div>

        <ExportToolbar reportInput={reportInput} />
      </div>
    </div>
  );
}
