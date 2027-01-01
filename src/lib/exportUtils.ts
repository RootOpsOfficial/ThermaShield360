/**
 * Client-side SitRep / report export utilities with strict CSV formula-injection neutralization.
 * Neutralizes spreadsheet formulas starting with =, +, -, @, \t, or \r (OWASP CSV Injection mitigation).
 */

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsPrefix = /^[=+\-@\t\r]/.test(raw);
  const neutralized = needsPrefix ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ExportProvenance {
  title: string;
  workspace: string;
  location: string;
  generatedAtIso: string;
  dataNotice: string;
}

export function exportRowsToCsv(
  filenameBase: string,
  headers: string[],
  rows: Array<Array<unknown>>,
  provenance: ExportProvenance
): void {
  const metaLines = [
    `# Report: ${sanitizeCsvCell(provenance.title)}`,
    `# Workspace: ${sanitizeCsvCell(provenance.workspace)}`,
    `# Location: ${sanitizeCsvCell(provenance.location)}`,
    `# GeneratedAtUTC: ${sanitizeCsvCell(provenance.generatedAtIso)}`,
    `# Notice: ${sanitizeCsvCell(provenance.dataNotice)}`,
  ];
  const headerLine = headers.map(sanitizeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(sanitizeCsvCell).join(','));
  const csv = [...metaLines, headerLine, ...dataLines].join('\r\n');
  const safeBase = filenameBase.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase();
  triggerDownload(csv, `${safeBase}.csv`, 'text/csv;charset=utf-8;');
}

export function exportToJson(
  filenameBase: string,
  payload: unknown,
  provenance: ExportProvenance
): void {
  const envelope = {
    provenance,
    data: payload,
  };
  const safeBase = filenameBase.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase();
  triggerDownload(JSON.stringify(envelope, null, 2), `${safeBase}.json`, 'application/json;charset=utf-8;');
}

export function openPrintableSitRep(): void {
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print();
  }
}
