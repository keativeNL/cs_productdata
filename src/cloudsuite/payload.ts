import type { AnalyzeContext } from '../analyze/detectors';
import { splitAttributes } from '../analyze/groupModels';
import {
  type Item,
  countBy,
  effectiveGroupBy,
  effectiveName,
  overrule,
  sortedGroups,
  tval,
  val,
} from '../analyze/items';
import { COL, GROUP_BY_ATTRIBUTES, GROUP_BY_VARIANT } from '../columns';
import type { Analysis } from '../types';

/** Body voor PUT /api/origin/{origin}/productvariant/{key}/ (Cloudsuite Product Variant API). */
export interface VariantBody {
  key: string;
  name: string;
  active: boolean;
  filter?: boolean;
  overrule_product_name: boolean;
  group_by: typeof GROUP_BY_VARIANT | typeof GROUP_BY_ATTRIBUTES;
  products: string[];
  attributes: { key: string; sequence: number; unique_search: boolean }[];
  origin: string;
}

export interface ExcludedProduct {
  id: string;
  reden: string;
}

export interface VariantPayload {
  key: string;
  body: VariantBody;
  excluded: ExcludedProduct[];
  /** Waarschuwingen: versturen mag, maar controleer eerst. */
  warnings: string[];
  /** Blokkerende fouten: zo wordt de call zeker afgekeurd. */
  errors: string[];
}

export const DEFAULT_ORIGIN = 'wiltec';

const isTrue = (v: string) => v.trim().toUpperCase() === 'TRUE';
const isJa = (v: string) => v.trim().toLowerCase() === 'ja';

/** Meest voorkomende waarde; bij gelijkspel de eerste in bronvolgorde. */
function majority<T>(items: Item[], key: (it: Item) => T): { value: T; distinct: number } {
  const groups = sortedGroups(countBy(items, (it) => JSON.stringify(key(it))));
  return { value: JSON.parse(groups[0][0]) as T, distinct: groups.length };
}

/**
 * Bouwt per (gecorrigeerd) Model één API-body. Na een split (D1) kan één fout dus meerdere varianten opleveren.
 * Alleen producten die de integratie zou meesturen gaan mee: Active = Ja, niet geblokkeerd, niet inactief,
 * en niet volgens de foutlog onbekend in Cloudsuite.
 */
export function buildVariantPayloads(
  ctx: AnalyzeContext,
  analysis: Analysis,
  corrected: Map<number, string[]>,
  origin: string = DEFAULT_ORIGIN,
): VariantPayload[] {
  const c = ctx.src;
  const missingInCs = new Set(analysis.missing.map((m) => m.key.trim()));
  const items: Item[] = analysis.match.rows.map((i) => ({ index: i, values: corrected.get(i) ?? c.rows[i] }));
  const byModel = countBy(
    items.filter((it) => val(c, it, COL.model).trim() !== ''),
    (it) => val(c, it, COL.model).trim(),
  );

  const result: VariantPayload[] = [];
  for (const [model, its] of byModel) {
    const excluded: ExcludedProduct[] = [];
    const included: Item[] = [];
    const seen = new Set<string>();
    for (const it of its) {
      const id = tval(c, it, COL.id);
      const reden = !id
        ? 'geen <ID>'
        : seen.has(id)
          ? 'dubbel in de export'
          : isTrue(val(c, it, COL.geblokkeerd))
            ? 'geblokkeerd'
            : isTrue(val(c, it, COL.inactief))
              ? 'inactief'
              : !isJa(val(c, it, COL.active))
                ? `Active = ${tval(c, it, COL.active) || 'leeg'}`
                : missingInCs.has(id)
                  ? 'bestaat niet in Cloudsuite (volgens foutlog)'
                  : '';
      if (reden) excluded.push({ id: id || `rij ${it.index + 1}`, reden });
      else {
        included.push(it);
        seen.add(id);
      }
    }

    const warnings: string[] = [];
    const errors: string[] = [];
    const basis = included.length ? included : its;
    const name = majority(basis, (it) => effectiveName(c, it).trim());
    const groupBy = majority(basis, (it) => effectiveGroupBy(c, it));
    const over = majority(basis, (it) => overrule(c, it));
    const attrs = majority(basis, (it) => splitAttributes(val(c, it, COL.attributen)));
    const filters = majority(basis, (it) => tval(c, it, COL.filters).toLowerCase());
    const unique = majority(basis, (it) => isJa(val(c, it, COL.uniqueSearch)));

    if (name.distinct > 1) warnings.push(`Items hebben ${name.distinct} verschillende namen; de meest voorkomende is gebruikt.`);
    if (groupBy.distinct > 1) warnings.push('Items hebben verschillende Group by; de meest voorkomende is gebruikt.');
    if (attrs.distinct > 1) warnings.push('Items hebben verschillende attributen; de meest voorkomende set is gebruikt.');
    if (over.distinct > 1) warnings.push('overrule_product_name verschilt per item; de meest voorkomende waarde is gebruikt.');

    const gb = groupBy.value === GROUP_BY_VARIANT ? GROUP_BY_VARIANT : GROUP_BY_ATTRIBUTES;
    const attributes = [...new Set(attrs.value)].map((key, sequence) => ({ key, sequence, unique_search: unique.value }));
    // Cloudsuite: bij filter = false kunnen er geen attributen op de variant. Dan laten we filter weg (Cloudsuite zet hem op true).
    const filterNeeMetAttr = filters.value === 'nee' && attributes.length > 0;
    const filter = filters.value === 'ja' ? true : filters.value === 'nee' && !filterNeeMetAttr ? false : undefined;
    if (filterNeeMetAttr)
      warnings.push('Filters = Nee in de PIM, maar attributen kunnen alleen met filter = true; filter is weggelaten (Cloudsuite zet hem dan op true).');

    const body: VariantBody = {
      key: model,
      name: name.value,
      active: true,
      ...(filter === undefined ? {} : { filter }),
      overrule_product_name: over.value,
      group_by: gb,
      products: included.map((it) => tval(c, it, COL.id)),
      attributes,
      origin,
    };

    if (!body.name) errors.push('name is verplicht en is leeg.');
    if (body.products.length === 0) errors.push('Geen enkel product komt in aanmerking om mee te sturen.');
    if (gb === GROUP_BY_ATTRIBUTES && attributes.length > 0 && !attributes.some((a) => a.unique_search))
      warnings.push('group_by_attributes zonder unique_search = true op een attribuut; zet het op minstens één attribuut.');
    for (const a of attributes)
      if (ctx.working.counts.size > 0 && !ctx.working.counts.has(a.key))
        warnings.push(`Attribuut "${a.key}" komt in geen enkele werkende variant voor; controleer of Cloudsuite het kent.`);
    if (body.products.length === 1) warnings.push('Variant met maar één product.');

    result.push({ key: model, body, excluded, warnings, errors });
  }
  return result;
}

export type CloudsuiteEnv = 'test' | 'productie';

/** Controle van een (eventueel handmatig aangepaste) body vóór versturen. */
export function validateBody(raw: unknown): { body?: VariantBody; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['De body moet een JSON-object zijn.'] };
  const b = raw as Record<string, unknown>;
  if (typeof b.key !== 'string' || !b.key.trim()) errors.push('key ontbreekt.');
  if (typeof b.name !== 'string' || !b.name.trim()) errors.push('name ontbreekt.');
  if (typeof b.origin !== 'string' || !b.origin.trim()) errors.push('origin ontbreekt.');
  if (b.group_by !== undefined && b.group_by !== GROUP_BY_VARIANT && b.group_by !== GROUP_BY_ATTRIBUTES)
    errors.push('group_by moet "group_by_variant" of "group_by_attributes" zijn (één string, geen lijst).');
  for (const f of ['active', 'filter', 'matrix', 'filter_lowest_price', 'overrule_product_name'])
    if (b[f] !== undefined && typeof b[f] !== 'boolean') errors.push(`${f} moet true of false zijn (zonder quotes).`);
  if (b.products !== undefined && (!Array.isArray(b.products) || b.products.some((p) => typeof p !== 'string')))
    errors.push('products moet een lijst van product-keys zijn.');
  if (
    b.attributes !== undefined &&
    (!Array.isArray(b.attributes) ||
      b.attributes.some(
        (a) =>
          !a ||
          typeof a !== 'object' ||
          typeof (a as Record<string, unknown>).key !== 'string' ||
          typeof (a as Record<string, unknown>).sequence !== 'number' ||
          typeof (a as Record<string, unknown>).unique_search !== 'boolean',
      ))
  )
    errors.push('attributes moet een lijst zijn van { key, sequence (getal), unique_search (true/false) }.');
  return errors.length ? { errors } : { body: raw as VariantBody, errors };
}
