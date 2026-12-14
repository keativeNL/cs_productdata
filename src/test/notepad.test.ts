import { describe, expect, it } from 'vitest';
import { decodeText } from '../parse/encoding';
import { parseErrorLog } from '../parse/errorLog';
import { parseSourceCsv } from '../parse/sourceCsv';
import { fixture } from './helpers';

const LOG = 'Variant\tOorzaak\r\n3M 982 CubitronII fiber Ø125\t{"name":["Not a valid string."]}\r\n10082\t{"group_by":["x"]}\r\n';

const utf16le = (s: string, bom = true) => {
  const out = new Uint8Array((bom ? 2 : 0) + s.length * 2);
  let o = 0;
  if (bom) (out[o++] = 0xff), (out[o++] = 0xfe);
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    out[o++] = c & 0xff;
    out[o++] = c >> 8;
  }
  return out;
};
const cp1252 = (s: string) => Uint8Array.from([...s].map((ch) => ch.charCodeAt(0))); // alleen latin1-tekens in de test

describe('Kladblok-bestanden', () => {
  it.each([
    ['UTF-8', new TextEncoder().encode(LOG), 'utf-8'],
    ['UTF-8 met BOM', Uint8Array.from([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(LOG)]), 'utf-8'],
    ['ANSI (Windows-1252)', cp1252(LOG), 'windows-1252'],
    ['Unicode (UTF-16 LE met BOM)', utf16le(LOG), 'utf-16le'],
    ['UTF-16 LE zonder BOM', utf16le(LOG, false), 'utf-16le'],
  ])('%s wordt goed gelezen', (_, bytes, enc) => {
    const d = decodeText(bytes);
    expect(d.encoding).toBe(enc);
    const log = parseErrorLog(d.text);
    expect(log.entries.map((e) => e.variant)).toEqual(['3M 982 CubitronII fiber Ø125', '10082']);
    expect(log.entries[0].cause.name).toEqual(['Not a valid string.']);
  });

  it('accepteert spaties in plaats van een tab', () => {
    const log = parseErrorLog('Quickmask Dispenser   {"name":["x"]}\n10082 {"group_by":["y"]}');
    expect(log.entries.map((e) => e.variant)).toEqual(['Quickmask Dispenser', '10082']);
    expect(log.skipped).toEqual([]);
  });

  it('leest een PIM-export die in Kladblok als ANSI is opgeslagen', () => {
    const csv = fixture('CS_Varianten-2025-06-10.csv').replace(/€/g, 'EUR');
    const src = parseSourceCsv(decodeText(cp1252(csv)).text, 'export.txt');
    expect(src.rows.some((r) => r.includes('3M 982 CubitronII fiber Ø125'))).toBe(true);
  });
});
