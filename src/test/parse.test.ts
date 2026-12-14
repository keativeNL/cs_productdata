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
  it('herkent <Parent ID> en <Name>, maar niet Cloudsuite Variant Naam als Name', () => {
    const s = parseSourceCsv(
      '"<ID>";"<Parent ID>";"<Name>";"Model";"Cloudsuite Variant Naam"\n"custom-item-1";"prd-9";"Werkjas blauw S";"A";"Werkjas"\n',
    );
    expect(s.extraCols.parent).toBe('<Parent ID>');
    expect(s.extraCols.name).toBe('<Name>');
    expect(s.headers).toContain('<Name>');
  });
  it('weigert een bestand zonder <ID>/Model', () => {
    expect(() => parseSourceCsv('"a";"b"\n"1";"2"\n')).toThrow(/Verplichte kolommen <ID> en Model niet gevonden/);
  });
  it('herkent een foutlog die in het verkeerde vak is gesleept', () => {
    expect(() => parseSourceCsv('1000001010;productvariant;Fout;10082;{"group_by":["x"]};\r\n')).toThrow(/lijkt de foutlog/);
  });
  it('herkent tab/komma, kopregel lager in het bestand en anders geschreven koppen', () => {
    const s = parseSourceCsv('Export CS_Varianten\nID\tmodel\tCloudsuite variant naam\nitem-1\t06231\tX\n');
    expect(s.delimiter).toBe('\t');
    expect(s.headers).toEqual(['ID', 'model', 'Cloudsuite variant naam']);
    expect(cell(s, 0, COL.model)).toBe('06231');
    expect(cell(s, 0, COL.id)).toBe('item-1');
    expect(cell(s, 0, COL.naam)).toBe('X');
    expect(s.warnings.join(' ')).toMatch(/tab/);
    const c = parseSourceCsv('"<ID>","Model"\n"item-1","A, B"\n');
    expect(cell(c, 0, COL.model)).toBe('A, B');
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
  it('leest het Cloudsuite-formaat met vaste velden en afsluitende ;', () => {
    const l = parseErrorLog(
      '1000001010;productvariant;Fout;001-0130;{"products":[{},["Product with key=item-1 not found (for origin wiltec)."]]};\r\n' +
        '1000001010;productvariant;Fout;Norton Ice 80mm;{"overrule_product_name":["Must be a valid boolean."]};\r\n',
    );
    expect(l.entries.map((e) => e.variant)).toEqual(['001-0130', 'Norton Ice 80mm']);
    expect(l.entries[0].cause.products?.errors[0].key).toBe('item-1');
    expect(l.entries[0].cause.jsonError).toBeUndefined();
    expect(l.entries[1].cause.overrule).toBeTruthy();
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
