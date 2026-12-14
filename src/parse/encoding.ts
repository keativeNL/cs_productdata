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
