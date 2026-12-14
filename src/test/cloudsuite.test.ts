import { describe, expect, it } from 'vitest';
import { loadAll } from './helpers';
import { applyAccepted, buildProposals, type Decisions } from '../fix/rules';
import { buildVariantPayloads, validateBody } from '../cloudsuite/payload';

const { ctx, byVariant, analyses } = loadAll();

function corrected(variant: string) {
  const a = byVariant(variant);
  let decisions: Decisions = {};
  let props = buildProposals(ctx, a, decisions);
  for (let i = 0; i < 3; i++) {
    for (const p of props) if (!decisions[p.key]) decisions = { ...decisions, [p.key]: { status: 'geaccepteerd' } };
    props = buildProposals(ctx, a, decisions);
  }
  return { a, corrected: applyAccepted(ctx, props) };
}

describe('Cloudsuite payload', () => {
  it('na split: één body per Model, één group_by-string, alleen actieve producten', () => {
    const { a, corrected: corr } = corrected('18569 dant');
    const ps = buildVariantPayloads(ctx, a, corr);
    expect(ps.map((p) => p.key).sort()).toEqual(['18569 dant', '18569 dant (custom-item)']);
    for (const p of ps) {
      expect(typeof p.body.group_by).toBe('string');
      expect(p.body.origin).toBe('wiltec');
      expect(p.body.key).toBe(p.key);
      expect(p.body.products.length).toBeGreaterThan(0);
      expect(validateBody(JSON.parse(JSON.stringify(p.body))).errors).toEqual([]);
    }
    expect(ps.find((p) => p.key === '18569 dant (custom-item)')!.body.products.every((id) => id.startsWith('custom-item-'))).toBe(true);
  });

  it('elke body voor elke fixture-variant is geldig JSON volgens de API-regels', () => {
    for (const a of analyses) {
      for (const p of buildVariantPayloads(ctx, a, new Map())) {
        expect(validateBody(JSON.parse(JSON.stringify(p.body))).errors).toEqual([]);
        expect(p.body.attributes.map((x) => x.sequence)).toEqual(p.body.attributes.map((_, i) => i));
        expect(new Set(p.body.products).size).toBe(p.body.products.length);
      }
    }
  });

  it('producten die volgens de foutlog niet bestaan gaan niet mee', () => {
    const a = analyses.find((x) => x.missing.some((m) => m.inModel));
    expect(a).toBeDefined();
    const ps = buildVariantPayloads(ctx, a!, new Map());
    const sent = new Set(ps.flatMap((p) => p.body.products));
    for (const m of a!.missing) expect(sent.has(m.key)).toBe(false);
    expect(ps.flatMap((p) => p.excluded).some((x) => x.reden.includes('foutlog'))).toBe(true);
  });

  it('validateBody keurt de bekende fouten af', () => {
    const ok = { key: 'k', name: 'n', origin: 'wiltec', group_by: 'group_by_variant', overrule_product_name: false };
    expect(validateBody(ok).errors).toEqual([]);
    expect(validateBody({ ...ok, group_by: ['group_by_variant', 'group_by_attributes'] }).errors).toHaveLength(1);
    expect(validateBody({ ...ok, name: '' }).errors).toHaveLength(1);
    expect(validateBody({ ...ok, overrule_product_name: 'true' }).errors).toHaveLength(1);
  });
});
