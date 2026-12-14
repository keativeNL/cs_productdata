import Papa from 'papaparse';
import { REQUIRED_HEADERS, STANDARD_HEADERS } from '../columns';
import type { SourceData } from '../types';

export class SourceParseError extends Error {}

/** Haal een datum (yyyy-mm-dd) uit de bestandsnaam van de export, bijv. `CS_Varianten-2025-06-10.csv`. */
export function exportDateFromFileName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  let m = name.match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = name.match(/(\d{2})[-_.](\d{2})[-_.](20\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return undefined;
}

/** Herken optionele extra kolommen (bovenliggend product, Artikelnummer ERP, klantnummer). */
function detectExtraCols(headers: string[], rows: string[][]): SourceData['extraCols'] {
  const extra: SourceData['extraCols'] = {};
  headers.forEach((h, i) => {
    if (STANDARD_HEADERS.includes(h)) return;
    const lh = h.toLowerCase();
    if (!extra.erp && (lh.includes('att_cdprodext') || /artikelnummer\s*erp/.test(lh))) extra.erp = h;
    else if (!extra.klant && lh.includes('klantnummer')) extra.klant = h;
    else if (!extra.parent && (lh.includes('bovenliggend') || lh.includes('parent'))) extra.parent = h;
    else if (!extra.parent) {
      // Kolom waarvan de gevulde waarden overwegend met `prd-` beginnen.
      let filled = 0;
      let prd = 0;
      for (let r = 0; r < rows.length && filled < 500; r++) {
        const v = (rows[r][i] ?? '').trim();
        if (!v) continue;
        filled++;
        if (v.startsWith('prd-')) prd++;
      }
      if (filled > 0 && prd / filled > 0.8) extra.parent = h;
    }
  });
  return extra;
}

/**
 * Parse de PIM-export. Alles blijft tekst (geen type-inferentie), ruwe waarden worden bewaard.
 */
export function parseSourceCsv(text: string, fileName?: string): SourceData {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const result = Papa.parse<string[]>(text, {
    delimiter: ';',
    quoteChar: '"',
    dynamicTyping: false,
    skipEmptyLines: 'greedy',
  });
  const data = result.data;
  if (data.length === 0) throw new SourceParseError('Het bronbestand is leeg.');
  const headers = data[0];
  const colIndex: Record<string, number> = {};
  headers.forEach((h, i) => {
    if (!(h in colIndex)) colIndex[h] = i;
  });
  const missingRequired = REQUIRED_HEADERS.filter((h) => !(h in colIndex));
  if (missingRequired.length) {
    throw new SourceParseError(
      `Verplichte kolom(men) ontbreken: ${missingRequired.join(', ')}. Is dit een CS_Varianten-export met ';' als scheidingsteken?`,
    );
  }
  const warnings: string[] = [];
  const missingStd = STANDARD_HEADERS.filter((h) => !(h in colIndex));
  if (missingStd.length) warnings.push(`Kolommen niet gevonden: ${missingStd.join(', ')}`);
  const badRows = result.errors.filter((e) => e.type !== 'Delimiter').length;
  if (badRows) warnings.push(`${badRows} parse-meldingen in de CSV (bijv. aanhalingstekens of aantal kolommen).`);

  const width = headers.length;
  const rows = data.slice(1);
  for (const r of rows) {
    while (r.length < width) r.push('');
  }
  return {
    headers,
    rows,
    colIndex,
    fileName,
    exportDate: exportDateFromFileName(fileName),
    extraCols: detectExtraCols(headers, rows),
    warnings,
  };
}

export function cell(src: SourceData, row: number, header: string): string {
  const i = src.colIndex[header];
  return i === undefined ? '' : (src.rows[row][i] ?? '');
}
