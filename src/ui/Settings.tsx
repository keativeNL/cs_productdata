import { useMemo, useState } from 'react';
import type { AnalyzeContext } from '../analyze/detectors';
import { DEFAULT_ATTRIBUTE_MAP } from '../fix/attributeMap';
import type { ExportOptions } from '../fix/buildExport';
import type { ActieBij, AttributeMap } from '../types';
import { nl } from './format';

interface Props {
  ctx: AnalyzeContext | null;
  attributeMap: AttributeMap;
  onAttributeMap: (m: AttributeMap) => void;
  exportOptions: ExportOptions;
  onExportOptions: (o: ExportOptions) => void;
  onClearStatus: () => void;
}

const ACTIES: ActieBij[] = ['PIM-data', 'Cloudsuite', 'Controleren', 'Integratie', 'Productfeed'];

export function Settings({ ctx, attributeMap, onAttributeMap, exportOptions, onExportOptions, onClearStatus }: Props) {
  const [newKey, setNewKey] = useState('');
  const [keyFilter, setKeyFilter] = useState('');
  const entries = Object.entries(attributeMap);
  const update = (key: string, patch: Partial<AttributeMap[string]>) =>
    onAttributeMap({ ...attributeMap, [key]: { ...attributeMap[key], ...patch } });
  const remove = (key: string) => {
    const next = { ...attributeMap };
    delete next[key];
    onAttributeMap(next);
  };

  const working = useMemo(() => {
    if (!ctx) return [];
    return [...ctx.working.counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [ctx]);
  const shownWorking = working.filter(([k]) => k.toLowerCase().includes(keyFilter.toLowerCase()));

  const opt = (k: keyof ExportOptions, label: string, hint: string) => (
    <label className="check block">
      <input type="checkbox" checked={exportOptions[k]} onChange={(e) => onExportOptions({ ...exportOptions, [k]: e.target.checked })} />
      <span>
        {label}
        <br />
        <span className="muted small">{hint}</span>
      </span>
    </label>
  );

  return (
    <section className="page settings">
      <h1>Instellingen</h1>

      <div className="card">
        <div className="card-head">
          <h2>Attribuut-mapping</h2>
          <span className="spacer" />
          <button onClick={() => confirm('Mapping terugzetten naar de standaardinhoud?') && onAttributeMap(DEFAULT_ATTRIBUTE_MAP)}>
            Standaard herstellen
          </button>
          <button
            onClick={() => {
              const blob = new Blob([JSON.stringify(attributeMap, null, 2)], { type: 'application/json' });
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = 'attributeMap.json';
              a.click();
            }}
          >
            Exporteren (JSON)
          </button>
          <label className="button">
            Importeren (JSON)
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  onAttributeMap(JSON.parse(await f.text()) as AttributeMap);
                } catch (err) {
                  alert(`Ongeldige JSON: ${(err as Error).message}`);
                }
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <p className="muted small">
          Niet-gevonden attribute-keys (D5) worden eerst hier opgezocht. Laat "Vervangen door" leeg als er geen vervanging is
          (bijv. het attribuut bestaat niet in Cloudsuite). Wordt bewaard in deze browser.
        </p>
        <table className="items">
          <thead>
            <tr>
              <th>Foute key</th>
              <th>Vervangen door</th>
              <th>Reden</th>
              <th>Actie bij (zonder vervanging)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {entries.map(([k, v]) => (
              <tr key={k}>
                <td className="mono">{k}</td>
                <td>
                  <input value={v.fix ?? ''} onChange={(e) => update(k, { fix: e.target.value || null })} />
                </td>
                <td>
                  <input className="wide" value={v.reden} onChange={(e) => update(k, { reden: e.target.value })} />
                </td>
                <td>
                  <select value={v.actieBij ?? ''} onChange={(e) => update(k, { actieBij: (e.target.value || undefined) as ActieBij })}>
                    <option value="">(automatisch)</option>
                    {ACTIES.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <button className="link" onClick={() => remove(k)}>
                    verwijderen
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              <td>
                <input placeholder="nieuwe foute key" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
              </td>
              <td colSpan={4}>
                <button
                  disabled={!newKey.trim() || newKey.trim() in attributeMap}
                  onClick={() => {
                    onAttributeMap({ ...attributeMap, [newKey.trim()]: { fix: null, reden: '' } });
                    setNewKey('');
                  }}
                >
                  Toevoegen
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Exportopties</h2>
        {opt('onlyChangedColumns', 'Alleen gewijzigde kolommen exporteren', '<ID> + de gewijzigde kolommen, alleen gewijzigde rijen. Voor als de STEP-import geen ongewijzigde kolommen accepteert.')}
        {opt('changesAsSeparateFile', 'Wijzigingen als apart bestand', 'In plaats van een tweede tabblad, voor als de STEP-import geen tweede tabblad accepteert.')}
        {opt('alsoCsv', 'Ook als CSV exporteren', 'Scheidingsteken ;, UTF-8 met BOM, alle velden tussen aanhalingstekens (gelijk aan het bronformaat).')}
      </div>

      <div className="card">
        <h2>Werkende keys</h2>
        <p className="muted small">
          Attribute-keys die voorkomen in Models die níet in de foutlog staan. Worden gebruikt voor suggesties bij onbekende keys.
        </p>
        {!ctx ? (
          <p className="muted">Upload eerst de PIM-export en de foutlog.</p>
        ) : (
          <>
            <input type="search" placeholder="Filter…" value={keyFilter} onChange={(e) => setKeyFilter(e.target.value)} />
            <span className="muted small"> {nl(working.length)} keys</span>
            <div className="keylist">
              {shownWorking.slice(0, 1000).map(([k, n]) => (
                <span key={k} className="key" title={`${n} Model(s)`}>
                  {k} <span className="muted">{n}</span>
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h2>Opgeslagen status</h2>
        <p className="muted small">
          De beslissingen en status per Model worden in deze browser bewaard (geen productdata). Leeg maken zet alles terug op
          "open".
        </p>
        <button onClick={() => confirm('Alle opgeslagen beslissingen en statussen wissen?') && onClearStatus()}>Status wissen</button>
      </div>
    </section>
  );
}
