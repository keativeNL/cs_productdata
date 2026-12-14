import { Fragment, useMemo, useState } from 'react';
import type { AnalyzeContext } from '../analyze/detectors';
import { itemsOf } from '../analyze/detectors';
import { countBy, prefixOf, sortedGroups, tval, val } from '../analyze/items';
import { COL } from '../columns';
import { buildVariantPayloads } from '../cloudsuite/payload';
import { buildMissingKeysExport, buildPimExport, type ExportOptions } from '../fix/buildExport';
import { recheck } from '../fix/recheck';
import { type DecisionStatus, type Proposal, applyAccepted } from '../fix/rules';
import type { Analysis } from '../types';
import type { N8nSettings } from '../cloudsuite/client';
import { CloudsuiteSend } from './CloudsuiteSend';
import { downloadFiles } from './download';
import { ActieBadge, ErnstBadge, Show, StepLink, nl } from './format';
import { type ModelState, collectExport } from './state';

interface Props {
  ctx: AnalyzeContext;
  analysis: Analysis;
  proposals: Proposal[];
  modelState: ModelState | undefined;
  exportOptions: ExportOptions;
  n8n: N8nSettings;
  onOpenSettings: () => void;
  onUpdate: (fn: (ms: ModelState) => ModelState) => void;
  onBack: () => void;
}

const ITEM_COLS: [string, string][] = [
  [COL.model, 'Model'],
  [COL.geblokkeerd, 'Geblokkeerd'],
  [COL.inactief, 'Inactief'],
  [COL.active, 'Active'],
  [COL.groupBy, 'Group by'],
  [COL.naam, 'Naam'],
  [COL.attributen, 'Attributen'],
];

const MATCH_TEXT: Record<Analysis['match']['kind'], string> = {
  exact: 'exacte match',
  leadingZero: 'gekoppeld na verwijderen voorloopnullen',
  caseInsensitive: 'alleen hoofdletterongevoelig gekoppeld',
  none: 'niet gevonden in de export',
};

export function ErrorDetail({ ctx, analysis: a, proposals, modelState, exportOptions, n8n, onOpenSettings, onUpdate, onBack }: Props) {
  const c = ctx.src;
  const items = useMemo(() => itemsOf(c, a.match.rows), [c, a]);
  const [openProp, setOpenProp] = useState<string | null>(null);

  const clusterOf = useMemo(() => {
    const m = new Map<number, number>();
    if (a.shared.level) a.shared.clusters.forEach((cl, i) => cl.rows.forEach((r) => m.set(r, i)));
    return m;
  }, [a]);
  // <Parent ID> en <Name> uit nieuwere exports, direct na de prefix; Name verschilt per item, dus niet markeren.
  const itemCols = useMemo(() => {
    const extra: [string, string][] = [];
    if (c.extraCols.parent) extra.push([c.extraCols.parent, 'Parent ID']);
    if (c.extraCols.name) extra.push([c.extraCols.name, 'Name']);
    return [...extra, ...ITEM_COLS];
  }, [c]);
  const noHighlight = c.extraCols.name;
  const majority = useMemo(() => {
    // Alleen markeren als er een duidelijke meerderheid is (geen gelijkspel).
    const m: Record<string, string | undefined> = {};
    for (const [h] of itemCols) {
      if (h === noHighlight) continue;
      const g = sortedGroups(countBy(items, (it) => val(c, it, h)));
      m[h] = g.length === 1 || (g.length > 1 && g[0][1].length > g[1][1].length) ? g[0][0] : undefined;
    }
    return m;
  }, [items, c, itemCols, noHighlight]);
  const missingKeys = useMemo(() => new Set(a.missing.map((m) => m.key)), [a]);

  const corrected = useMemo(() => applyAccepted(ctx, proposals), [ctx, proposals]);
  const re = useMemo(() => recheck(ctx, a, corrected), [ctx, a, corrected]);
  const accepted = proposals.filter((p) => p.status === 'geaccepteerd');
  const payloads = useMemo(() => buildVariantPayloads(ctx, a, corrected), [ctx, a, corrected]);

  const setDecision = (key: string, status: DecisionStatus) =>
    onUpdate((ms) => ({ ...ms, exported: false, decisions: { ...ms.decisions, [key]: { ...ms.decisions[key], status } } }));
  const setParam = (key: string, param: string) =>
    onUpdate((ms) => ({
      ...ms,
      exported: false,
      decisions: { ...ms.decisions, [key]: { status: ms.decisions[key]?.status ?? 'voorgesteld', param } },
    }));
  const acceptAll = () =>
    onUpdate((ms) => {
      const d = { ...ms.decisions };
      for (const p of proposals) if (p.status === 'voorgesteld') d[p.key] = { ...d[p.key], status: 'geaccepteerd' };
      return { ...ms, exported: false, decisions: d };
    });

  const exportOne = () => {
    const { rows, corrected: corr, changes } = collectExport(ctx, [{ analysis: a, proposals }]);
    downloadFiles(buildPimExport(c, a.match.model ?? a.entry.variant, rows, corr, changes, exportOptions));
    onUpdate((ms) => ({ ...ms, exported: true }));
  };

  const hasD2b = proposals.some((p) => p.rule === 'D2b') || a.shared.emptyRows.length > 0;

  return (
    <section className="page detail">
      <button className="link" onClick={onBack}>
        ← Terug naar dashboard
      </button>
      <div className="page-head">
        <div>
          <h1>{a.entry.variant}</h1>
          <div className="muted">
            Model in PIM: <strong>{a.match.model ?? '—'}</strong> ({MATCH_TEXT[a.match.kind]}) · {nl(items.length)} items ·
            logregel {a.entry.line}
            {a.entry.encodingFixed && <> · encoding hersteld uit “{a.entry.variantRaw}”</>}
          </div>
        </div>
        <div className="actions">
          {modelState?.pimAangepast ? (
            <button
              className="pim-done"
              title="Klik om de markering weg te halen"
              onClick={() => onUpdate((ms) => ({ ...ms, pimAangepast: undefined }))}
            >
              ✓ Aangepast in PIM <span className="small">({new Date(modelState.pimAangepast).toLocaleDateString('nl-NL')})</span>
            </button>
          ) : (
            <button onClick={() => onUpdate((ms) => ({ ...ms, pimAangepast: new Date().toISOString() }))}>
              Markeer als Aangepast in PIM
            </button>
          )}
          <button className="primary" disabled={!accepted.length} onClick={exportOne} title={accepted.length ? '' : 'Accepteer eerst een voorstel'}>
            Download PIM-importbestand
          </button>
          {a.missing.length > 0 && (
            <button onClick={() => downloadFiles([buildMissingKeysExport(a, a.missing)])}>Download te controleren productkeys</button>
          )}
        </div>
      </div>

      <div className="card findings">
        <h2>Wat is er mis</h2>
        {a.findings.length === 0 && <p className="muted">Geen bevindingen.</p>}
        {a.findings.map((f, i) => (
          <div key={i} className={`finding ernst-${f.ernst}`}>
            <div className="finding-head">
              <ErnstBadge e={f.ernst} />
              <strong>{f.titel}</strong>
              <span className="spacer" />
              <span className="muted small">Actie bij</span> <ActieBadge a={f.actieBij} />
            </div>
            <p>{f.uitleg}</p>
          </div>
        ))}
        <details>
          <summary>Ruwe foutmelding</summary>
          <pre>{a.entry.causeRaw}</pre>
        </details>
      </div>

      {a.shared.level && (
        <div className="card">
          <h2>Clusters (gedeeld Model, {a.shared.level})</h2>
          <div className="clusters">
            {a.shared.clusters.map((cl, i) => (
              <div key={cl.label} className={`cluster c${i % 6}`}>
                <div className="cluster-head">
                  <strong>{cl.label}</strong> <span className="muted">{cl.rows.length} items</span>
                </div>
                <dl>
                  <dt>Group by</dt>
                  <dd>
                    <Show v={cl.groupBy} />
                  </dd>
                  <dt>Attributen</dt>
                  <dd>
                    <Show v={cl.attributes} />
                  </dd>
                  <dt>Prefixen</dt>
                  <dd>{Object.entries(cl.prefixes).map(([p, n]) => `${n}× ${p}-`).join(', ')}</dd>
                </dl>
              </div>
            ))}
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className="card">
          <h2>
            Items van het Model <span className="muted small">(afwijkende waarden gemarkeerd{a.shared.level ? '; kleur = cluster' : ''}; → = waarde na geaccepteerde correcties)</span>
          </h2>
          <div className="table-wrap">
            <table className="items">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Prefix</th>
                  {itemCols.map(([, l]) => (
                    <th key={l}>{l}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const id = tval(c, it, COL.id);
                  const cl = clusterOf.get(it.index);
                  return (
                    <tr key={it.index} className={`${cl !== undefined ? `c${cl % 6}` : ''} ${missingKeys.has(id) ? 'missing' : ''}`}>
                      <td className="mono">
                        <StepLink id={id} />
                        {missingKeys.has(id) && <span className="badge ernst-fout">niet in Cloudsuite</span>}
                      </td>
                      <td>{prefixOf(id)}</td>
                      {itemCols.map(([h]) => {
                        const v = val(c, it, h);
                        const nieuw = corrected.get(it.index)?.[c.colIndex[h]];
                        return (
                          <td key={h} className={majority[h] !== undefined && v !== majority[h] ? 'deviant' : ''}>
                            <Show v={v} />
                            {nieuw !== undefined && nieuw !== v && (
                              <span className="nieuw" title="Na de geaccepteerde correcties">
                                {' '}
                                → <Show v={nieuw} />
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {a.missing.length > 0 && (
        <div className="card">
          <h2>Ontbrekende productkeys</h2>
          <table className="items">
            <thead>
              <tr>
                <th>Positie</th>
                <th>Productkey</th>
                <th>In export</th>
                <th>In dit Model</th>
                <th>Geblokkeerd</th>
                <th>Inactief</th>
                <th>Active</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {a.missing.map((m) => (
                <tr key={`${m.position}-${m.key}`}>
                  <td className="num">{m.position + 1}</td>
                  <td className="mono">{m.inSource ? <StepLink id={m.key} /> : m.key}</td>
                  <td>{m.inSource ? 'ja' : 'nee'}</td>
                  <td>{m.inModel ? 'ja' : <span className="deviant">nee{m.model ? ` (Model ${m.model})` : ''}</span>}</td>
                  <td>{m.geblokkeerd}</td>
                  <td>{m.inactief}</td>
                  <td>{m.active}</td>
                  <td>{m.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Correctievoorstellen</h2>
          <span className="spacer" />
          {hasD2b && (
            <label className="check">
              Items zonder variantvelden:&nbsp;
              <select
                value={modelState?.d2bMode ?? 'leeg'}
                onChange={(e) => onUpdate((ms) => ({ ...ms, exported: false, d2bMode: e.target.value as 'leeg' | 'overnemen' }))}
              >
                <option value="leeg">Model leegmaken</option>
                <option value="overnemen">variantvelden overnemen van meerderheid</option>
              </select>
            </label>
          )}
          <button disabled={!proposals.some((p) => p.status === 'voorgesteld')} onClick={acceptAll}>
            Alles accepteren
          </button>
        </div>
        {proposals.length === 0 ? (
          <p className="muted">
            Geen PIM-correctie mogelijk of nodig voor deze foutmelding
            {a.actieBij.some((x) => x !== 'PIM-data') ? `; actie bij ${a.actieBij.filter((x) => x !== 'PIM-data').join(', ')}` : ''}.
          </p>
        ) : (
          <table className="proposals">
            <thead>
              <tr>
                <th>Voorstel</th>
                <th>Kolom</th>
                <th>Nieuwe waarde</th>
                <th># items</th>
                <th>Reden</th>
                <th>Beslissing</th>
              </tr>
            </thead>
            <tbody>
              {proposals.map((p) => (
                <Fragment key={p.key}>
                  <tr className={`st-${p.status}`}>
                    <td>
                      <button className="link" onClick={() => setOpenProp(openProp === p.key ? null : p.key)}>
                        {openProp === p.key ? '▾' : '▸'} {p.titel}
                      </button>
                      {p.warning && <div className="error small">{p.warning}</div>}
                    </td>
                    <td>{p.kolom}</td>
                    <td>
                      {p.editable ? (
                        <input
                          className="param"
                          value={p.param}
                          onChange={(e) => setParam(p.key, e.target.value)}
                          disabled={p.status === 'afgewezen'}
                        />
                      ) : p.rule === 'D2b' && p.kolom === COL.model ? (
                        <span className="muted">(leeg)</span>
                      ) : (
                        <span className="muted">zie details</span>
                      )}
                    </td>
                    <td className="num">{new Set(p.changes.map((ch) => ch.rowIndex)).size}</td>
                    <td>{p.reden}</td>
                    <td className="decision">
                      <button className={p.status === 'geaccepteerd' ? 'ok active' : 'ok'} onClick={() => setDecision(p.key, 'geaccepteerd')}>
                        Accepteren
                      </button>
                      <button className={p.status === 'afgewezen' ? 'no active' : 'no'} onClick={() => setDecision(p.key, 'afgewezen')}>
                        Afwijzen
                      </button>
                      {p.status !== 'voorgesteld' && (
                        <button className="link small" onClick={() => setDecision(p.key, 'voorgesteld')}>
                          herstel
                        </button>
                      )}
                    </td>
                  </tr>
                  {openProp === p.key && (
                    <tr className="changes">
                      <td colSpan={6}>
                        <table>
                          <thead>
                            <tr>
                              <th>ID</th>
                              <th>Kolom</th>
                              <th>Oud</th>
                              <th>Nieuw</th>
                            </tr>
                          </thead>
                          <tbody>
                            {p.changes.map((ch, i) => (
                              <tr key={i}>
                                <td className="mono">
                                  <StepLink id={ch.id} />
                                </td>
                                <td>{ch.kolom}</td>
                                <td className="old">
                                  <Show v={ch.oud} />
                                </td>
                                <td className="new">
                                  <Show v={ch.nieuw} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {proposals.length > 0 && (
          <p className="muted small">
            Voorstellen bouwen op elkaar voort (bijv. eerst splitsen, dan per nieuw Model de naam). Een afgewezen voorstel kan
            latere voorstellen veranderen. Alleen geaccepteerde wijzigingen gaan in de export.
          </p>
        )}
      </div>

      {a.match.rows.length > 0 && (
        <div className={`card recheck ${accepted.length ? (re.ok ? 'ok' : 'bad') : ''}`}>
          <h2>
            {accepted.length ? 'Na correctie' : 'Controle huidige PIM-data'}{' '}
            {accepted.length === 0 && proposals.length > 0 && <span className="muted small">(nog geen voorstellen geaccepteerd)</span>}
          </h2>
          <ul>
            {re.groups.map((g) => (
              <li key={g.model}>
                <strong>{g.model}</strong> <span className="muted">({g.count} items)</span>:{' '}
                {g.issues.length === 0 ? <span className="okText">{accepted.length ? 'geen conflict meer' : 'geen PIM-conflict gevonden'}</span> : <span className="badText">{g.issues.join('; ')}</span>}
              </li>
            ))}
            {re.removed > 0 && <li>{re.removed} item(s) uit het Model gehaald (Model leeg).</li>}
            {re.external.map((e) => (
              <li key={e} className="muted">
                Niet via PIM op te lossen: {e}
              </li>
            ))}
          </ul>
        </div>
      )}

      {a.match.rows.length > 0 && (
        <CloudsuiteSend
          payloads={payloads}
          recheckOk={re.ok}
          n8n={n8n}
          onOpenSettings={onOpenSettings}
          sent={modelState?.cloudsuite}
          onSent={(key, rec) => onUpdate((ms) => ({ ...ms, cloudsuite: { ...ms.cloudsuite, [key]: rec } }))}
        />
      )}
    </section>
  );
}
