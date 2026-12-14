import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSourceCsv } from '../parse/sourceCsv';
import { parseErrorLog } from '../parse/errorLog';
import { analyzeAll, buildContext } from '../analyze/detectors';
import { DEFAULT_ATTRIBUTE_MAP } from '../fix/attributeMap';

export const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

export function loadAll() {
  const src = parseSourceCsv(fixture('CS_Varianten-2025-06-10.csv'), 'CS_Varianten-2025-06-10.csv');
  const log = parseErrorLog(fixture('errorlog.txt'));
  const ctx = buildContext(src, log.entries, DEFAULT_ATTRIBUTE_MAP);
  const analyses = analyzeAll(ctx, log.entries);
  const byVariant = (v: string) => {
    const a = analyses.find((x) => x.entry.variant === v);
    if (!a) throw new Error(`Geen analyse voor ${v}`);
    return a;
  };
  return { src, log, ctx, analyses, byVariant };
}
