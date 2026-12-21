/** Null-safe formatters: missing data is shown as "Not available", never as 0 or a guess. */
export const NA = 'Not available';

export const fmtInt = (v: number | null | undefined): string =>
  typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString() : NA;

export const fmtThousands = (v: number | null | undefined): string =>
  typeof v === 'number' && Number.isFinite(v) ? `${(v / 1000).toFixed(0)}k` : NA;

export const fmtSignedPct = (v: number | null | undefined): string =>
  typeof v === 'number' && Number.isFinite(v) ? `+${v}%` : NA;

export const fmtOrNA = (v: string | number | null | undefined): string =>
  v === null || v === undefined || v === '' ? NA : String(v);
