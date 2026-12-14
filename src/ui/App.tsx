import { useCallback, useMemo, useState } from 'react';
import { analyzeAll, buildContext } from '../analyze/detectors';
import { DEFAULT_N8N_SETTINGS, type N8nSettings } from '../cloudsuite/client';
import { DEFAULT_ATTRIBUTE_MAP } from '../fix/attributeMap';
import { DEFAULT_EXPORT_OPTIONS, type ExportOptions } from '../fix/buildExport';
import { type Proposal, buildProposals } from '../fix/rules';
import type { ErrorLogResult } from '../parse/errorLog';
import type { AttributeMap, SourceData } from '../types';
import { Dashboard } from './Dashboard';
import { ErrorDetail } from './ErrorDetail';
import { Settings } from './Settings';
import { Upload } from './Upload';
import { type ModelState, type ModelStates, statusOf } from './state';
import { useStored } from './storage';

type View = 'upload' | 'dashboard' | 'settings';

export function App() {
  const [view, setView] = useState<View>('upload');
  const [selected, setSelected] = useState<string | null>(null);
  const [src, setSrc] = useState<SourceData | null>(null);
  const [log, setLog] = useState<ErrorLogResult | null>(null);
  const [attributeMap, setAttributeMap] = useStored<AttributeMap>('vf.attributeMap', DEFAULT_ATTRIBUTE_MAP);
  const [exportOptions, setExportOptions] = useStored<ExportOptions>('vf.exportOptions', DEFAULT_EXPORT_OPTIONS, true);
  const [modelStates, setModelStates] = useStored<ModelStates>('vf.modelState', {});
  const [n8n, setN8n] = useStored<N8nSettings>('vf.n8n', DEFAULT_N8N_SETTINGS, true);

  const ctx = useMemo(() => (src && log ? buildContext(src, log.entries, attributeMap) : null), [src, log, attributeMap]);
  const analyses = useMemo(() => (ctx && log ? analyzeAll(ctx, log.entries) : []), [ctx, log]);
  const proposals = useMemo(() => {
    const m = new Map<string, Proposal[]>();
    if (!ctx) return m;
    for (const a of analyses) {
      const ms = modelStates[a.key];
      m.set(a.key, buildProposals(ctx, a, ms?.decisions, { d2bMode: ms?.d2bMode ?? 'leeg' }));
    }
    return m;
  }, [ctx, analyses, modelStates]);
  const statuses = useMemo(() => {
    const m = new Map<string, ReturnType<typeof statusOf>>();
    for (const a of analyses) m.set(a.key, statusOf(modelStates[a.key], proposals.get(a.key) ?? []));
    return m;
  }, [analyses, modelStates, proposals]);

  const updateModel = useCallback(
    (key: string, fn: (ms: ModelState) => ModelState) =>
      setModelStates((prev) => ({ ...prev, [key]: fn(prev[key] ?? { decisions: {} }) })),
    [setModelStates],
  );

  const ready = !!ctx;
  const current = selected ? analyses.find((a) => a.key === selected) : undefined;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">Variant Fixer</div>
        <nav>
          <button className={view === 'upload' && !current ? 'active' : ''} onClick={() => (setSelected(null), setView('upload'))}>
            1. Bestanden
          </button>
          <button
            className={view === 'dashboard' && !current ? 'active' : ''}
            disabled={!ready}
            onClick={() => (setSelected(null), setView('dashboard'))}
          >
            2. Dashboard
          </button>
          <button className={view === 'settings' && !current ? 'active' : ''} onClick={() => (setSelected(null), setView('settings'))}>
            Instellingen
          </button>
        </nav>
        <div className="privacy" title="Alleen een variant die je zelf naar Cloudsuite stuurt, gaat naar n8n.">Data blijft in deze browser</div>
      </header>
      <main>
        {current && ctx ? (
          <ErrorDetail
            ctx={ctx}
            analysis={current}
            proposals={proposals.get(current.key) ?? []}
            modelState={modelStates[current.key]}
            exportOptions={exportOptions}
            n8n={n8n}
            onOpenSettings={() => (setSelected(null), setView('settings'))}
            onUpdate={(fn) => updateModel(current.key, fn)}
            onBack={() => setSelected(null)}
          />
        ) : view === 'upload' ? (
          <Upload
            src={src}
            log={log}
            analyses={analyses}
            onSource={setSrc}
            onLog={setLog}
            onContinue={() => setView('dashboard')}
          />
        ) : view === 'dashboard' && ctx ? (
          <Dashboard
            ctx={ctx}
            analyses={analyses}
            proposals={proposals}
            statuses={statuses}
            exportOptions={exportOptions}
            onOpen={setSelected}
            onMarkExported={(keys) =>
              setModelStates((prev) => {
                const next = { ...prev };
                for (const k of keys) next[k] = { ...(next[k] ?? { decisions: {} }), exported: true };
                return next;
              })
            }
          />
        ) : (
          <Settings
            ctx={ctx}
            attributeMap={attributeMap}
            onAttributeMap={setAttributeMap}
            exportOptions={exportOptions}
            onExportOptions={setExportOptions}
            n8n={n8n}
            onN8n={setN8n}
            onClearStatus={() => setModelStates({})}
          />
        )}
      </main>
    </div>
  );
}
