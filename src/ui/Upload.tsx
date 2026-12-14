import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { COL } from '../columns';
import { type ErrorLogResult, parseErrorLog, sheetRowsToLogText } from '../parse/errorLog';
import { decodeText } from '../parse/encoding';
import type { Analysis, SourceData } from '../types';
import { nl } from './format';
import type { WorkerOut } from './parse.worker';

interface Props {
  src: SourceData | null;
  log: ErrorLogResult | null;
  analyses: Analysis[];
  onSource: (s: SourceData) => void;
  onLog: (l: ErrorLogResult) => void;
  onContinue: () => void;
}

function DropZone(props: { label: string; hint: string; accept: string; onFile: (f: File) => void; done?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`dropzone ${over ? 'over' : ''} ${props.done ? 'done' : ''}`}
      onClick={() => input.current?.click()}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) props.onFile(f);
      }}
    >
      <strong>{props.label}</strong>
      <span className="muted">{props.hint}</span>
      <input
        ref={input}
        type="file"
        accept={props.accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) props.onFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function Upload({ src, log, analyses, onSource, onLog, onContinue }: Props) {
  const [srcBusy, setSrcBusy] = useState<string | null>(null);
  const [srcError, setSrcError] = useState<string | null>(null);
  const [logText, setLogText] = useState('');
  const [logError, setLogError] = useState<string | null>(null);

  const loadSource = (file: File) => {
    setSrcError(null);
    setSrcBusy('Starten…');
    const w = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<WorkerOut>) => {
      const m = ev.data;
      if (m.type === 'progress') setSrcBusy(m.message);
      else {
        if (m.type === 'done') onSource(m.data);
        else setSrcError(m.message);
        setSrcBusy(null);
        w.terminate();
      }
    };
    w.onerror = (e) => {
      setSrcError(e.message || 'Fout in de parser');
      setSrcBusy(null);
      w.terminate();
    };
    w.postMessage({ file });
  };

  const applyLog = (text: string) => {
    setLogError(null);
    const r = parseErrorLog(text);
    if (!r.entries.length) {
      setLogError('Geen foutregels gevonden. Verwacht per regel: Variant<TAB>Oorzaak (JSON).');
      return;
    }
    onLog(r);
  };

  const loadLogFile = async (file: File) => {
    try {
      if (/\.xlsx?$/i.test(file.name)) {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false });
        const text = sheetRowsToLogText(rows);
        setLogText(text);
        applyLog(text);
      } else {
        const { text } = decodeText(await file.arrayBuffer());
        setLogText(text);
        applyLog(text);
      }
    } catch (e) {
      setLogError((e as Error).message);
    }
  };

  const summary = useMemo(() => {
    if (!src) return null;
    const mi = src.colIndex[COL.model];
    const models = new Set<string>();
    for (const r of src.rows) if ((r[mi] ?? '').trim()) models.add(r[mi]);
    return { rows: src.rows.length, models: models.size };
  }, [src]);

  const matched = analyses.filter((a) => a.match.kind !== 'none').length;

  return (
    <section className="page upload">
      <h1>Bestanden</h1>
      <p className="lead">
        Upload de PIM-export en de foutlog van de Cloudsuite-variantintegratie. Alles wordt in deze browser verwerkt; er gaat
        geen data naar een server.
      </p>
      <div className="upload-grid">
        <div className="card">
          <h2>PIM-export</h2>
          <DropZone
            label="Sleep CS_Varianten-*.csv hierheen"
            hint="of klik om te kiezen (.csv of .txt met ;)"
            accept=".csv,.txt,text/csv,text/plain"
            onFile={loadSource}
            done={!!src}
          />
          {srcBusy && (
            <div className="progress">
              <span className="spinner" /> {srcBusy}
            </div>
          )}
          {srcError && <div className="error">{srcError}</div>}
          {src && summary && (
            <dl className="facts">
              <dt>Bestand</dt>
              <dd>{src.fileName}</dd>
              <dt>Exportdatum</dt>
              <dd>{src.exportDate ?? <span className="muted">niet in bestandsnaam</span>}</dd>
              <dt>Rijen</dt>
              <dd>{nl(summary.rows)}</dd>
              <dt>Models</dt>
              <dd>{nl(summary.models)}</dd>
              {Object.entries(src.extraCols).map(([k, h]) => (
                <span key={k} style={{ display: 'contents' }}>
                  <dt>Extra kolom</dt>
                  <dd>
                    {h} <span className="muted">({k === 'parent' ? 'bovenliggend product' : k === 'erp' ? 'Artikelnummer ERP' : 'klantnummer'})</span>
                  </dd>
                </span>
              ))}
            </dl>
          )}
          {src?.warnings.map((w) => (
            <div key={w} className="warning">
              {w}
            </div>
          ))}
        </div>

        <div className="card">
          <h2>Foutlog</h2>
          <DropZone
            label="Sleep de foutlog hierheen"
            hint=".txt (ook uit Kladblok), .csv of .xlsx"
            accept=".txt,.log,.csv,.tsv,.xlsx,.xls,text/plain"
            onFile={loadLogFile}
            done={!!log}
          />
          <textarea
            placeholder={'Of plak hier de log:\nVariant\tOorzaak\n10082\t{"group_by":[…]}'}
            value={logText}
            onChange={(e) => setLogText(e.target.value)}
            rows={6}
          />
          <button onClick={() => applyLog(logText)} disabled={!logText.trim()}>
            Log inlezen
          </button>
          {logError && <div className="error">{logError}</div>}
          {log && (
            <dl className="facts">
              <dt>Foutmeldingen</dt>
              <dd>{nl(log.entries.length)}</dd>
              <dt>Encoding hersteld</dt>
              <dd>{log.entries.filter((e) => e.encodingFixed).length}</dd>
              {log.skipped.length > 0 && (
                <>
                  <dt>Overgeslagen regels</dt>
                  <dd title={log.skipped.map((s) => `${s.line}: ${s.text}`).join('\n')}>{log.skipped.length}</dd>
                </>
              )}
            </dl>
          )}
        </div>
      </div>

      {src && log && (
        <div className="card summary">
          <div>
            <strong>{nl(analyses.length)}</strong> foutmeldingen, <strong>{nl(matched)}</strong> gekoppeld aan de export,{' '}
            <strong>{nl(analyses.length - matched)}</strong> niet gekoppeld.
          </div>
          <button className="primary" onClick={onContinue}>
            Naar dashboard →
          </button>
        </div>
      )}
    </section>
  );
}
