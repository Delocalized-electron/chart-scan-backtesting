interface MonthlyBuyLimitCheckboxProps {
  checked: boolean;
  onChange: (next: boolean) => void;
}

export function MonthlyBuyLimitCheckbox({ checked, onChange }: MonthlyBuyLimitCheckboxProps) {
  return (
    <label
      className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700"
      title="After a buy, further signals for the same stock are skipped until the same date next month."
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer accent-indigo-600"
      />
      Buy each stock only once a month
    </label>
  );
}
