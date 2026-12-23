import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { FileSpreadsheet, ShieldCheck, Sparkles, UploadCloud, AlertCircle } from 'lucide-react';
import { MAX_FILE_SIZE_BYTES } from '../engine/fileParser';

interface FileDropzoneProps {
  onFileSelected: (file: File) => void;
  onLoadSample: () => void;
  error?: string | null;
  isLoadingFile?: boolean;
}

export function FileDropzone({
  onFileSelected,
  onLoadSample,
  error,
  isLoadingFile = false,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleFile = (file: File | undefined) => {
    setLocalError(null);
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setLocalError('Please upload a Chartink .csv file or an Excel (.xlsx / .xls) workbook.');
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setLocalError('File exceeds the 10 MB limit. Please upload a smaller export.');
      return;
    }

    onFileSelected(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFile(e.target.files?.[0]);
    e.target.value = '';
  };

  const displayedError = localError || error;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="text-center">
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Measure Target vs. Stoploss Hits on Your Chartink Scans
        </h2>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-600 sm:text-base">
          Upload your Chartink backtest history CSV or Excel file to see exact NSE Target Hit,
          Stoploss Hit, Win Rate, and Holding Days—instantly in your browser.
        </p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed bg-white p-8 text-center transition-all sm:p-12 ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50/40 shadow-md'
            : 'border-slate-300 shadow-sm hover:border-indigo-400'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          onChange={handleInputChange}
          className="hidden"
          aria-label="Upload Chartink CSV or Excel file"
        />

        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
          <UploadCloud className="h-7 w-7" />
        </div>

        <h3 className="mt-4 text-lg font-semibold text-slate-900">
          Drop your Chartink CSV or Excel file here
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          Supports <span className="font-medium text-slate-700">.csv</span>,{' '}
          <span className="font-medium text-slate-700">.xlsx</span>, and{' '}
          <span className="font-medium text-slate-700">.xls</span> up to 10 MB
        </p>

        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            type="button"
            disabled={isLoadingFile}
            onClick={() => inputRef.current?.click()}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {isLoadingFile ? 'Reading File…' : 'Choose File'}
          </button>

          <button
            type="button"
            disabled={isLoadingFile}
            onClick={onLoadSample}
            className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Try Sample Chartink CSV
          </button>
        </div>

        {displayedError && (
          <div
            role="alert"
            className="mx-auto mt-6 flex max-w-xl items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-left text-sm text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{displayedError}</span>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <h4 className="text-sm font-semibold text-slate-900">100% Private &amp; Browser-Local</h4>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
              Your file never leaves your browser. Backtesting runs completely on your device using
              public NSE end-of-day price data.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4">
          <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
          <div>
            <h4 className="text-sm font-semibold text-slate-900">Expected Chartink Format</h4>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
              Standard Chartink backtest columns{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800">
                date, symbol, marketcapname, sector
              </code>
              . Custom column headers can be mapped in the next step.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
