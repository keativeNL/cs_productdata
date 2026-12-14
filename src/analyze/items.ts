import { COL, GROUP_BY_ATTRIBUTES, GROUP_BY_VARIANT } from '../columns';
import { splitAttributes } from './groupModels';

/** Eén rij uit de bron (of gecorrigeerde kopie), met zijn index in de bron. */
export interface Item {
  index: number;
  values: string[];
}

export interface Cols {
  colIndex: Record<string, number>;
}

export const val = (c: Cols, it: Item, header: string): string => {
  const i = c.colIndex[header];
  return i === undefined ? '' : (it.values[i] ?? '');
};
export const tval = (c: Cols, it: Item, header: string) => val(c, it, header).trim();

export function prefixOf(id: string): string {
  const t = id.trim();
  if (t.startsWith('custom-item-')) return 'custom-item';
  if (t.startsWith('sam-item-')) return 'sam-item';
  if (t.startsWith('item-')) return 'item';
  const m = t.match(/^(.*)-[^-]*$/);
  return m ? m[1] : t;
}

export function idNumber(id: string): number | undefined {
  const m = id.trim().match(/(\d+)$/);
  return m ? Number(m[1]) : undefined;
}

export const isEmptyVariant = (c: Cols, it: Item) =>
  !tval(c, it, COL.active) && !tval(c, it, COL.attributen) && !tval(c, it, COL.groupBy);

/** Lege Group by lijkt als group_by_attributes meegestuurd te worden. */
export const effectiveGroupBy = (c: Cols, it: Item) => tval(c, it, COL.groupBy) || GROUP_BY_ATTRIBUTES;

/** Lege Naam wordt vervangen door de Model-waarde. */
export const effectiveName = (c: Cols, it: Item) => {
  const n = val(c, it, COL.naam);
  return n.trim() ? n : val(c, it, COL.model);
};

/** overrule_product_name: TRUE bij group_by_variant mét naam, anders FALSE. */
export const overrule = (c: Cols, it: Item) =>
  effectiveGroupBy(c, it) === GROUP_BY_VARIANT && tval(c, it, COL.naam) !== '';

export const attributeSet = (c: Cols, it: Item) => [...new Set(splitAttributes(val(c, it, COL.attributen)))].sort().join(';');

export function countBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const a = m.get(k);
    if (a) a.push(it);
    else m.set(k, [it]);
  }
  return m;
}

/** Map gesorteerd op grootte (groot → klein), daarna alfabetisch. */
export function sortedGroups<T>(m: Map<string, T[]>): [string, T[]][] {
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
}

export const normalizeName = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export interface NameAnalysis {
  names: [string, Item[]][];
  conflict: boolean;
  /** Alle namen gelijk na negeren van hoofdletters en spaties. */
  onlyCaseOrSpace: boolean;
}

export function analyzeNames(c: Cols, items: Item[]): NameAnalysis {
  const names = sortedGroups(countBy(items, (it) => effectiveName(c, it)));
  const conflict = names.length > 1;
  const onlyCaseOrSpace = conflict && new Set(names.map(([n]) => normalizeName(n))).size === 1;
  return { names, conflict, onlyCaseOrSpace };
}

export function hasWhitespaceIssue(v: string): boolean {
  return v !== v.trim() || /[\r\n\t]/.test(v) || v.split(';').some((p) => p.length > 0 && p !== p.trim() && p.trim() !== '');
}
