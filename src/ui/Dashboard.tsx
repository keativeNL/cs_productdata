import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { AnalyzeContext } from '../analyze/detectors';
import { COL } from '../columns';
import { buildAnalysisExport, buildPimExport, type ExportOptions, today } from '../fix/buildExport';
import type { Proposal } from '../fix/rules';
import type { ActieBij, Analysis, ErrorKind } from '../types';
import { downloadFiles } from './download';
import { ActieBadge, nl } from './format';
import { type Status, STATUSES, collectExport } from './state';

const KINDS: ErrorKind[] = ['Group_by', 'Naam', 'Overrule', 'Attribuut', 'Producten', 'Onbekend'];
const ACTIES: ActieBij[] = ['PIM-data', 'Integratie', 'Cloudsuite', 'Productfeed', 'Controleren'];

type SortKey = 'variant' | 'model' | 'kinds' | 'actie' | 'shared' | 'items' | 'missing' | 'status';

interface Props {
  ctx: AnalyzeContext;
  analyses: Analysis[];
  proposals: Map<string, Proposal[]>;
  statuses: Map<string, Status>;
  exportOptions: ExportOptions;
  onOpen: (key: string) => void;
  onMarkExported: (keys: string[]) => void;
}

export function Dashboard({ ctx, analyses, proposals, statuses, exportOptions, onOpen, onMarkExported }: Props) {
  const [kind, setKind] = useState<ErrorKind | ''>('');
  const [actie, setActie] = useState<ActieBij | ''>('');
  const [status, setStatus] = useState<Status | ''>('');
  const [onlyShared, setOnlyShared] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'variant', dir: 1 });

  const kpi = useMemo(() => {
    const kinds = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<ErrorKind, number>;
    const acties = Object.fromEntries(ACTIES.map((k) => [k, 0])) as Record<ActieBij, number>;
    let shared = 0;
    for (const a of analyses) {
      a.errorKinds.forEach((k) => kinds[k]++);
      a.actieBij.forEach((k) => acties[k]++);
      if (a.shared.level) shared++;
    }
    return { kinds, acties, shared };
  }, [analyses]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const idCol = ctx.src.colIndex[COL.id];
    const filtered = analyses.filter((a) => {
      if (kind && !a.errorKinds.includes(kind)) return false;
      if (actie && !a.actieBij.includes(actie)) return false;
      if (status && statuses.get(a.key) !== status) return false;
      if (onlyShared && !a.shared.level) return false;
      if (needle) {
        const hay = [a.entry.variant, a.match.model ?? ''].join(' ').toLowerCase();
        if (!hay.includes(needle)) {
          const ids = a.match.rows.map((r) => ctx.src.rows[r][idCol]?.toLowerCase() ?? '');
          if (!ids.some((id) => id.includes(needle)) && !a.missing.some((m) => m.key.toLowerCase().includes(needle))) return false;
        }
      }
      return true;
    });
    const val = (a: Analysis): string | number => {
      switch (sort.key) {
        case 'variant':
          return a.entry.variant.toLowerCase();
        case 'model':
          return (a.match.model ?? '').toLowerCase();
        case 'kinds':
          return a.errorKinds.join(',');
        case 'actie':
          return a.actieBij.join(',');
        case 'shared':
          return a.shared.level ?? '';
        case 'items':
          return a.match.rows.length;
        case 'missing':
          return a.missing.length;
        case 'status':
          return STATUSES.indexOf(statuses.get(a.key)!);
      }
    };
    return [...filtered].sort((x, y) => {
      const a = val(x);
      const b = val(y);
      return (a < b ? -1 : a > b ? 1 : 0) * sort.dir;
    });
  }, [analyses, kind, actie, status, onlyShared, q, sort, statuses, ctx]);

  const parent = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: () => 40, overscan: 12 });

  const acceptedKeys = analyses.filter((a) => (proposals.get(a.key) ?? []).some((p) => p.status === 'geaccepteerd'));

  const exportBulk = () => {
    const items = acceptedKeys.map((a) => ({ analysis: a, proposals: proposals.get(a.key)! }));
    const { rows: r, corrected, changes } = collectExport(ctx, items);
    downloadFiles(buildPimExport(ctx.src, 'bulk', r, corrected, changes, exportOptions));
    onMarkExported(acceptedKeys.map((a) => a.key));
  };

  const header = (key: SortKey, label: string) => (
    <div
      className={`th sortable ${sort.key === key ? 'sorted' : ''}`}
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }))}
    >
      {label} {sort.key === key ? (sort.dir === 1 ? '▲' : '▼') : ''}
    </div>
  );

  const tile = (label: string, n: number, active: boolean, onClick: () => void, cls = '') => (
    <button className={`tile ${cls} ${active ? 'active' : ''}`} onClick={onClick} disabled={n === 0 && !active}>
      <span className="n">{nl(n)}</span>
      <span className="l">{label}</span>
    </button>
  );

  return (
    <section className="page dashboard">
      <div className="page-head">
        <h1>Dashboard</h1>
        <div className="actions">
          <button className="primary" disabled={!acceptedKeys.length} onClick={exportBulk}>
            Alle geaccepteerde correcties exporteren ({acceptedKeys.length})
          </button>
          <button
            onClick={() =>
              downloadFiles([buildAnalysisExport(analyses.map((a) => ({ analysis: a, status: statuses.get(a.key)! })), today())])
            }
          >
            Analyse exporteren
          </button>
        </div>
      </div>

      <div className="tiles">
        {tile('Foutmeldingen', analyses.length, !kind && !actie && !onlyShared, () => (setKind(''), setActie(''), setOnlyShared(false)), 'total')}
        {tile('Gedeelde Models', kpi.shared, onlyShared, () => setOnlyShared((v) => !v), 'shared')}
        {KINDS.filter((k) => kpi.kinds[k] > 0).map((k) => (
          <span key={k}>{tile(k, kpi.kinds[k], kind === k, () => setKind(kind === k ? '' : k))}</span>
        ))}
      </div>
      <div className="tiles small">
        {ACTIES.map((k) => (
          <span key={k}>{tile(`Actie bij ${k}`, kpi.acties[k], actie === k, () => setActie(actie === k ? '' : k), `actie-${k.replace(/[^a-z]/gi, '')}`)}</span>
        ))}
      </div>

      <div className="filters">
        <input type="search" placeholder="Zoek op variant, Model of item-ID…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={kind} onChange={(e) => setKind(e.target.value as ErrorKind | '')}>
          <option value="">Alle foutsoorten</option>
          {KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select value={actie} onChange={(e) => setActie(e.target.value as ActieBij | '')}>
          <option value="">Actie bij: alle</option>
          {ACTIES.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
          <option value="">Alle statussen</option>
          {STATUSES.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={onlyShared} onChange={(e) => setOnlyShared(e.target.checked)} /> alleen gedeelde Models
        </label>
        <span className="muted">{nl(rows.length)} van {nl(analyses.length)}</span>
      </div>

      <div className="vtable">
        <div className="tr thead">
          {header('variant', 'Variant (foutlog)')}
          {header('model', 'Model (PIM)')}
          {header('kinds', 'Foutsoort(en)')}
          {header('actie', 'Actie bij')}
          {header('shared', 'Gedeeld Model?')}
          {header('items', '# items')}
          {header('missing', '# ontbr. producten')}
          {header('status', 'Status')}
        </div>
        <div ref={parent} className="vbody">
          <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
            {virt.getVirtualItems().map((vi) => {
              const a = rows[vi.index];
              const st = statuses.get(a.key)!;
              return (
                <div
                  key={a.key}
                  className="tr row"
                  style={{ position: 'absolute', top: 0, transform: `translateY(${vi.start}px)`, height: vi.size }}
                  onClick={() => onOpen(a.key)}
                >
                  <div className="td">
                    <span className="variant">{a.entry.variant}</span>
                  </div>
                  <div className="td" title={a.match.model}>
                    {a.match.model !== undefined ? (
                      <span className={a.match.model !== a.entry.variant ? 'deviantText' : ''}>{a.match.model}</span>
                    ) : (
                      <span className="badge ernst-fout">niet in export</span>
                    )}
                  </div>
                  <div className="td">{a.errorKinds.join(', ')}</div>
                  <div className="td">
                    {a.actieBij.map((x) => (
                      <ActieBadge key={x} a={x} />
                    ))}
                  </div>
                  <div className="td">{a.shared.level && <span className={`badge shared-${a.shared.level}`}>{a.shared.level}</span>}</div>
                  <div className="td num">{a.match.rows.length}</div>
                  <div className="td num">{a.missing.length || ''}</div>
                  <div className="td">
                    <span className={`badge status-${st.replace(/[^a-z]/gi, '')}`}>{st}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
