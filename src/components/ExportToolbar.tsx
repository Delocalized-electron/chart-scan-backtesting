import { useState } from 'react';
import { Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import {
  downloadExcelReport,
  downloadStockSummaryCsv,
  downloadTradeDetailsCsv,
  type ExportReportInput,
} from '../services/exporter';

interface ExportToolbarProps {
  reportInput: ExportReportInput;
}

export function ExportToolbar({ reportInput }: ExportToolbarProps) {
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleExcelDownload = async () => {
    setExportError(null);
    setIsExportingExcel(true);
    try {
      await downloadExcelReport(reportInput);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to generate Excel workbook.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
      <button
        type="button"
        disabled={isExportingExcel}
        onClick={() => void handleExcelDownload()}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isExportingExcel ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <FileSpreadsheet className="h-3.5 w-3.5" />
        )}
        {isExportingExcel ? 'Building Excel…' : 'Download Excel (.xlsx)'}
      </button>

      <button
        type="button"
        onClick={() =>
          downloadStockSummaryCsv(
            reportInput.stockSummaries,
            reportInput.config,
            reportInput.monthlyBuyLimit,
          )
        }
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
      >
        <Download className="h-3.5 w-3.5 text-slate-500" />
        Stock CSV
      </button>

      <button
        type="button"
        onClick={() =>
          downloadTradeDetailsCsv(
            reportInput.trades,
            reportInput.config,
            reportInput.monthlyBuyLimit,
          )
        }
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
      >
        <Download className="h-3.5 w-3.5 text-slate-500" />
        Trades CSV
      </button>

      {exportError && <span className="text-xs font-medium text-rose-600">{exportError}</span>}
    </div>
  );
}
