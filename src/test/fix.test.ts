import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { loadAll } from './helpers';
import { type Decisions, type FixOptions, acceptedChanges, applyAccepted, buildProposals, commonWordPrefix } from '../fix/rules';
import { recheck } from '../fix/recheck';
import { buildPimExport, DEFAULT_EXPORT_OPTIONS, safeFileName } from '../fix/buildExport';
import { COL } from '../columns';

const { ctx, byVariant, src } = loadAll();

function acceptAll(variant: string, opts?: FixOptions, extra: Decisions = {}) {
  const a = byVariant(variant);
  let decisions: Decisions = { ...extra };
  let props = buildProposals(ctx, a, decisions, opts);
  // Accepteer alles; herhaal tot stabiel (latere regels hangen af van eerdere).
  for (let i = 0; i < 3; i++) {
    for (const p of props) if (!decisions[p.key]) decisions = { ...decisions, [p.key]: { status: 'geaccepteerd' } };
    props = buildProposals(ctx, a, decisions, opts);
  }
  const corrected = applyAccepted(ctx, props);
  return { a, props, corrected, re: recheck(ctx, a, corrected) };
}

describe('fix-regels (§5)', () => {
  it('commonWordPrefix', () => {
    expect(commonWordPrefix(['Univet veiligheidsbril op sterkte 571 +1,5 helder', 'Univet veiligheidsbril op sterkte 571 +2,0 helder'])).toBe(
      'Univet veiligheidsbril op sterkte 571',
    );
    expect(commonWordPrefix(['Een', 'Twee'])).toBeUndefined();
  });

  it('18569 dant: custom-items krijgen nieuw Model, daarna geen conflict', () => {
    const { props, re } = acceptAll('18569 dant');
    const split = props.find((p) => p.rule === 'D1')!;
    expect(split.param).toBe('18569 dant (custom-item)');
    expect(split.changes.every((c) => c.id.startsWith('custom-item-'))).toBe(true);
    expect(re.ok).toBe(true);
    expect(re.groups.map((g) => g.model).sort()).toEqual(['18569 dant', '18569 dant (custom-item)']);
  });

  it('10082: kleinste cluster krijgt nieuw Model', () => {
    const { props, re } = acceptAll('10082');
    const split = props.find((p) => p.rule === 'D1')!;
    expect(split.changes).toHaveLength(3);
    expect(re.ok).toBe(true);
  });

  it('10539: Model leegmaken (standaard) of variantvelden overnemen', () => {
    const leeg = acceptAll('10539');
    const p = leeg.props.find((x) => x.rule === 'D2b')!;
    expect(p.changes).toEqual([expect.objectContaining({ id: 'item-320099', kolom: COL.model, nieuw: '' })]);
    expect(leeg.re.ok).toBe(true);
    expect(leeg.re.removed).toBe(1);

    const over = acceptAll('10539', { d2bMode: 'overnemen' });
    const q = over.props.find((x) => x.rule === 'D2b')!;
    expect(q.changes.find((c) => c.kolom === COL.groupBy)!.nieuw).toBe('group_by_variant');
    expect(over.re.ok).toBe(true);
  });

  it('Norton Ice 80mm: naam op alle items', () => {
    const { props, re } = acceptAll('Norton Ice 80mm');
    const p = props.find((x) => x.rule === 'D4')!;
    expect(p.param).toBe('Norton Ice 80mm');
    expect(p.changes).toHaveLength(2);
    expect(re.ok).toBe(true);
  });

  it('571: gemeenschappelijk prefix', () => {
    const { props, re } = acceptAll('571');
    expect(props.find((x) => x.rule === 'D3')!.param).toBe('Univet veiligheidsbril op sterkte 571');
    expect(re.ok).toBe(true);
  });

  it('Wiltec Mengbeker: Att_Inhoud → att_Inhoud, overige keys blijven', () => {
    const { props, re } = acceptAll('Wiltec Mengbeker');
    const p = props.find((x) => x.rule === 'D5')!;
    expect(p.changes[0].oud).toBe('Att_Inhoud;att_cdstandeenhd');
    expect(p.changes[0].nieuw).toBe('att_Inhoud;att_cdstandeenhd');
    expect(re.ok).toBe(true);
  });

  it('25082-771: typfout hersteld en clusters gesplitst', () => {
    const { props, re } = acceptAll('25082-771');
    expect(props.find((x) => x.rule === 'D5')!.changes.every((c) => c.nieuw === 'att_cdstandeenhd')).toBe(true);
    expect(props.filter((x) => x.rule === 'D1')).toHaveLength(2);
    expect(re.ok).toBe(true);
  });

  it('Maskeertape Gold: trimvoorstel', () => {
    const { props, re } = acceptAll('Maskeertape Gold');
    const p = props.find((x) => x.rule === 'D7-trim')!;
    expect(p.changes[0]).toMatchObject({ oud: 'att_TapeBreedte\n', nieuw: 'att_TapeBreedte' });
    expect(re.ok).toBe(true);
  });

  it('D6 en D7: geen PIM-correctie', () => {
    expect(buildProposals(ctx, byVariant('Tackler Long Women'))).toEqual([]);
    expect(buildProposals(ctx, byVariant('025934_7.1W12133010'))).toEqual([]);
    expect(buildProposals(ctx, byVariant('6231'))).toEqual([]);
  });

  it('afgewezen voorstel komt niet in de correctie, aangepaste waarde wel', () => {
    const a = byVariant('18569 dant');
    const key = buildProposals(ctx, a).find((p) => p.rule === 'D1')!.key;
    const rejected = buildProposals(ctx, a, { [key]: { status: 'afgewezen' } });
    expect(applyAccepted(ctx, rejected).size).toBe(0);
    const edited = buildProposals(ctx, a, { [key]: { status: 'geaccepteerd', param: '007453_X' } });
    const corr = applyAccepted(ctx, edited);
    expect([...corr.values()].every((r) => r[src.colIndex[COL.model]] === '007453_X')).toBe(true);
  });

  it('nieuwe Model-waarde die al bestaat geeft een waarschuwing', () => {
    const a = byVariant('18569 dant');
    const key = buildProposals(ctx, a).find((p) => p.rule === 'D1')!.key;
    const props = buildProposals(ctx, a, { [key]: { status: 'geaccepteerd', param: '10082' } });
    expect(props.find((p) => p.key === key)!.warning).toMatch(/bestaat al/);
    expect(recheck(ctx, a, applyAccepted(ctx, props)).ok).toBe(false);
  });
});

describe('export (§6)', () => {
  it('maakt een xlsx met exacte headers, alle Model-rijen en tekstcellen', () => {
    const { a, props, corrected } = acceptAll('18569 dant');
    const changes = acceptedChanges(props).map((c) => ({ ...c, foutmelding: 'Group_by' }));
    const [file] = buildPimExport(src, a.match.model!, a.match.rows, corrected, changes, DEFAULT_EXPORT_OPTIONS, '2025-06-11');
    expect(file.name).toBe('PIM-import_18569 dant_2025-06-11.xlsx');
    const wb = XLSX.read(file.data as Uint8Array, { type: 'array' });
    expect(wb.SheetNames).toEqual(['Import', 'Wijzigingen']);
    const imp = XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Import, { header: 1, raw: true });
    // Exacte headers, behalve de prijskolom: prijzen blijven buiten beschouwing.
    expect(imp[0]).toEqual(src.headers.filter((h) => h !== COL.prijs));
    expect(imp[0]).not.toContain('Huidige Artikelprijs Verkoop');
    expect(imp.every((r) => r.length <= src.headers.length - 1)).toBe(true);
    expect(JSON.stringify(imp)).not.toContain('€');
    expect(imp).toHaveLength(1 + 8);
    expect(wb.Sheets.Import.B2.t).toBe('s');
    expect(wb.Sheets.Import.B2.v).toBe('FALSE');
    const chg = XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Wijzigingen, { header: 1 });
    expect(chg[0]).toEqual(['ID', 'Kolom', 'Oud', 'Nieuw', 'Reden', 'Foutmelding']);
    expect(chg).toHaveLength(1 + 4);
  });

  it('houdt voorloopnullen als tekst', () => {
    const a = byVariant('6231');
    const [file] = buildPimExport(src, '06231', a.match.rows, new Map(), [], DEFAULT_EXPORT_OPTIONS);
    const wb = XLSX.read(file.data as Uint8Array, { type: 'array' });
    expect(wb.Sheets.Import.D2).toMatchObject({ t: 's', v: '06231' });
  });

  it('opties: alleen gewijzigde kolommen, apart bestand, CSV', () => {
    const { a, props, corrected } = acceptAll('Wiltec Mengbeker');
    const changes = acceptedChanges(props).map((c) => ({ ...c, foutmelding: 'Attribuut' }));
    const files = buildPimExport(src, 'Wiltec Mengbeker', a.match.rows, corrected, changes, {
      onlyChangedColumns: true,
      changesAsSeparateFile: true,
      alsoCsv: true,
    });
    expect(files.map((f) => f.name.replace(/_\d{4}-\d{2}-\d{2}/, ''))).toEqual([
      'PIM-import_Wiltec Mengbeker.xlsx',
      'PIM-import_Wiltec Mengbeker_wijzigingen.xlsx',
      'PIM-import_Wiltec Mengbeker.csv',
    ]);
    const wb = XLSX.read(files[0].data as Uint8Array, { type: 'array' });
    expect(XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Import, { header: 1 })[0]).toEqual(['<ID>', COL.attributen]);
    const csv = files[2].data as string;
    expect(csv.startsWith('﻿"<ID>";"Cloudsuite Variant Attributen"')).toBe(true);
  });

  it('safeFileName', () => {
    expect(safeFileName('3M 982 | Ø125/x')).toBe('3M 982 _ Ø125_x');
  });
});
