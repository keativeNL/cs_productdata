import type { ActieBij, Ernst } from '../types';

/** Maak witruimte en regeleinden zichtbaar. */
export function Show({ v }: { v: string }) {
  if (v === '') return <span className="muted">(leeg)</span>;
  if (v === v.trim() && !/[\r\n\t]/.test(v)) return <>{v}</>;
  const parts = v.split(/(\r\n|\n|\r|\t|^ +| +$)/).filter((p) => p !== '');
  return (
    <span className="ws-issue" title="Bevat witruimte of regeleinden">
      {parts.map((p, i) =>
        /^(\r\n|\n|\r)$/.test(p) ? (
          <span key={i} className="ws">⏎</span>
        ) : p === '\t' ? (
          <span key={i} className="ws">⇥</span>
        ) : /^ +$/.test(p) ? (
          <span key={i} className="ws">{'·'.repeat(p.length)}</span>
        ) : (
          p
        ),
      )}
    </span>
  );
}

export const ActieBadge = ({ a }: { a: ActieBij }) => <span className={`badge actie-${a.replace(/[^a-z]/gi, '')}`}>{a}</span>;
export const ErnstBadge = ({ e }: { e: Ernst }) => <span className={`badge ernst-${e}`}>{e}</span>;

export const nl = (n: number) => n.toLocaleString('nl-NL');

/** Link naar het item in STEP (Stibo MDM web-UI). Het item-ID komt na selection=. */
export const stepUrl = (id: string) =>
  `https://wiltec-prod.mdm.stibosystems.com/webui/wui_WiltecPortal#contextID=nl-NL&workspaceID=Main&selection=${encodeURIComponent(
    id.trim(),
  )}&nodeType=product&selectedTab=576616238.0`;

/** Item-ID als link naar STEP (opent in een nieuw tabblad). */
export function StepLink({ id }: { id: string }) {
  if (!id.trim()) return <Show v={id} />;
  return (
    <a href={stepUrl(id)} target="_blank" rel="noopener noreferrer" title="Openen in STEP" onClick={(e) => e.stopPropagation()}>
      {id}
    </a>
  );
}
