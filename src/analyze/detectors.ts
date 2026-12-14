import { COL, VARIANT_FIELDS } from '../columns';
import { lookupAttribute } from '../fix/attributeMap';
import type {
  ActieBij,
  Analysis,
  AttributeMap,
  ErrorKind,
  Finding,
  LogEntry,
  MissingProduct,
  SourceData,
} from '../types';
import { type SourceIndex, type WorkingKeys, buildIndex, matchModel, workingKeys } from './groupModels';
import {
  type Item,
  analyzeNames,
  countBy,
  effectiveGroupBy,
  hasWhitespaceIssue,
  idNumber,
  isEmptyVariant,
  overrule,
  sortedGroups,
  tval,
  val,
} from './items';
import { detectSharedModel } from './sharedModel';

export interface AnalyzeContext {
  src: SourceData;
  idx: SourceIndex;
  working: WorkingKeys;
  attributeMap: AttributeMap;
}

export function buildContext(src: SourceData, entries: LogEntry[], attributeMap: AttributeMap): AnalyzeContext {
  const idx = buildIndex(src);
  const errorModels = new Set<string>();
  for (const e of entries) {
    const m = matchModel(e.variant, idx);
    if (m.model) errorModels.add(m.model);
  }
  return { src, idx, working: workingKeys(src, idx, errorModels), attributeMap };
}

export const itemsOf = (src: SourceData, rows: number[]): Item[] => rows.map((index) => ({ index, values: src.rows[index] }));

const fmtDist = (groups: [string, Item[]][], empty = '(leeg)') =>
  groups.map(([k, a]) => `${a.length}× ${k === '' ? empty : k}`).join(', ');

const ACTIE_ORDER: ActieBij[] = ['PIM-data', 'Integratie', 'Cloudsuite', 'Productfeed', 'Controleren'];

export function analyzeEntry(ctx: AnalyzeContext, entry: LogEntry): Analysis {
  const { src } = ctx;
  const c = src;
  const match = matchModel(entry.variant, ctx.idx);
  const items = itemsOf(src, match.rows);
  const ids = (list: Item[]) => list.map((it) => tval(c, it, COL.id));
  const allIds = ids(items);
  const findings: Finding[] = [];
  const cause = entry.cause;
  const errorKinds: ErrorKind[] = [];
  if (cause.groupBy) errorKinds.push('Group_by');
  if (cause.name) errorKinds.push('Naam');
  if (cause.overrule) errorKinds.push('Overrule');
  if (cause.attributes?.errors.length) errorKinds.push('Attribuut');
  if (cause.products?.errors.length) errorKinds.push('Producten');
  if (Object.keys(cause.unknown).length || cause.jsonError) errorKinds.push('Onbekend');

  // --- Koppeling ---
  if (match.kind === 'none') {
    findings.push({
      type: 'noMatch',
      ernst: 'fout',
      titel: 'Model niet in export',
      uitleg: `Er is geen rij met Model = "${entry.variant}" in de PIM-export gevonden (ook niet zonder voorloopnullen of hoofdletterongevoelig). Is de export ouder dan de log?`,
      actieBij: 'Controleren',
      itemIds: [],
    });
  } else if (match.kind === 'leadingZero') {
    findings.push({
      type: 'D7-leadingZero',
      ernst: 'fout',
      titel: 'Voorloopnul verdwenen',
      uitleg: `De log noemt "${entry.variant}", in PIM staat "${match.model}". De integratie behandelt het Model als getal en verliest de voorloopnul. Integratiefout: Model moet als tekst worden doorgegeven.`,
      actieBij: 'Integratie',
      itemIds: allIds,
    });
  } else if (match.kind === 'caseInsensitive') {
    findings.push({
      type: 'caseMatch',
      ernst: 'waarschuwing',
      titel: 'Alleen hoofdletterongevoelig gekoppeld',
      uitleg: `De log noemt "${entry.variant}", in PIM staat "${match.model}". In Cloudsuite zijn dit verschillende keys; de koppeling is alleen ter info.`,
      actieBij: 'Controleren',
      itemIds: allIds,
    });
  }

  // --- D1 gedeeld Model (altijd eerst) ---
  const shared = detectSharedModel(c, items);
  if (shared.level) {
    findings.push({
      type: 'D1',
      ernst: 'fout',
      titel: shared.level === 'zeker' ? 'Gedeeld Model (zeker)' : 'Gedeeld Model (waarschijnlijk)',
      uitleg: `Model "${match.model}" wordt door meerdere producten gebruikt. ${shared.reason} De integratie bundelt alle rijen met dezelfde Model-waarde tot één variant; daardoor botsen Group by, naam en attributen. Geef elk product een eigen Model-waarde.`,
      actieBij: 'PIM-data',
      itemIds: allIds,
      data: { level: shared.level },
    });
  }

  // --- D2 Group_by ---
  if (cause.groupBy && items.length) {
    const dist = sortedGroups(countBy(items, (it) => tval(c, it, COL.groupBy)));
    const empty = items.filter((it) => isEmptyVariant(c, it));
    const nonEmpty = items.filter((it) => !isEmptyVariant(c, it));
    const subs: string[] = [];
    if (shared.level) subs.push('a) gedeeld Model, zie D1');
    if (empty.length && nonEmpty.length)
      subs.push(
        `b) ${empty.length} item(s) zonder variantvelden (Active, Attributen en Group by leeg); die horen waarschijnlijk geen variant te zijn`,
      );
    const effNonEmpty = new Set(nonEmpty.map((it) => effectiveGroupBy(c, it)));
    if (!shared.level && effNonEmpty.size > 1) subs.push('c) inconsistente invoer van Group by binnen het Model');
    findings.push({
      type: 'D2',
      ernst: 'fout',
      titel: 'Group_by-conflict',
      uitleg: `Cloudsuite kreeg een lijst (${cause.groupBy.values.join(', ') || '?'}) in plaats van één waarde. Verdeling in PIM: ${fmtDist(dist)}. Een lege Group by lijkt als group_by_attributes te worden meegestuurd. ${subs.length ? 'Oorzaak: ' + subs.join('; ') + '.' : 'Oorzaak niet te verklaren met deze export.'}`,
      actieBij: subs.length ? 'PIM-data' : 'Controleren',
      itemIds: allIds,
      data: { distribution: dist.map(([k, a]) => [k, a.length]), emptyIds: ids(empty) },
    });
  }

  // --- D3 Naam ---
  const names = analyzeNames(c, items);
  const nameFinding = !!cause.name && items.length > 0;
  if (nameFinding) {
    const distTxt = names.names.map(([n, a]) => `${a.length}× "${n}"`).join(', ');
    if (names.conflict) {
      findings.push({
        type: 'D3',
        ernst: 'fout',
        titel: names.onlyCaseOrSpace ? 'Naamconflict (alleen hoofdletters/spaties)' : 'Naamconflict',
        uitleg: `De effectieve variantnaam (Naam, of het Model als Naam leeg is) verschilt binnen het Model: ${distTxt}. ${
          names.onlyCaseOrSpace ? 'De namen verschillen alleen in hoofdletters of spaties. ' : ''
        }De integratie stuurt dan geen geldige string. Geef alle items dezelfde naam.`,
        actieBij: 'PIM-data',
        itemIds: allIds,
      });
    } else {
      findings.push({
        type: 'D3',
        ernst: 'waarschuwing',
        titel: 'Naamfout niet verklaarbaar',
        uitleg: `Cloudsuite meldt een ongeldige naam, maar alle items hebben dezelfde effectieve naam (${distTxt}). Niet te verklaren met deze export.`,
        actieBij: 'Controleren',
        itemIds: allIds,
      });
    }
  }

  // --- D4 Overrule ---
  if (cause.overrule && items.length) {
    const dist = sortedGroups(countBy(items, (it) => (overrule(c, it) ? 'TRUE' : 'FALSE')));
    if (nameFinding && names.conflict) {
      findings.push({
        type: 'D4',
        ernst: 'info',
        titel: 'Overrule-conflict volgt uit naamconflict',
        uitleg: `overrule_product_name hangt af van de naam; los het naamconflict op. Berekende verdeling: ${fmtDist(dist)}.`,
        actieBij: 'PIM-data',
        itemIds: allIds,
      });
    } else {
      const noName = items.filter((it) => !tval(c, it, COL.naam));
      findings.push({
        type: 'D4',
        ernst: dist.length > 1 ? 'fout' : 'waarschuwing',
        titel: 'Overrule-conflict',
        uitleg:
          dist.length > 1
            ? `overrule_product_name is TRUE bij group_by_variant met naam, anders FALSE. Binnen het Model is dat gemengd: ${fmtDist(dist)}. ${noName.length} van de ${items.length} items heeft geen naam. Vul op alle items dezelfde naam.`
            : `Cloudsuite meldt een ongeldige overrule, maar de berekende waarde is overal ${dist[0]?.[0]}. Niet te verklaren met deze export.`,
        actieBij: dist.length > 1 ? 'PIM-data' : 'Controleren',
        itemIds: dist.length > 1 ? ids(noName) : allIds,
      });
    }
  }

  // --- D5 Attribuut niet gevonden ---
  if (cause.attributes?.errors.length) {
    const keys = [...new Set(cause.attributes.errors.map((e) => e.key ?? e.message))];
    for (const key of keys) {
      const look = lookupAttribute(key, ctx.attributeMap, ctx.working);
      const withKey = items.filter((it) =>
        val(c, it, COL.attributen)
          .split(';')
          .some((k) => k.trim() === key.trim()),
      );
      findings.push({
        type: 'D5',
        ernst: 'fout',
        titel: `Attribuut niet gevonden: ${key}`,
        uitleg: `Cloudsuite kent de attribute-key "${key}" niet. ${look.reden}.${
          look.fix ? ` Voorstel: vervangen door "${look.fix}"${look.bron === 'suggestie' ? ' (suggestie, controleren)' : ''}.` : ''
        } ${withKey.length} item(s) gebruiken deze key.`,
        actieBij: look.actieBij,
        itemIds: ids(withKey),
        data: { key, lookup: look },
      });
    }
  }

  // --- D6 Product niet gevonden ---
  const missing: MissingProduct[] = [];
  if (cause.products?.errors.length) {
    const modelIds = new Set(allIds);
    for (const e of cause.products.errors) {
      const key = (e.key ?? e.message).trim();
      const r = ctx.idx.byId.get(key);
      const mp: MissingProduct = { key, position: e.position, inSource: r !== undefined, inModel: modelIds.has(key), status: '' };
      if (r !== undefined) {
        const it: Item = { index: r, values: src.rows[r] };
        mp.geblokkeerd = tval(c, it, COL.geblokkeerd);
        mp.inactief = tval(c, it, COL.inactief);
        mp.active = tval(c, it, COL.active);
        mp.model = val(c, it, COL.model);
        const flags = [
          mp.geblokkeerd.toUpperCase() === 'TRUE' && 'geblokkeerd',
          mp.inactief.toUpperCase() === 'TRUE' && 'inactief',
          mp.active !== 'Ja' && `Active = ${mp.active || 'leeg'}`,
        ].filter(Boolean);
        mp.status = flags.length ? `Niet actief (${flags.join(', ')})` : 'Actief in PIM';
      } else {
        mp.status = 'Niet in de export';
      }
      missing.push(mp);
    }
    const positions = cause.products.positions;
    const missingKeys = new Set(missing.map((m) => m.key));
    const found = items.filter((it) => !missingKeys.has(tval(c, it, COL.id)));
    const allMissing = missing.length >= positions && positions > 0;
    const notActive = missing.filter((m) => m.inSource && m.status.startsWith('Niet actief'));
    const notInSource = missing.filter((m) => !m.inSource);
    const foundMax = Math.max(-Infinity, ...found.map((it) => idNumber(tval(c, it, COL.id)) ?? -Infinity));
    const allNewer =
      found.length > 0 && missing.every((m) => (idNumber(m.key) ?? -Infinity) > foundMax) && Number.isFinite(foundMax);
    const reasons: string[] = [];
    let actie: ActieBij = 'Controleren';
    if (allMissing) {
      reasons.push(
        `Geen enkel item van dit Model bestaat in Cloudsuite (${missing.length} van ${positions}). Waarschijnlijk gaat dit assortiment niet naar Cloudsuite${
          allIds.some((id) => id.startsWith('custom-item-')) ? ' (klantspecifieke custom-items)' : ''
        }.`,
      );
      actie = 'Productfeed';
    }
    if (notActive.length) {
      reasons.push(
        `${notActive.length} ontbrekend(e) item(s) zijn geblokkeerd, inactief of niet Active = Ja; de integratie hoort die niet mee te sturen.`,
      );
      if (!allMissing && notActive.length === missing.length) actie = 'Integratie';
    }
    if (allNewer && !allMissing) {
      reasons.push('Alle ontbrekende items hebben een hoger ID-nummer dan de gevonden items: nieuwe items, nog niet aangemaakt via de productfeed.');
      if (actie === 'Controleren') actie = 'Productfeed';
    }
    if (notInSource.length) reasons.push(`${notInSource.length} key(s) staan niet in de export: is de export ouder dan de log?`);
    if (positions !== items.length && items.length)
      reasons.push(`Er zijn ${positions} producten meegestuurd; in de export heeft het Model ${items.length} items.`);
    findings.push({
      type: 'D6',
      ernst: 'fout',
      titel: `Product niet gevonden (${missing.length} van ${positions})`,
      uitleg: `Cloudsuite kent ${missing.length} meegestuurde productkey(s) niet. ${reasons.join(' ')} Geen PIM-correctie; download de lijst met te controleren productkeys.`,
      actieBij: actie,
      itemIds: missing.map((m) => m.key),
    });
  }

  // --- Onbekende velden ---
  if (cause.jsonError || Object.keys(cause.unknown).length) {
    findings.push({
      type: 'unknown',
      ernst: 'waarschuwing',
      titel: 'Onbekende fout',
      uitleg: cause.jsonError
        ? `${cause.jsonError}. Ruwe oorzaak: ${entry.causeRaw}`
        : `Onbekende velden in de foutmelding: ${JSON.stringify(cause.unknown)}`,
      actieBij: 'Controleren',
      itemIds: allIds,
    });
  }

  // --- D7 Overige signalen ---
  if (items.length && !items.some((it) => tval(c, it, COL.active) === 'Ja')) {
    findings.push({
      type: 'D7-active',
      ernst: 'waarschuwing',
      titel: 'Geen item Active = Ja',
      uitleg: `Geen enkel item heeft Cloudsuite Variant Active = Ja (${fmtDist(
        sortedGroups(countBy(items, (it) => tval(c, it, COL.active))),
      )}), maar de variant werd toch verstuurd. De integratie hoort deze variant niet te versturen.`,
      actieBij: 'Integratie',
      itemIds: allIds,
    });
  }
  const model = match.model ?? entry.variant;
  if (/[|\u0080-￿]/.test(model) || model !== model.trim()) {
    const chars = [...new Set([...model].filter((ch) => ch === '|' || ch.charCodeAt(0) > 0x7f))];
    findings.push({
      type: 'D7-specialChars',
      ernst: 'waarschuwing',
      titel: 'Speciale tekens in Model',
      uitleg: `De Model-waarde "${model}" bevat ${[
        chars.length ? `speciale tekens (${chars.join(' ')})` : '',
        model !== model.trim() ? 'spaties aan begin of eind' : '',
      ]
        .filter(Boolean)
        .join(' en ')}. De Model-waarde komt als key in de URL terecht.${entry.encodingFixed ? ' De log bevatte verminkte tekens; de encoding is hersteld.' : ''}`,
      actieBij: 'Controleren',
      itemIds: allIds,
    });
  }
  const wsCols = new Map<string, string[]>();
  for (const it of items) {
    for (const h of [COL.model, ...VARIANT_FIELDS]) {
      if (hasWhitespaceIssue(val(c, it, h))) {
        const a = wsCols.get(h) ?? [];
        a.push(tval(c, it, COL.id));
        wsCols.set(h, a);
      }
    }
  }
  if (wsCols.size) {
    findings.push({
      type: 'D7-whitespace',
      ernst: 'waarschuwing',
      titel: 'Witruimte of regeleinden in veldwaarden',
      uitleg: `Datafout: ${[...wsCols].map(([h, a]) => `${h} (${a.length} item(s))`).join(', ')} bevat spaties aan begin/eind of regeleinden, bijv. "${JSON.stringify(
        val(c, items.find((it) => hasWhitespaceIssue(val(c, it, [...wsCols.keys()][0])))!, [...wsCols.keys()][0]),
      ).slice(1, -1)}".`,
      actieBij: 'PIM-data',
      itemIds: [...new Set([...wsCols.values()].flat())],
      data: { columns: [...wsCols.keys()] },
    });
  }

  const actieBij = [...new Set(findings.filter((f) => f.ernst !== 'info').map((f) => f.actieBij))].sort(
    (a, b) => ACTIE_ORDER.indexOf(a) - ACTIE_ORDER.indexOf(b),
  );
  return {
    key: match.model ?? `log:${entry.variant}`,
    entry,
    match,
    findings,
    errorKinds,
    actieBij,
    shared,
    missing,
  };
}

export function analyzeAll(ctx: AnalyzeContext, entries: LogEntry[]): Analysis[] {
  const seen = new Map<string, number>();
  return entries.map((e) => {
    const a = analyzeEntry(ctx, e);
    const n = seen.get(a.key) ?? 0;
    seen.set(a.key, n + 1);
    if (n > 0) a.key = `${a.key}#${e.line}`;
    return a;
  });
}
