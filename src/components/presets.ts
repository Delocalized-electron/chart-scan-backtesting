export const PRESET_CONFIGS: ReadonlyArray<{
  label: string;
  targetPct: number;
  stoplossPct: number;
}> = [
  { label: '5% / 5%', targetPct: 5, stoplossPct: 5 },
  { label: '10% / 5%', targetPct: 10, stoplossPct: 5 },
  { label: '8% / 4%', targetPct: 8, stoplossPct: 4 },
  { label: '3% / 3%', targetPct: 3, stoplossPct: 3 },
];
