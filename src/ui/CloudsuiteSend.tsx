import { useEffect, useMemo, useState } from 'react';
import { type N8nSettings, type SendResult, sendVariant, settingsProblems } from '../cloudsuite/client';
import { type VariantPayload, validateBody } from '../cloudsuite/payload';
import { StepLink } from './format';
import type { SentRecord } from './state';

interface Props {
  payloads: VariantPayload[];
  /** Hercontrole nog niet schoon: extra waarschuwing tonen. */
  recheckOk: boolean;
  n8n: N8nSettings;
  onOpenSettings: () => void;
  sent: Record<string, SentRecord> | undefined;
  onSent: (key: string, rec: SentRecord) => void;
}

export function CloudsuiteSend({ payloads, recheckOk, n8n, onOpenSettings, sent, onSent }: Props) {
  const problems = settingsProblems(n8n);
  return (
    <div className="card cloudsuite">
      <h2>Naar Cloudsuite sturen</h2>
      <p className="muted small">
        Stuurt de JSON hieronder vanuit deze browser naar de n8n-webhook voor Cloudsuite <strong>productie</strong>, die de
        variant in Cloudsuite zet. Bestaat de variant nog niet, dan wordt hij aangemaakt. Producten in deze call worden uit
        hun huidige variant gehaald. Pas daarna ook de PIM aan (export hierboven), anders zet de volgende integratierun de
        oude waarden terug.
      </p>
      <p className="badText small">Let op: dit wijzigt de live webshop.</p>
      {problems.length > 0 && (
        <p className="warnText small">
          {problems.join(' ')}{' '}
          <button className="link" onClick={onOpenSettings}>
            Naar Instellingen
          </button>
        </p>
      )}
      {!recheckOk && (
        <p className="badText small">De hercontrole meldt nog problemen. Accepteer eerst de voorstellen of controleer de body goed.</p>
      )}
      {payloads.length === 0 && <p className="muted">Geen variant om te sturen (geen items met een Model).</p>}
      {payloads.map((p) => (
        <PayloadCard
          key={p.key}
          payload={p}
          n8n={n8n}
          ready={problems.length === 0}
          last={sent?.[p.key]}
          onSent={(rec) => onSent(p.key, rec)}
        />
      ))}
    </div>
  );
}

function PayloadCard({
  payload: p,
  n8n,
  ready,
  last,
  onSent,
}: {
  payload: VariantPayload;
  n8n: N8nSettings;
  ready: boolean;
  last: SentRecord | undefined;
  onSent: (rec: SentRecord) => void;
}) {
  const initial = useMemo(() => JSON.stringify(p.body, null, 2), [p.body]);
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setText(initial), [initial]);

  const parsed = useMemo(() => {
    try {
      return validateBody(JSON.parse(text));
    } catch (e) {
      return { errors: [`Geen geldige JSON: ${(e as Error).message}`] };
    }
  }, [text]);
  const edited = text !== initial;
  const blocking = [...(edited ? [] : p.errors), ...parsed.errors];

  const send = async () => {
    if (!parsed.body) return;
    const b = parsed.body;
    const msg =
      `Variant "${b.key}" met ${b.products?.length ?? 0} product(en) naar Cloudsuite PRODUCTIE sturen?\n\nDit wijzigt de live webshop.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await sendVariant(n8n, b);
      setResult(r);
      onSent({ env: 'productie', at: new Date().toISOString(), status: r.status, ok: r.ok });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="payload">
      <h3>
        Variant <code>{p.key}</code> · {p.body.products.length} product(en)
        {last && (
          <span className={`small ${last.ok ? 'okText' : 'badText'}`}>
            {' '}
            · laatst verstuurd naar {last.env} op {new Date(last.at).toLocaleString('nl-NL')}: HTTP {last.status}
          </span>
        )}
      </h3>
      {p.excluded.length > 0 && (
        <details>
          <summary>{p.excluded.length} item(s) niet meegestuurd</summary>
          <ul className="small">
            {p.excluded.map((x) => (
              <li key={x.id}>
                <code>{x.id.startsWith('rij ') ? x.id : <StepLink id={x.id} />}</code>: {x.reden}
              </li>
            ))}
          </ul>
        </details>
      )}
      {p.warnings.length > 0 && (
        <ul className="small warnText">
          {p.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <label className="small muted">
        Body (aanpasbaar){' '}
        {edited && (
          <button className="link" onClick={() => setText(initial)}>
            herstel voorstel
          </button>
        )}
      </label>
      <textarea className="json" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(24, text.split('\n').length + 1)} />
      {blocking.length > 0 && (
        <ul className="small badText">
          {blocking.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="row">
        <button className="primary" disabled={busy || !ready || blocking.length > 0} onClick={send}>
          {busy ? 'Versturen…' : '⚡Naar Cloudsuite productie sturen'}
        </button>
      </div>
      {error && <p className="badText">Fout: {error}</p>}
      {result && (
        <div className={result.ok ? 'okText' : 'badText'}>
          <p>
            {result.alleenN8n ? (
              <>n8n heeft het bericht ontvangen (HTTP {result.status}). Of Cloudsuite het accepteerde, zie je in n8n.</>
            ) : (
              <>
                Cloudsuite antwoordde (via n8n) HTTP {result.status} {result.ok ? '(geaccepteerd)' : '(afgekeurd)'} voor variant{' '}
                <code>{p.key}</code>
              </>
            )}
          </p>
          <pre className="json">{typeof result.response === 'string' ? result.response : JSON.stringify(result.response, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}
