import { COL, VARIANT_FIELDS } from '../columns';
import type { AnalyzeContext } from '../analyze/detectors';
import { splitAttributes } from '../analyze/groupModels';
import {
  type Item,
  analyzeNames,
  attributeSet,
  countBy,
  effectiveGroupBy,
  hasWhitespaceIssue,
  isEmptyVariant,
  overrule,
  sortedGroups,
  tval,
  val,
} from '../analyze/items';
import { detectSharedModel } from '../analyze/sharedModel';
import { lookupAttribute } from './attributeMap';
import type { Analysis } from '../types';

export interface Change {
  rowIndex: number;
  id: string;
  kolom: string;
  oud: string;
  nieuw: string;
}

export type DecisionStatus = 'voorgesteld' | 'geaccepteerd' | 'afgewezen';
export interface Decision {
  status: DecisionStatus;
  /** Door de gebruiker aangepaste waarde (alleen bij `editable` voorstellen). */
  param?: string;
}
export type Decisions = Record<string, Decision>;

export type RuleType = 'D1' | 'D2b' | 'D2c' | 'D3' | 'D4' | 'D5' | 'D7-trim';

export interface Proposal {
  /** Stabiel binnen het Model; sleutel voor beslissingen. */
  key: string;
  rule: RuleType;
  kolom: string;
  titel: string;
  reden: string;
  editable: boolean;
  defaultParam: string;
  param: string;
  status: DecisionStatus;
  changes: Change[];
  warning?: string;
}

export interface FixOptions {
  /** D2b: (1) Model leegmaken of (2) variantvelden overnemen van de meerderheid. */
  d2bMode: 'leeg' | 'overnemen';
}
export const DEFAULT_FIX_OPTIONS: FixOptions = { d2bMode: 'leeg' };

/** Copy-on-write weergave van de bronrijen van één Model. */
class Overlay {
  private rows = new Map<number, string[]>();
  constructor(private ctx: AnalyzeContext) {}
  item(i: number): Item {
    return { index: i, values: this.rows.get(i) ?? this.ctx.src.rows[i] };
  }
  set(i: number, header: string, value: string) {
    const col = this.ctx.src.colIndex[header];
    if (col === undefined) return;
    let r = this.rows.get(i);
    if (!r) {
      r = [...this.ctx.src.rows[i]];
      this.rows.set(i, r);
    }
    r[col] = value;
  }
  apply(changes: Change[]) {
    for (const ch of changes) this.set(ch.rowIndex, ch.kolom, ch.nieuw);
  }
  corrected(): Map<number, string[]> {
    return this.rows;
  }
}

export const trimAttributes = (v: string) => splitAttributes(v).join(';');
const trimValue = (h: string, v: string) => (h === COL.attributen ? trimAttributes(v) : v.trim());

/** Gemeenschappelijk woordprefix (minimaal 2 woorden), anders undefined. */
export function commonWordPrefix(names: string[]): string | undefined {
  if (names.length < 2) return undefined;
  const split = names.map((n) => n.trim().split(/\s+/));
  const out: string[] = [];
  for (let i = 0; i < split[0].length; i++) {
    const w = split[0][i];
    if (split.every((s) => s[i] === w)) out.push(w);
    else break;
  }
  if (out.length < 2) return undefined;
  if (split.every((s) => s.length === out.length)) return undefined; // alles gelijk: geen prefix nodig
  return out.join(' ');
}

/** Uniek maken t.o.v. bestaande Model-waarden in de bron en reeds gekozen nieuwe waarden. */
function uniqueModel(base: string, ctx: AnalyzeContext, taken: Set<string>): string {
  let v = base;
  let n = 2;
  while (ctx.idx.byModel.has(v) || taken.has(v)) v = `${base} ${n++}`;
  taken.add(v);
  return v;
}

export function buildProposals(
  ctx: AnalyzeContext,
  analysis: Analysis,
  decisions: Decisions = {},
  options: FixOptions = DEFAULT_FIX_OPTIONS,
): Proposal[] {
  const model = analysis.match.model;
  if (!model || !analysis.match.rows.length) return [];
  const c = ctx.src;
  const ov = new Overlay(ctx);
  const rowIdx = analysis.match.rows;
  const items = () => rowIdx.map((i) => ov.item(i));
  const id = (it: Item) => tval(c, it, COL.id);
  const proposals: Proposal[] = [];

  const add = (
    p: Omit<Proposal, 'status' | 'param' | 'changes'>,
    build: (param: string) => Change[],
  ): Proposal | undefined => {
    const d = decisions[p.key];
    const param = p.editable && d?.param !== undefined ? d.param : p.defaultParam;
    const changes = build(param).filter((ch) => ch.oud !== ch.nieuw);
    if (!changes.length) return undefined;
    const prop: Proposal = { ...p, param, status: d?.status ?? 'voorgesteld', changes };
    proposals.push(prop);
    if (prop.status !== 'afgewezen') ov.apply(changes);
    return prop;
  };
  const change = (it: Item, kolom: string, nieuw: string): Change => ({
    rowIndex: it.index,
    id: id(it),
    kolom,
    oud: val(c, it, kolom),
    nieuw,
  });

  // 1. Witruimte en regeleinden trimmen (D7 / D5).
  for (const h of VARIANT_FIELDS) {
    if (!(h in c.colIndex)) continue;
    const affected = items().filter((it) => hasWhitespaceIssue(val(c, it, h)));
    if (!affected.length) continue;
    add(
      {
        key: `trim|${h}`,
        rule: 'D7-trim',
        kolom: h,
        titel: `Witruimte/regeleinden verwijderen uit ${h}`,
        reden: 'Witruimte of regeleinde in veldwaarde',
        editable: false,
        defaultParam: '',
      },
      () => affected.map((it) => change(it, h, trimValue(h, val(c, it, h)))),
    );
  }

  // 2. D5 attribuut-keys vervangen volgens mapping of suggestie.
  const attrErrors = analysis.entry.cause.attributes?.errors ?? [];
  for (const key of [...new Set(attrErrors.map((e) => e.key).filter((k): k is string => !!k))]) {
    const look = lookupAttribute(key, ctx.attributeMap, ctx.working);
    if (!look.fix) continue;
    add(
      {
        key: `attr|${key}`,
        rule: 'D5',
        kolom: COL.attributen,
        titel: `Attribuut "${key.trim()}" vervangen`,
        reden: `${look.reden}${look.bron === 'suggestie' ? ' (suggestie)' : ''}`,
        editable: true,
        defaultParam: look.fix,
      },
      (param) =>
        items()
          .filter((it) => splitAttributes(val(c, it, COL.attributen)).includes(key.trim()))
          .map((it) => {
            const keys = splitAttributes(val(c, it, COL.attributen)).map((k) => (k === key.trim() ? param.trim() : k));
            return change(it, COL.attributen, [...new Set(keys.filter(Boolean))].join(';'));
          }),
    );
  }

  // 3. D1 gedeeld Model: elk cluster behalve het eerste/grootste krijgt een nieuwe Model-waarde.
  const groups: { key: string; rows: number[] }[] = [];
  const taken = new Set<string>();
  const shared = detectSharedModel(c, items());
  if (shared.level) {
    const splitClusters = shared.level === 'zeker' ? shared.clusters.slice(1) : shared.clusters.slice(1).filter((cl) => cl.rows.length >= 2);
    const { klant, erp } = c.extraCols;
    for (const cl of splitClusters) {
      const first = ov.item(cl.rows[0]);
      const base =
        klant && erp && tval(c, first, klant) && tval(c, first, erp)
          ? `${tval(c, first, klant)}_${tval(c, first, erp)}`
          : `${model.trim()} (${cl.label})`;
      const defaultParam = uniqueModel(base, ctx, taken);
      const p = add(
        {
          key: `split|${cl.label}`,
          rule: 'D1',
          kolom: COL.model,
          titel: `${cl.rows.length} item(s) (${cl.label}) krijgen een eigen Model`,
          reden: `Gedeeld Model (${shared.level}): ander product`,
          editable: true,
          defaultParam,
        },
        (param) => cl.rows.map((r) => change(ov.item(r), COL.model, param)),
      );
      if (p) {
        if (p.param !== p.defaultParam && ctx.idx.byModel.has(p.param))
          p.warning = `Model "${p.param}" bestaat al in de bron; kies een andere waarde.`;
        if (p.status !== 'afgewezen') groups.push({ key: cl.label, rows: cl.rows });
      }
    }
  }
  const moved = new Set(groups.flatMap((g) => g.rows));
  groups.unshift({ key: 'orig', rows: rowIdx.filter((r) => !moved.has(r)) });

  // 4. D2b: items zonder variantvelden in een Model met Group_by-conflict.
  {
    const g = groups[0];
    const its = g.rows.map((r) => ov.item(r));
    const empty = its.filter((it) => isEmptyVariant(c, it));
    const nonEmpty = its.filter((it) => !isEmptyVariant(c, it));
    const conflict = new Set(its.map((it) => effectiveGroupBy(c, it))).size > 1;
    if (empty.length && nonEmpty.length && conflict) {
      if (options.d2bMode === 'leeg') {
        const p = add(
          {
            key: 'd2b',
            rule: 'D2b',
            kolom: COL.model,
            titel: `Model leegmaken voor ${empty.length} item(s) zonder variantvelden`,
            reden: 'Item zonder variantvelden hoort geen variant te zijn',
            editable: false,
            defaultParam: '',
          },
          () => empty.map((it) => change(it, COL.model, '')),
        );
        if (p && p.status !== 'afgewezen') {
          const cleared = new Set(empty.map((it) => it.index));
          g.rows = g.rows.filter((r) => !cleared.has(r));
        }
      } else {
        const majority = sortedGroups(countBy(nonEmpty, (it) => `${tval(c, it, COL.groupBy)}\u0000${attributeSet(c, it)}`))[0][1][0];
        add(
          {
            key: 'd2b',
            rule: 'D2b',
            kolom: 'Variantvelden',
            titel: `Variantvelden overnemen van de meerderheid voor ${empty.length} item(s)`,
            reden: `Variantvelden overgenomen van ${id(majority)}`,
            editable: false,
            defaultParam: '',
          },
          () =>
            empty.flatMap((it) =>
              VARIANT_FIELDS.filter((h) => h in c.colIndex).map((h) => change(it, h, val(c, majority, h))),
            ),
        );
      }
    }
  }

  // 5. Per (resulterend) Model: Group by gelijktrekken (D2c), naam (D3) en overrule (D4).
  for (const g of groups) {
    const its = () => g.rows.map((r) => ov.item(r));
    const label = g.key === 'orig' ? '' : ` (${g.key})`;
    const nonEmpty = its().filter((it) => !isEmptyVariant(c, it));
    const gbDist = sortedGroups(countBy(nonEmpty, (it) => effectiveGroupBy(c, it)));
    if (gbDist.length > 1) {
      const target =
        sortedGroups(countBy(nonEmpty.filter((it) => tval(c, it, COL.groupBy)), (it) => tval(c, it, COL.groupBy)))[0]?.[0] ??
        gbDist[0][0];
      add(
        {
          key: `gb|${g.key}`,
          rule: 'D2c',
          kolom: COL.groupBy,
          titel: `Group by gelijktrekken${label}`,
          reden: 'Inconsistente Group by binnen het Model; meest voorkomende waarde',
          editable: true,
          defaultParam: target,
        },
        (param) => its().map((it) => change(it, COL.groupBy, param)),
      );
    }

    const names = analyzeNames(c, its());
    if (names.conflict) {
      const filled = its()
        .map((it) => val(c, it, COL.naam))
        .filter((n) => n.trim());
      const distinct = [...new Set(filled.map((n) => n.trim()))];
      const target = commonWordPrefix(distinct) ?? names.names[0][0].trim();
      add(
        {
          key: `name|${g.key}`,
          rule: 'D3',
          kolom: COL.naam,
          titel: `Eén naam voor alle items${label}`,
          reden: names.onlyCaseOrSpace ? 'Naamconflict (alleen hoofdletters/spaties)' : 'Naamconflict binnen het Model',
          editable: true,
          defaultParam: target,
        },
        (param) => its().map((it) => change(it, COL.naam, param)),
      );
    } else {
      const ov2 = new Set(its().map((it) => overrule(c, it)));
      if (ov2.size > 1) {
        const filled = its().filter((it) => tval(c, it, COL.naam));
        const target = sortedGroups(countBy(filled, (it) => val(c, it, COL.naam)))[0]?.[0]?.trim() ?? '';
        add(
          {
            key: `name|${g.key}`,
            rule: 'D4',
            kolom: COL.naam,
            titel: `Naam invullen op items zonder naam${label}`,
            reden: 'Overrule-conflict: een deel van de items heeft geen naam',
            editable: true,
            defaultParam: target,
          },
          (param) => its().filter((it) => !tval(c, it, COL.naam)).map((it) => change(it, COL.naam, param)),
        );
      }
    }
  }

  return proposals;
}

/** Pas alleen de geaccepteerde voorstellen toe. Geeft gecorrigeerde rijen per bronrij-index. */
export function applyAccepted(ctx: AnalyzeContext, proposals: Proposal[]): Map<number, string[]> {
  const ov = new Overlay(ctx);
  for (const p of proposals) if (p.status === 'geaccepteerd') ov.apply(p.changes);
  return ov.corrected();
}

export const acceptedChanges = (proposals: Proposal[]) =>
  proposals.filter((p) => p.status === 'geaccepteerd').flatMap((p) => p.changes.map((ch) => ({ ...ch, reden: p.reden, rule: p.rule })));
