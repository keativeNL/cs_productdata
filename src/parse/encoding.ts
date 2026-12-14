/** Windows-1252-tekens in het bereik 0x80–0x9F, terug naar hun byte. */
const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/**
 * Herstel mojibake (UTF-8 gelezen als latin1/cp1252): `Ã˜125` → `Ø125`, `BOAÂ®` → `BOA®`.
 * Geeft de originele string terug als hij niet als UTF-8 te herdecoderen is.
 */
export function fixMojibake(s: string): { text: string; fixed: boolean } {
  if (!/[ÃÂ]/.test(s)) return { text: s, fixed: false };
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x100) bytes[i] = c;
    else if (CP1252[c] !== undefined) bytes[i] = CP1252[c];
    else return { text: s, fixed: false };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, fixed: text !== s };
  } catch {
    return { text: s, fixed: false };
  }
}

export type TextEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';

/**
 * Decodeer een bestand zoals Kladblok het kan opslaan: UTF-8 (met of zonder BOM),
 * "Unicode" (UTF-16 LE/BE met BOM) of "ANSI" (Windows-1252).
 */
export function decodeText(buf: ArrayBuffer | Uint8Array): { text: string; encoding: TextEncodingName } {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), encoding: 'utf-16le' };
  if (b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(b.subarray(2)), encoding: 'utf-16be' };
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(b.subarray(3)), encoding: 'utf-8' };
  // UTF-16 zonder BOM: veel nulbytes op oneven (LE) of even (BE) posities.
  const n = Math.min(b.length, 4000);
  let zeroOdd = 0;
  let zeroEven = 0;
  for (let i = 0; i < n; i++) if (b[i] === 0) (i % 2 ? zeroOdd++ : zeroEven++);
  if (n >= 4 && zeroOdd > n / 4 && zeroEven === 0) return { text: new TextDecoder('utf-16le').decode(b), encoding: 'utf-16le' };
  if (n >= 4 && zeroEven > n / 4 && zeroOdd === 0) return { text: new TextDecoder('utf-16be').decode(b), encoding: 'utf-16be' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(b), encoding: 'windows-1252' };
  }
}
