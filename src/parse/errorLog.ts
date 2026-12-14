import type { LogEntry, ParsedCause, PositionError } from '../types';
import { fixMojibake } from './encoding';

function unquote(s: string): string {
  const t = s.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).replace(/""/g, '"');
  return s;
}

function messagesOf(v: unknown): string[] {
  if (v === null || v === undefined) return [];
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(messagesOf);
  if (typeof v === 'object') return Object.values(v as Record<string, unknown>).flatMap(messagesOf);
  return [String(v)];
}

function isEmptyPos(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v as object).length === 0;
  return false;
}

/** Waarden uit `"['group_by_attributes', 'group_by_variant']" is not a valid choice.` */
export function groupByValues(messages: string[]): string[] {
  const out: string[] = [];
  for (const m of messages) {
    const list = m.match(/\[([^\]]*)\]/);
    if (list) {
      for (const q of list[1].matchAll(/'([^']*)'|"([^"]*)"/g)) out.push(q[1] ?? q[2]);
      if (!list[1].trim()) out.push('');
      continue;
    }
    const single = m.match(/^"(.*)" is not a valid choice/);
    if (single) out.push(single[1]);
  }
  return out;
}

function positionErrors(arr: unknown, re: RegExp): { positions: number; errors: PositionError[] } {
  const list = Array.isArray(arr) ? arr : [arr];
  const errors: PositionError[] = [];
  list.forEach((item, position) => {
    if (isEmptyPos(item)) return;
    for (const message of messagesOf(item)) {
      const m = message.match(re);
      errors.push({ position, key: m ? m[1] : undefined, message });
    }
  });
  return { positions: list.length, errors };
}

const KNOWN = new Set(['group_by', 'name', 'overrule_product_name', 'attributes', 'products']);

export function parseCause(raw: string): ParsedCause {
  const cause: ParsedCause = { unknown: {} };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    cause.jsonError = `Geen geldige JSON: ${(e as Error).message}`;
    return cause;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    cause.unknown['(root)'] = json;
    return cause;
  }
  const o = json as Record<string, unknown>;
  if ('group_by' in o) {
    const messages = messagesOf(o.group_by);
    cause.groupBy = { messages, values: groupByValues(messages) };
  }
  if ('name' in o) cause.name = messagesOf(o.name);
  if ('overrule_product_name' in o) cause.overrule = messagesOf(o.overrule_product_name);
  if ('attributes' in o) cause.attributes = positionErrors(o.attributes, /Attribute with key=(.+?) not found/s);
  if ('products' in o) cause.products = positionErrors(o.products, /Product with key=(.+?) not found/s);
  for (const [k, v] of Object.entries(o)) if (!KNOWN.has(k)) cause.unknown[k] = v;
  return cause;
}

/** Splits één logregel in variant en oorzaak. Tab heeft voorrang; anders `;`/`,` vóór de JSON. */
function splitLine(line: string): [string, string] | null {
  const tab = line.indexOf('\t');
  if (tab >= 0) return [line.slice(0, tab), line.slice(tab + 1)];
  // Cloudsuite-exportformaat: `1000001010;productvariant;Fout;<Variant>;<JSON>;`
  // De variant is het veld direct vóór de JSON.
  const js = line.search(/;\s*"?\{/);
  if (js >= 0) {
    const fields = line.slice(0, js).split(';');
    return [fields[fields.length - 1], line.slice(js + 1)];
  }
  const m = line.match(/^(.*?)[;,]\s*("?\{.*)$/);
  if (m) return [m[1], m[2]];
  // Tabs vervangen door spaties (bijv. na kopiëren in Kladblok): splits op witruimte vóór de JSON.
  const ws = line.match(/^(.*?)\s+("?\{.*)$/);
  if (ws && ws[1].trim()) return [ws[1], ws[2]];
  return null;
}

export interface ErrorLogResult {
  entries: LogEntry[];
  skipped: { line: number; text: string }[];
}

/**
 * Parse de foutlog. Ondersteund per regel: `Variant<TAB>Oorzaak` (optionele header),
 * `Variant;Oorzaak` en het Cloudsuite-formaat `1000001010;productvariant;Fout;Variant;Oorzaak;`.
 */
export function parseErrorLog(text: string): ErrorLogResult {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const entries: LogEntry[] = [];
  const skipped: ErrorLogResult['skipped'] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  lines.forEach((rawLine, i) => {
    const line = rawLine.replace(/\r$/, '');
    if (!line.trim()) return;
    const parts = splitLine(line);
    if (!parts) {
      skipped.push({ line: i + 1, text: line });
      return;
    }
    const variantRaw = unquote(parts[0]);
    const causeRaw = unquote(parts[1].trim().replace(/;+$/, '')).trim();
    if (/^variant$/i.test(variantRaw.trim()) && /^oorzaak$/i.test(causeRaw.trim())) return;
    const dedupe = `${variantRaw}\u0000${causeRaw}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    const enc = fixMojibake(variantRaw);
    const causeFixed = fixMojibake(causeRaw).text;
    entries.push({
      line: i + 1,
      variant: enc.text,
      variantRaw,
      encodingFixed: enc.fixed,
      causeRaw: causeFixed,
      cause: parseCause(causeFixed),
    });
  });
  return { entries, skipped };
}

/** Zet de rijen van een Excel-blad (eerste twee kolommen) om naar logtekst. */
export function sheetRowsToLogText(rows: unknown[][]): string {
  return rows
    .filter((r) => r && r.length >= 2 && r[0] !== undefined && r[0] !== null)
    .map((r) => `${String(r[0])}\t${String(r[1] ?? '')}`)
    .join('\n');
}
