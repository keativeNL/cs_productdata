import { COL, VARIANT_FIELDS } from '../columns';
import type { AnalyzeContext } from '../analyze/detectors';
import { splitAttributes } from '../analyze/groupModels';
import { type Item, analyzeNames, countBy, effectiveGroupBy, hasWhitespaceIssue, isEmptyVariant, overrule, val } from '../analyze/items';
import { detectSharedModel } from '../analyze/sharedModel';
import { lookupAttribute } from './attributeMap';
import type { Analysis } from '../types';

export interface RecheckGroup {
  model: string;
  count: number;
  issues: string[];
}
export interface RecheckResult {
  groups: RecheckGroup[];
  removed: number;
  /** Fouten die niet via PIM-data op te lossen zijn. */
  external: string[];
  ok: boolean;
}

/**
 * Draai de conflictchecks opnieuw op de gecorrigeerde data van één Model
 * (en de nieuwe Models die daaruit ontstaan).
 */
export function recheck(ctx: AnalyzeContext, analysis: Analysis, corrected: Map<number, string[]>): RecheckResult {
  const c = ctx.src;
  const items: Item[] = analysis.match.rows.map((i) => ({ index: i, values: corrected.get(i) ?? c.rows[i] }));
  const byModel = countBy(
    items.filter((it) => val(c, it, COL.model).trim() !== ''),
    (it) => val(c, it, COL.model),
  );
  const removed = items.length - [...byModel.values()].reduce((s, a) => s + a.length, 0);
  // Een key die alleen door witruimte faalde, is opgelost zodra de getrimde (werkende) key overblijft.
  const errorKeys = new Set(
    (analysis.entry.cause.attributes?.errors ?? [])
      .map((e) => e.key ?? '')
      .filter((k) => k.trim() && !(k !== k.trim() && ctx.working.counts.has(k.trim())))
      .map((k) => k.trim()),
  );
  const groups: RecheckGroup[] = [];
  for (const [model, its] of byModel) {
    const issues: string[] = [];
    if (model !== analysis.match.model && ctx.idx.byModel.has(model))
      issues.push(`Model "${model}" bestaat al in de bron (${ctx.idx.byModel.get(model)!.length} andere items); kies een unieke waarde`);
    const shared = detectSharedModel(c, its);
    if (shared.level) issues.push(`Gedeeld Model (${shared.level})`);
    const nonEmpty = its.filter((it) => !isEmptyVariant(c, it));
    if (new Set(its.map((it) => effectiveGroupBy(c, it))).size > 1) {
      issues.push(
        nonEmpty.length < its.length ? 'Group_by-conflict (items zonder variantvelden in het Model)' : 'Group_by-conflict',
      );
    }
    const names = analyzeNames(c, its);
    if (names.conflict) issues.push(`Naamconflict (${names.names.length} verschillende namen)`);
    else if (new Set(its.map((it) => overrule(c, it))).size > 1) issues.push('Overrule-conflict');
    const keys = new Set(its.flatMap((it) => splitAttributes(val(c, it, COL.attributen))));
    for (const k of keys) {
      if (errorKeys.has(k)) issues.push(`Attribuut "${k}" is nog steeds aanwezig`);
      else if (ctx.attributeMap[k]) {
        const look = lookupAttribute(k, ctx.attributeMap, ctx.working);
        issues.push(`Attribuut "${k}" staat in de mapping als fout (${look.reden})`);
      }
    }
    if (its.some((it) => VARIANT_FIELDS.some((h) => hasWhitespaceIssue(val(c, it, h))))) issues.push('Witruimte of regeleinden in veldwaarden');
    groups.push({ model, count: its.length, issues });
  }
  const external: string[] = [];
  for (const f of analysis.findings) {
    if (f.ernst === 'info') continue;
    if (f.type === 'D6') external.push(`Product niet gevonden: actie bij ${f.actieBij}`);
    if (f.type === 'D7-active') external.push('Geen item Active = Ja: actie bij Integratie');
    if (f.type === 'D7-leadingZero') external.push('Voorloopnul verdwenen: actie bij Integratie');
    if (f.type === 'D5' && f.actieBij !== 'PIM-data') external.push(`${f.titel}: actie bij ${f.actieBij}`);
  }
  return { groups, removed, external, ok: groups.every((g) => g.issues.length === 0) };
}
