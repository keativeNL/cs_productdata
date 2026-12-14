import type { AnalyzeContext } from '../analyze/detectors';
import { type ExportChange } from '../fix/buildExport';
import { type Decisions, type FixOptions, type Proposal, acceptedChanges, applyAccepted } from '../fix/rules';
import type { Analysis } from '../types';

export interface ModelState {
  decisions: Decisions;
  exported?: boolean;
  /** Handmatig gemarkeerd als aangepast in de PIM (ISO-datum/tijd). */
  pimAangepast?: string;
  d2bMode?: FixOptions['d2bMode'];
  /** Laatste verzending per variant-key naar Cloudsuite (alleen status, geen productdata). */
  cloudsuite?: Record<string, SentRecord>;
}

export interface SentRecord {
  env: 'test' | 'productie';
  at: string;
  status: number;
  ok: boolean;
}
export type ModelStates = Record<string, ModelState>;

export type Status = 'open' | 'voorstel geaccepteerd' | 'geëxporteerd' | 'aangepast in PIM';
export const STATUSES: Status[] = ['open', 'voorstel geaccepteerd', 'geëxporteerd', 'aangepast in PIM'];

export function statusOf(ms: ModelState | undefined, proposals: Proposal[]): Status {
  if (ms?.pimAangepast) return 'aangepast in PIM';
  if (ms?.exported) return 'geëxporteerd';
  if (proposals.some((p) => p.status === 'geaccepteerd')) return 'voorstel geaccepteerd';
  return 'open';
}

export const foutmelding = (a: Analysis) => `${a.entry.variant}: ${a.errorKinds.join(', ')}`;

/** Gecorrigeerde rijen + wijzigingen voor een set analyses (per fout of bulk). */
export function collectExport(ctx: AnalyzeContext, items: { analysis: Analysis; proposals: Proposal[] }[]) {
  const rows: number[] = [];
  const seen = new Set<number>();
  const corrected = new Map<number, string[]>();
  const changes: ExportChange[] = [];
  for (const { analysis, proposals } of items) {
    for (const r of analysis.match.rows) {
      if (!seen.has(r)) {
        seen.add(r);
        rows.push(r);
      }
    }
    for (const [k, v] of applyAccepted(ctx, proposals)) corrected.set(k, v);
    changes.push(...acceptedChanges(proposals).map((c) => ({ ...c, foutmelding: foutmelding(analysis) })));
  }
  return { rows, corrected, changes };
}
