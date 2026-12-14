import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { COL } from '../columns';
import type { Analysis, MissingProduct, SourceData } from '../types';
import type { Change, RuleType } from './rules';

export interface ExportOptions {
  /** Alleen `<ID>` + gewijzigde kolommen (en alleen gewijzigde rijen). */
  onlyChangedColumns: boolean;
  /** Tabblad Wijzigingen als apart bestand in plaats van tweede tabblad. */
  changesAsSeparateFile: boolean;
  /** Ook een CSV (`;`, UTF-8 met BOM) in het bronformaat maken. */
  alsoCsv: boolean;
}
export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { onlyChangedColumns: false, changesAsSeparateFile: false, alsoCsv: false };

export interface ExportChange extends Change {
  reden: string;
  rule: RuleType;
  foutmelding: string;
}

export interface ExportFile {
  name: string;
  mime: string;
  data: Uint8Array | string;
}

export const today = () => new Date().toISOString().slice(0, 10);

export function safeFileName(s: string): string {
  return s
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || '_';
}

/** Werkblad waarin elke cel tekst is (`t: 's'`, formaat `@`). */
export function textSheet(aoa: string[][]): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  let maxC = 0;
  aoa.forEach((row, r) => {
    row.forEach((v, cIdx) => {
      ws[XLSX.utils.encode_cell({ r, c: cIdx })] = { t: 's', v: v ?? '', z: '@' };
      if (cIdx > maxC) maxC = cIdx;
    });
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(aoa.length - 1, 0), c: maxC } });
  ws['!cols'] = (aoa[0] ?? []).map((_, i) => ({ wch: Math.min(60, Math.max(8, ...aoa.slice(0, 200).map((r) => String(r[i] ?? '').length))) }));
  return ws;
}

function workbookBytes(sheets: [string, string[][]][]): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of sheets) XLSX.utils.book_append_sheet(wb, textSheet(aoa), name);
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Rijen voor tabblad `Import`: dezelfde headers en volgorde als de bron. */
export function importRows(
  src: SourceData,
  rowIndices: number[],
  corrected: Map<number, string[]>,
  changes: ExportChange[],
  onlyChangedColumns: boolean,
): string[][] {
  if (!onlyChangedColumns) {
    // Prijzen blijven buiten beschouwing: de prijskolom gaat niet mee terug naar STEP.
    const prijsIdx = src.colIndex[COL.prijs];
    const keep = src.headers.map((_, i) => i).filter((i) => i !== prijsIdx);
    return [keep.map((i) => src.headers[i]), ...rowIndices.map((i) => keep.map((ci) => (corrected.get(i) ?? src.rows[i])[ci] ?? ''))];
  }
  const changedCols = new Set(changes.map((c) => c.kolom));
  const cols = src.headers
    .map((h, i) => [h, i] as const)
    .filter(([h]) => h === COL.id || changedCols.has(h));
  const changedRows = new Set(changes.map((c) => c.rowIndex));
  return [
    cols.map(([h]) => h),
    ...rowIndices.filter((i) => changedRows.has(i)).map((i) => cols.map(([, ci]) => (corrected.get(i) ?? src.rows[i])[ci] ?? '')),
  ];
}

export function changeRows(changes: ExportChange[]): string[][] {
  return [
    ['ID', 'Kolom', 'Oud', 'Nieuw', 'Reden', 'Foutmelding'],
    ...changes.map((c) => [c.id, c.kolom, c.oud, c.nieuw, c.reden, c.foutmelding]),
  ];
}

export function toCsv(aoa: string[][]): string {
  return '﻿' + Papa.unparse(aoa, { delimiter: ';', quotes: true, newline: '\r\n' });
}

/** Bouw het PIM-importbestand (en eventueel losse bestanden) voor één of meer Models. */
export function buildPimExport(
  src: SourceData,
  label: string,
  rowIndices: number[],
  corrected: Map<number, string[]>,
  changes: ExportChange[],
  opts: ExportOptions,
  date = today(),
): ExportFile[] {
  const base = `PIM-import_${safeFileName(label)}_${date}`;
  const imp = importRows(src, rowIndices, corrected, changes, opts.onlyChangedColumns);
  const chg = changeRows(changes);
  const files: ExportFile[] = [];
  if (opts.changesAsSeparateFile) {
    files.push({ name: `${base}.xlsx`, mime: XLSX_MIME, data: workbookBytes([['Import', imp]]) });
    files.push({ name: `${base}_wijzigingen.xlsx`, mime: XLSX_MIME, data: workbookBytes([['Wijzigingen', chg]]) });
  } else {
    files.push({ name: `${base}.xlsx`, mime: XLSX_MIME, data: workbookBytes([['Import', imp], ['Wijzigingen', chg]]) });
  }
  if (opts.alsoCsv) files.push({ name: `${base}.csv`, mime: 'text/csv;charset=utf-8', data: toCsv(imp) });
  return files;
}

export function buildMissingKeysExport(analysis: Analysis, missing: MissingProduct[], date = today()): ExportFile {
  const aoa = [
    ['Variant', 'Productkey', 'Positie', 'In export', 'In dit Model', 'Model in export', 'Geblokkeerd', 'Inactief', 'Active', 'Status'],
    ...missing.map((m) => [
      analysis.entry.variant,
      m.key,
      String(m.position + 1),
      m.inSource ? 'ja' : 'nee',
      m.inModel ? 'ja' : 'nee',
      m.model ?? '',
      m.geblokkeerd ?? '',
      m.inactief ?? '',
      m.active ?? '',
      m.status,
    ]),
  ];
  return {
    name: `Te-controleren-productkeys_${safeFileName(analysis.match.model ?? analysis.entry.variant)}_${date}.xlsx`,
    mime: XLSX_MIME,
    data: workbookBytes([['Productkeys', aoa]]),
  };
}

export interface AnalysisRow {
  analysis: Analysis;
  status: string;
}

export function buildAnalysisExport(rows: AnalysisRow[], date = today()): ExportFile {
  const aoa = [
    ['Variant (log)', 'Model (PIM)', 'Koppeling', 'Foutsoort(en)', 'Actie bij', 'Gedeeld Model', '# items', '# ontbrekende producten', 'Status', 'Bevindingen', 'Foutmelding'],
    ...rows.map(({ analysis: a, status }) => [
      a.entry.variant,
      a.match.model ?? '',
      a.match.kind,
      a.errorKinds.join(', '),
      a.actieBij.join(', '),
      a.shared.level ?? '',
      String(a.match.rows.length),
      String(a.missing.length),
      status,
      a.findings.map((f) => `${f.titel}: ${f.uitleg}`).join('\n'),
      a.entry.causeRaw,
    ]),
  ];
  return { name: `Analyse_foutlog_${date}.xlsx`, mime: XLSX_MIME, data: workbookBytes([['Analyse', aoa]]) };
}
