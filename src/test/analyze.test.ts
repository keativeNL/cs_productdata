import { describe, expect, it } from 'vitest';
import { loadAll } from './helpers';

const { byVariant, analyses } = loadAll();
const types = (v: string) => byVariant(v).findings.map((f) => f.type);
const finding = (v: string, t: string) => byVariant(v).findings.find((f) => f.type === t);

describe('detectors (§8)', () => {
  it('18569 dant: D1 zeker + D2a', () => {
    const a = byVariant('18569 dant');
    expect(a.shared.level).toBe('zeker');
    expect(a.shared.clusters.map((c) => c.label)).toEqual(['item', 'custom-item']);
    expect(finding('18569 dant', 'D2')!.uitleg).toMatch(/a\) gedeeld Model/);
  });
  it('10082: D1 waarschijnlijk met 2 clusters', () => {
    const a = byVariant('10082');
    expect(a.shared.level).toBe('waarschijnlijk');
    expect(a.shared.clusters).toHaveLength(2);
    expect(a.shared.clusters[0].groupBy).toBe('group_by_variant');
    expect(a.shared.clusters[1].attributes).toBe('ETIM_EF000007');
  });
  it('10539: D2b', () => {
    expect(byVariant('10539').shared.level).toBeNull();
    expect(finding('10539', 'D2')!.uitleg).toMatch(/b\) 1 item\(s\) zonder variantvelden/);
  });
  it('6231 ↔ 06231: voorloopnul', () => {
    const a = byVariant('6231');
    expect(a.match.kind).toBe('leadingZero');
    expect(a.match.model).toBe('06231');
    expect(types('6231')).toContain('D7-leadingZero');
    expect(a.actieBij).toContain('Integratie');
  });
  it('Norton Ice 80mm: D4 zonder D3', () => {
    expect(types('Norton Ice 80mm')).toContain('D4');
    expect(types('Norton Ice 80mm')).not.toContain('D3');
    expect(finding('Norton Ice 80mm', 'D4')!.itemIds).toHaveLength(2);
  });
  it('571: D3', () => {
    expect(finding('571', 'D3')!.ernst).toBe('fout');
    expect(finding('571', 'D4')!.ernst).toBe('info');
  });
  it('Wiltec Mengbeker: D5 via mapping', () => {
    const f = finding('Wiltec Mengbeker', 'D5')!;
    expect(f.actieBij).toBe('PIM-data');
    expect((f.data!.lookup as { fix: string }).fix).toBe('att_Inhoud');
  });
  it('25082-771: D5 typfout + D1 waarschijnlijk (3 attribuutsets)', () => {
    const a = byVariant('25082-771');
    expect(a.shared.level).toBe('waarschijnlijk');
    expect(a.shared.clusters).toHaveLength(3);
    expect((finding('25082-771', 'D5')!.data!.lookup as { fix: string }).fix).toBe('att_cdstandeenhd');
  });
  it('Dermatril 740: geen Active = Ja + D3', () => {
    expect(types('Dermatril 740')).toEqual(expect.arrayContaining(['D7-active', 'D3']));
  });
  it('Tackler Long Women: D6 nieuwe items → Productfeed', () => {
    const f = finding('Tackler Long Women', 'D6')!;
    expect(f.actieBij).toBe('Productfeed');
    expect(f.uitleg).toMatch(/hoger ID-nummer/);
    expect(byVariant('Tackler Long Women').missing.every((m) => m.inSource && m.inModel)).toBe(true);
  });
  it('025934_7.1W12133010: D6 geen item bestaat, geblokkeerd/inactief', () => {
    const a = byVariant('025934_7.1W12133010');
    const f = finding('025934_7.1W12133010', 'D6')!;
    expect(f.actieBij).toBe('Productfeed');
    expect(f.uitleg).toMatch(/Geen enkel item/);
    expect(f.uitleg).toMatch(/geblokkeerd, inactief/);
    expect(a.missing.map((m) => m.status)).toEqual([
      'Niet actief (geblokkeerd, Active = Nee)',
      'Niet actief (inactief, Active = Nee)',
    ]);
  });
  it('3M Ø125: encoding hersteld en gematcht', () => {
    const a = byVariant('3M 982 CubitronII fiber Ø125');
    expect(a.match.kind).toBe('exact');
    expect(types('3M 982 CubitronII fiber Ø125')).toContain('D7-specialChars');
    expect(finding('3M 982 CubitronII fiber Ø125', 'D5')!.actieBij).toBe('Cloudsuite');
  });
  it('Maskeertape Gold: regeleinde in attribuut', () => {
    expect(types('Maskeertape Gold')).toContain('D7-whitespace');
    expect((finding('Maskeertape Gold', 'D5')!.data!.lookup as { fix: string }).fix).toBe('att_TapeBreedte');
  });
  it('Onbekend Model: geen match en onbekende fout', () => {
    expect(types('Onbekend Model')).toEqual(expect.arrayContaining(['noMatch', 'unknown']));
  });
  it('analyseert alle logregels', () => {
    expect(analyses).toHaveLength(14);
  });
});
