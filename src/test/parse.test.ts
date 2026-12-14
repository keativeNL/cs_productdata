import { describe, expect, it } from 'vitest';
import { parseSourceCsv, cell } from '../parse/sourceCsv';
import { parseCause, parseErrorLog } from '../parse/errorLog';
import { fixMojibake } from '../parse/encoding';
import { fixture } from './helpers';
import { COL } from '../columns';

describe('parseSourceCsv', () => {
  const src = parseSourceCsv(fixture('CS_Varianten-2025-06-10.csv'), 'CS_Varianten-2025-06-10.csv');
  it('leest headers exact en alles als tekst', () => {
    expect(src.headers[0]).toBe('<ID>');
    expect(src.headers).toContain('Cloudsuite Variant Group by');
    const r = src.rows.findIndex((row) => row[0] === 'item-330000');
    expect(cell(src, r, COL.model)).toBe('06231');
    expect(cell(src, r, COL.geblokkeerd)).toBe('FALSE');
  });
  it('bewaart ruwe waarden met regeleinde', () => {
    const r = src.rows.findIndex((row) => row[0] === 'item-430000');
    expect(cell(src, r, COL.attributen)).toBe('att_TapeBreedte\n');
  });
  it('haalt de exportdatum uit de bestandsnaam', () => {
    expect(src.exportDate).toBe('2025-06-10');
  });
  it('bewaart extra kolommen en herkent prd-kolom', () => {
    const s = parseSourceCsv('"<ID>";"Model";"Ouder"\n"item-1";"A";"prd-1"\n"item-2";"A";"prd-2"\n');
    expect(s.headers).toEqual(['<ID>', 'Model', 'Ouder']);
    expect(s.extraCols.parent).toBe('Ouder');
  });
  it('weigert een bestand zonder <ID>/Model', () => {
    expect(() => parseSourceCsv('"a";"b"\n"1";"2"\n')).toThrow(/Verplichte kolom/);
  });
});

describe('parseErrorLog', () => {
  const log = parseErrorLog(fixture('errorlog.txt'));
  it('slaat de header over', () => {
    expect(log.entries[0].variant).toBe('18569 dant');
  });
  it('parseert group_by-waarden', () => {
    expect(log.entries[0].cause.groupBy?.values).toEqual(['group_by_attributes', 'group_by_variant']);
  });
  it('parseert products met posities', () => {
    const e = log.entries.find((x) => x.variant === 'Tackler Long Women')!;
    expect(e.cause.products?.positions).toBe(5);
    expect(e.cause.products?.errors.map((x) => [x.position, x.key])).toEqual([
      [3, 'item-390205'],
      [4, 'item-390206'],
    ]);
  });
  it('herstelt encoding van de variant', () => {
    const e = log.entries.find((x) => x.variantRaw.includes('Ã'))!;
    expect(e.variant).toBe('3M 982 CubitronII fiber Ø125');
    expect(e.encodingFixed).toBe(true);
  });
  it('markeert onbekende velden', () => {
    expect(parseCause('{"foo":[1]}').unknown).toEqual({ foo: [1] });
    expect(parseCause('geen json').jsonError).toBeTruthy();
  });
  it('voorbeeld met name, overrule en group_by', () => {
    const c = parseCause('{"name":["Not a valid string."],"overrule_product_name":["Must be a valid boolean."],"group_by":["..."]}');
    expect(c.name).toEqual(['Not a valid string.']);
    expect(c.overrule).toBeTruthy();
    expect(c.groupBy?.values).toEqual([]);
  });
  it('voorbeeld products met {} posities', () => {
    const c = parseCause('{"products":[["Product with key=item-2872924 not found (for origin wiltec)."],["x"],{},["y"]]}');
    expect(c.products?.positions).toBe(4);
    expect(c.products?.errors[0].key).toBe('item-2872924');
  });
  it('accepteert ; als scheidingsteken en Excel-aanhalingstekens', () => {
    const l = parseErrorLog('A;"{""name"":[""x""]}"');
    expect(l.entries[0].variant).toBe('A');
    expect(l.entries[0].cause.name).toEqual(['x']);
  });
});

describe('fixMojibake', () => {
  it.each([
    ['Ã˜125', 'Ø125'],
    ['BOAÂ®', 'BOA®'],
    ['125Âµm', '125µm'],
    ['gewoon', 'gewoon'],
  ])('%s → %s', (a, b) => expect(fixMojibake(a).text).toBe(b));
});
