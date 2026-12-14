import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSourceCsv } from '../parse/sourceCsv';
import { buildContext, analyzeAll } from '../analyze/detectors';
import { parseErrorLog } from '../parse/errorLog';
import { DEFAULT_ATTRIBUTE_MAP } from '../fix/attributeMap';
import { fixture } from './helpers';

function synthetic(n: number): string {
  const lines = ['"<ID>";"Geblokkeerd";"Inactief";"Model";"Cloudsuite Variant Active";"Cloudsuite Variant Attributen";"Cloudsuite Variant Filters";"Cloudsuite Variant Group by";"Cloudsuite Variant Naam";"Cloudsuite Variant Unique Search";"Huidige Artikelprijs Verkoop"'];
  for (let i = 0; i < n; i++) {
    const m = i % 3 === 0 ? '' : `Model ${Math.floor(i / 4)}`;
    lines.push(`"item-${1000000 + i}";"FALSE";"FALSE";"${m}";"Ja";"att_cdstandeenhd;ETIM_EF000007";"Nee";"group_by_variant";"Naam ${Math.floor(i / 4)}";"Nee";"34.22000 €"`);
  }
  return lines.join('\r\n');
}

describe('performance', () => {
  it('parset en analyseert 150.800 rijen binnen enkele seconden', () => {
    const text = synthetic(150_800);
    const t0 = performance.now();
    const src = parseSourceCsv(text);
    const log = parseErrorLog(fixture('errorlog.txt'));
    const ctx = buildContext(src, log.entries, DEFAULT_ATTRIBUTE_MAP);
    analyzeAll(ctx, log.entries);
    const ms = performance.now() - t0;
    expect(src.rows).toHaveLength(150_800);
    expect(ms).toBeLessThan(5000);
  });

  // Draai met: VF_REAL_CSV=/pad/naar/CS_Varianten-....csv npm test
  it.runIf(!!process.env.VF_REAL_CSV)('parset de echte export', () => {
    const t0 = performance.now();
    const src = parseSourceCsv(readFileSync(process.env.VF_REAL_CSV!, 'utf8'));
    expect(src.rows.length).toBeGreaterThan(100_000);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
