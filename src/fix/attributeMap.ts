import type { ActieBij, AttributeMap } from '../types';
import type { WorkingKeys } from '../analyze/groupModels';
import defaultMapJson from './attributeMap.json';

export const DEFAULT_ATTRIBUTE_MAP = defaultMapJson as AttributeMap;

export function levenshtein(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

export interface AttributeLookup {
  key: string;
  fix: string | null;
  reden: string;
  actieBij: ActieBij;
  bron: 'mapping' | 'suggestie' | 'geen';
  /** Komt de key zelf voor in Models zonder fout? */
  werkt: boolean;
}

/** Zoek een correctie voor een niet-gevonden attribuut-key: eerst de mapping, dan de meest gelijkende werkende key. */
export function lookupAttribute(key: string, map: AttributeMap, working: WorkingKeys): AttributeLookup {
  const trimmed = key.trim();
  const werkt = working.counts.has(trimmed);
  const m = map[trimmed] ?? map[key];
  if (m) {
    return {
      key,
      fix: m.fix,
      reden: m.reden,
      actieBij: m.actieBij ?? (m.fix ? 'PIM-data' : 'Cloudsuite'),
      bron: 'mapping',
      werkt,
    };
  }
  if (trimmed !== key && working.counts.has(trimmed)) {
    return { key, fix: trimmed, reden: 'Witruimte of regeleinde in de key', actieBij: 'PIM-data', bron: 'suggestie', werkt };
  }
  let best: { k: string; d: number; n: number } | undefined;
  const lower = trimmed.toLowerCase();
  for (const [k, n] of working.counts) {
    if (k === trimmed) continue;
    const d = k.toLowerCase() === lower ? 0.5 : levenshtein(trimmed, k, 2);
    if (d > 2) continue;
    if (!best || d < best.d || (d === best.d && n > best.n)) best = { k, d, n };
  }
  if (best) {
    return {
      key,
      fix: best.k,
      reden:
        best.d === 0.5
          ? `Verschil in hoofdletters; ${best.k} werkt in ${best.n} andere Model(s)`
          : `Lijkt op ${best.k} (werkt in ${best.n} andere Model(s)); controleer of dit de bedoelde key is`,
      actieBij: 'PIM-data',
      bron: 'suggestie',
      werkt,
    };
  }
  return {
    key,
    fix: null,
    reden: werkt
      ? 'De key komt voor in Models zonder fout; controleer of hij voor deze origin in Cloudsuite bestaat'
      : 'Onbekende key zonder mapping of gelijkende werkende key',
    actieBij: werkt ? 'Cloudsuite' : 'Controleren',
    bron: 'geen',
    werkt,
  };
}
