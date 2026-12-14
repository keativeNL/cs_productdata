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
function detectExtraCols(headers: string[], rows: string[][], standardIdx: Set<number>): SourceData['extraCols'] {
  const extra: SourceData['extraCols'] = {};
  headers.forEach((h, i) => {
    if (standardIdx.has(i)) return;
    const lh = h.toLowerCase();
    // STEP-naam van het item, kolom "<Name>" (niet "Cloudsuite Variant Naam").
    if (!extra.name && normalizeHeader(h) === 'name') {
      extra.name = h;
      return;
    }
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

/** Vergelijkbare vorm van een kolomkop: zonder BOM, aanhalingstekens, `<>`, hoofdletters en dubbele spaties. */
export const normalizeHeader = (h: string) =>
  h
    .replace(/^\ufeff/, '')
    .replace(/^["']+|["']+$/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const HEADER_ALIASES: Record<string, string[]> = {
  '<ID>': ['id', 'step id', 'node id', 'stepid'],
};

/** Kies het scheidingsteken dat in de eerste regels het vaakst (buiten aanhalingstekens) voorkomt. */
export function detectDelimiter(text: string): string {
  const sample = text.slice(0, 20000).split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  const score: Record<string, number> = { ';': 0, '\t': 0, ',': 0, '|': 0 };
  for (const line of sample) {
    let inQ = false;
    for (const ch of line) {
      if (ch === '"') inQ = !inQ;
      else if (!inQ && ch in score) score[ch]++;
    }
  }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ';';
}

const DELIM_NAME: Record<string, string> = { ';': 'puntkomma', '\t': 'tab', ',': 'komma', '|': 'pipe' };

/**
 * Parse de PIM-export. Alles blijft tekst (geen type-inferentie), ruwe waarden worden bewaard.
 * Scheidingsteken (;, tab, komma) en de kopregel (binnen de eerste 20 regels) worden automatisch herkend;
 * koppen worden hoofdletter- en spatie-ongevoelig gekoppeld, maar de export schrijft de originele koppen terug.
 */
export function parseSourceCsv(text: string, fileName?: string): SourceData {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const delimiter = detectDelimiter(text);
  const result = Papa.parse<string[]>(text, {
    delimiter,
    quoteChar: '"',
    dynamicTyping: false,
    skipEmptyLines: 'greedy',
  });
  const data = result.data;
  if (data.length === 0) throw new SourceParseError('Het bronbestand is leeg.');

  // Zoek de kopregel en koppel de standaardkoppen.
  const mapHeaders = (row: string[]) => {
    const norm = row.map(normalizeHeader);
    const idx: Record<string, number> = {};
    for (const std of STANDARD_HEADERS) {
      const wanted = [normalizeHeader(std), ...(HEADER_ALIASES[std] ?? [])];
      const i = norm.findIndex((n) => wanted.includes(n));
      if (i >= 0) idx[std] = i;
    }
    return idx;
  };
  let headerRow = -1;
  let std: Record<string, number> = {};
  for (let r = 0; r < Math.min(20, data.length); r++) {
    const m = mapHeaders(data[r]);
    if (REQUIRED_HEADERS.every((h) => h in m)) {
      headerRow = r;
      std = m;
      break;
    }
  }
  if (headerRow < 0) {
    const first = data[0].slice(0, 8).map((h) => `"${h.length > 40 ? h.slice(0, 40) + '…' : h}"`);
    const looksLikeLog = /\{\s*"(group_by|name|attributes|products|overrule_product_name)"/.test(text.slice(0, 5000));
    throw new SourceParseError(
      looksLikeLog
        ? 'Dit lijkt de foutlog, niet de PIM-export. Sleep de foutlog in het rechtervak en de CS_Varianten-export in dit vak.'
        : `Verplichte kolommen <ID> en Model niet gevonden. Herkend scheidingsteken: ${DELIM_NAME[delimiter]}. ` +
            `Eerste regel bevat ${data[0].length} kolom(men): ${first.join(', ')}${data[0].length > 8 ? ', …' : ''}.`,
    );
  }

  const headers = data[headerRow];
  const colIndex: Record<string, number> = {};
  headers.forEach((h, i) => {
    if (!(h in colIndex)) colIndex[h] = i;
  });
  Object.assign(colIndex, std);

  const warnings: string[] = [];
  if (delimiter !== ';') warnings.push(`Scheidingsteken is ${DELIM_NAME[delimiter]} in plaats van puntkomma.`);
  if (headerRow > 0) warnings.push(`${headerRow} regel(s) boven de kopregel overgeslagen.`);
  const renamed = Object.entries(std).filter(([h, i]) => headers[i] !== h);
  if (renamed.length) warnings.push(`Koppen anders geschreven, wel herkend: ${renamed.map(([h, i]) => `"${headers[i]}" = ${h}`).join(', ')}.`);
  const missingStd = STANDARD_HEADERS.filter((h) => !(h in std));
  if (missingStd.length) warnings.push(`Kolommen niet gevonden: ${missingStd.join(', ')}`);
  const badRows = result.errors.filter((e) => e.type !== 'Delimiter').length;
  if (badRows) warnings.push(`${badRows} parse-meldingen in de CSV (bijv. aanhalingstekens of aantal kolommen).`);

  const width = headers.length;
  const rows = data.slice(headerRow + 1);
  for (const r of rows) {
    while (r.length < width) r.push('');
  }
  return {
    headers,
    rows,
    colIndex,
    fileName,
    exportDate: exportDateFromFileName(fileName),
    extraCols: detectExtraCols(headers, rows, new Set(Object.values(std))),
    warnings,
    delimiter,
  };
}

export function cell(src: SourceData, row: number, header: string): string {
  const i = src.colIndex[header];
  return i === undefined ? '' : (src.rows[row][i] ?? '');
}
