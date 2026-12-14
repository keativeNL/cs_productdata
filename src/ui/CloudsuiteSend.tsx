import { useEffect, useMemo, useState } from 'react';
import { type ProxyStatus, type SendResult, fetchProxyStatus, sendVariant } from '../cloudsuite/client';
import { type CloudsuiteEnv, type VariantPayload, validateBody } from '../cloudsuite/payload';
import type { SentRecord } from './state';

interface Props {
  payloads: VariantPayload[];
  /** Hercontrole nog niet schoon: extra waarschuwing tonen. */
  recheckOk: boolean;
  sent: Record<string, SentRecord> | undefined;
  onSent: (key: string, rec: SentRecord) => void;
}

export function CloudsuiteSend({ payloads, recheckOk, sent, onSent }: Props) {
  const [env, setEnv] = useState<CloudsuiteEnv>('test');
  const [status, setStatus] = useState<ProxyStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    fetchProxyStatus().then(setStatus, (e: Error) => setStatusError(e.message));
  }, []);

  return (
    <div className="card cloudsuite">
      <h2>Naar Cloudsuite sturen</h2>
      <p className="muted small">
        Stuurt de gecorrigeerde variant rechtstreeks naar de Cloudsuite Product Variant API (
        <code>PUT /api/origin/{status?.origin ?? 'wiltec'}/productvariant/&#123;key&#125;/</code>). Bestaat de variant nog niet,
        dan maakt Cloudsuite hem aan. Producten in deze call worden uit hun huidige variant gehaald. Pas daarna ook de PIM aan
        (export hierboven), anders zet de volgende integratierun de oude waarden terug.
      </p>
      {statusError && <p className="badText">{statusError}</p>}
      <div className="row">
        <label>
          Omgeving:{' '}
          <select value={env} onChange={(e) => setEnv(e.target.value as CloudsuiteEnv)}>
            <option value="test">Test{status && !status.omgevingen.test ? ' (niet ingesteld)' : ''}</option>
            <option value="productie">Productie{status && !status.omgevingen.productie ? ' (niet ingesteld)' : ''}</option>
          </select>
        </label>
        {status?.via?.[env] && <span className="muted small">via {status.via[env] === 'n8n' ? 'n8n' : 'rechtstreeks'}</span>}
        {env === 'productie' && <span className="badText"> Let op: wijzigt de live webshop.</span>}
      </div>
      {!recheckOk && (
        <p className="badText small">De hercontrole meldt nog problemen. Accepteer eerst de voorstellen of controleer de body goed.</p>
      )}
      {payloads.length === 0 && <p className="muted">Geen variant om te sturen (geen items met een Model).</p>}
      {payloads.map((p) => (
        <PayloadCard
          key={p.key}
          payload={p}
          env={env}
          envReady={!!status?.omgevingen[env]}
          last={sent?.[p.key]}
          onSent={(rec) => onSent(p.key, rec)}
        />
      ))}
    </div>
  );
}

function PayloadCard({
  payload: p,
  env,
  envReady,
  last,
  onSent,
}: {
  payload: VariantPayload;
  env: CloudsuiteEnv;
  envReady: boolean;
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
      `Variant "${b.key}" met ${b.products?.length ?? 0} product(en) naar Cloudsuite ${env.toUpperCase()} sturen?` +
      (env === 'productie' ? '\n\nDit wijzigt de live webshop.' : '');
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await sendVariant(env, b);
      setResult(r);
      onSent({ env, at: new Date().toISOString(), status: r.status, ok: r.ok });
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
                <code>{x.id}</code>: {x.reden}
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
        <button className="primary" disabled={busy || !envReady || blocking.length > 0} onClick={send}>
          {busy ? 'Versturen…' : `Naar Cloudsuite ${env} sturen`}
        </button>
        {!envReady && <span className="muted small"> Omgeving "{env}" is niet ingesteld in Netlify.</span>}
      </div>
      {error && <p className="badText">Fout: {error}</p>}
      {result && (
        <div className={result.ok ? 'okText' : 'badText'}>
          <p>
            Cloudsuite antwoordde{result.via === 'n8n' ? ' (via n8n)' : ''} HTTP {result.status} {result.ok ? '(geaccepteerd)' : '(afgekeurd)'} op <code>{result.path}</code>
          </p>
          <pre className="json">{typeof result.response === 'string' ? result.response : JSON.stringify(result.response, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}
