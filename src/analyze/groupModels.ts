import { COL } from '../columns';
import { cell } from '../parse/sourceCsv';
import type { MatchResult, SourceData } from '../types';

export interface SourceIndex {
  /** Model-waarde (ruw) → rij-indexen. Lege Model-waarden worden niet geïndexeerd. */
  byModel: Map<string, number[]>;
  byNoLeadingZero: Map<string, string[]>;
  byLower: Map<string, string[]>;
  byId: Map<string, number>;
}

export const stripLeadingZeros = (s: string) => s.replace(/^0+(?=.)/, '');

function push<K, V>(map: Map<K, V[]>, k: K, v: V) {
  const a = map.get(k);
  if (a) a.push(v);
  else map.set(k, [v]);
}

export function buildIndex(src: SourceData): SourceIndex {
  const byModel = new Map<string, number[]>();
  const byId = new Map<string, number>();
  const mi = src.colIndex[COL.model];
  const ii = src.colIndex[COL.id];
  src.rows.forEach((r, i) => {
    const m = r[mi] ?? '';
    if (m.trim() !== '') push(byModel, m, i);
    const id = (r[ii] ?? '').trim();
    if (id) byId.set(id, i);
  });
  const byNoLeadingZero = new Map<string, string[]>();
  const byLower = new Map<string, string[]>();
  for (const m of byModel.keys()) {
    push(byNoLeadingZero, stripLeadingZeros(m.trim()), m);
    push(byLower, m.trim().toLowerCase(), m);
  }
  return { byModel, byNoLeadingZero, byLower, byId };
}

/** Koppel een log-variant aan Model-rijen (§3.3). */
export function matchModel(variant: string, idx: SourceIndex): MatchResult {
  const exact = idx.byModel.get(variant) ?? idx.byModel.get(variant.trim());
  if (exact) return { kind: 'exact', model: idx.byModel.has(variant) ? variant : variant.trim(), rows: exact };

  const lz = idx.byNoLeadingZero.get(stripLeadingZeros(variant.trim()));
  if (lz && lz.length) {
    // Voorkeur voor een waarde die daadwerkelijk een voorloopnul heeft.
    const model = lz.find((m) => m.trim() !== variant.trim()) ?? lz[0];
    return { kind: 'leadingZero', model, rows: idx.byModel.get(model)! };
  }
  const ci = idx.byLower.get(variant.trim().toLowerCase());
  if (ci && ci.length) {
    const model = ci[0];
    return { kind: 'caseInsensitive', model, rows: idx.byModel.get(model)! };
  }
  return { kind: 'none', rows: [] };
}

/** Splits een Attributen-cel in getrimde keys. */
export function splitAttributes(value: string): string[] {
  return value
    .split(';')
    .map((k) => k.trim())
    .filter(Boolean);
}

export interface WorkingKeys {
  /** key → aantal Models (zonder fout in de log) waarin de key voorkomt. */
  counts: Map<string, number>;
}

/** "Werkende keys": attribuut-keys die voorkomen in Models die niet in de foutlog staan. */
export function workingKeys(src: SourceData, idx: SourceIndex, errorModels: Set<string>): WorkingKeys {
  const counts = new Map<string, number>();
  for (const [model, rows] of idx.byModel) {
    if (errorModels.has(model)) continue;
    const keys = new Set<string>();
    for (const r of rows) for (const k of splitAttributes(cell(src, r, COL.attributen))) keys.add(k);
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return { counts };
}
