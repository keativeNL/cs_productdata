import { COL, GROUP_BY_ATTRIBUTES, GROUP_BY_VARIANT } from '../columns';
import type { Cluster, SharedModelResult, SourceData } from '../types';
import { type Cols, type Item, attributeSet, countBy, isEmptyVariant, prefixOf, sortedGroups, tval } from './items';

const gbShort = (gb: string) =>
  gb === GROUP_BY_VARIANT ? 'variant' : gb === GROUP_BY_ATTRIBUTES ? 'attributes' : gb || 'leeg';

function prefixCount(c: Cols, items: Item[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of items) {
    const p = prefixOf(tval(c, it, COL.id));
    out[p] = (out[p] ?? 0) + 1;
  }
  return out;
}

function makeCluster(c: Cols, label: string, items: Item[]): Cluster {
  const gb = sortedGroups(countBy(items, (it) => tval(c, it, COL.groupBy)))[0]?.[0] ?? '';
  const at = sortedGroups(countBy(items, (it) => attributeSet(c, it)))[0]?.[0] ?? '';
  return { label, groupBy: gb, attributes: at, rows: items.map((i) => i.index), prefixes: prefixCount(c, items) };
}

/**
 * D1: één Model-waarde gebruikt door meerdere producten.
 * - zeker: meerdere ID-prefixen of meerdere bovenliggende product-ID's;
 * - waarschijnlijk: ≥ 2 clusters (Group by + Attributen) van elk ≥ 2 items.
 */
export function detectSharedModel(
  c: Cols & { extraCols?: SourceData['extraCols'] },
  items: Item[],
): SharedModelResult {
  const emptyRows = items.filter((it) => isEmptyVariant(c, it)).map((it) => it.index);

  const parentCol = c.extraCols?.parent;
  if (parentCol) {
    const withParent = items.filter((it) => tval(c, it, parentCol));
    const byParent = sortedGroups(countBy(withParent, (it) => tval(c, it, parentCol)));
    if (byParent.length > 1) {
      return {
        level: 'zeker',
        reason: `${byParent.length} verschillende bovenliggende producten (${byParent.map(([p, a]) => `${p}: ${a.length}×`).join(', ')}).`,
        clusters: byParent.map(([p, a]) => makeCluster(c, p, a)),
        emptyRows,
      };
    }
  }

  const byPrefix = sortedGroups(countBy(items, (it) => prefixOf(tval(c, it, COL.id))));
  if (byPrefix.length > 1) {
    // item- houdt het Model; zet dat cluster vooraan.
    byPrefix.sort((a, b) => (a[0] === 'item' ? -1 : b[0] === 'item' ? 1 : 0));
    return {
      level: 'zeker',
      reason: `Meerdere ID-prefixen: ${byPrefix.map(([p, a]) => `${a.length}× ${p}-`).join(', ')}. Dit zijn verschillende producten.`,
      clusters: byPrefix.map(([p, a]) => makeCluster(c, p, a)),
      emptyRows,
    };
  }

  const nonEmpty = items.filter((it) => !isEmptyVariant(c, it));
  const combos = sortedGroups(countBy(nonEmpty, (it) => `${tval(c, it, COL.groupBy)}\u0000${attributeSet(c, it)}`));
  const big = combos.filter(([, a]) => a.length >= 2);
  const clusters = combos.map(([k, a]) => {
    const [gb, at] = k.split('\u0000');
    return makeCluster(c, `${gbShort(gb)}: ${at || '(geen attributen)'}`, a);
  });
  if (big.length >= 2) {
    return {
      level: 'waarschijnlijk',
      reason: `De items vallen uiteen in ${combos.length} groepen met een andere combinatie van Group by en Attributen: ${clusters
        .map((cl) => `${cl.rows.length}× (${cl.label})`)
        .join(', ')}.`,
      clusters,
      emptyRows,
    };
  }
  return { level: null, reason: '', clusters, emptyRows };
}
