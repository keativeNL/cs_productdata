/**
 * Server-side proxy naar de Cloudsuite Product Variant API (draait als Netlify Function).
 * De API-sleutel staat alleen in de omgevingsvariabelen van Netlify en komt nooit in de browser.
 *
 * Twee manieren, per omgeving (TEST / PROD). n8n heeft voorrang als die is ingesteld.
 *
 * Via n8n (de Cloudsuite-sleutel staat dan alleen in n8n). De function POST de variant-JSON (de API-body) ongewijzigd:
 *   N8N_PROD_WEBHOOK      standaard DEFAULT_PROD_WEBHOOK hieronder
 *   N8N_TEST_WEBHOOK      optioneel
 *   N8N_WEBHOOK_SECRET    optioneel; de waarde van de auth-header die de n8n-webhook verwacht
 *   N8N_WEBHOOK_AUTH_HEADER  naam van die header (standaard X-Variant-Fixer-Key; bij Basic Auth of JWT: Authorization)
 *
 * Rechtstreeks naar Cloudsuite:
 *   CLOUDSUITE_TEST_URL   basis-URL, bijv. https://<shop>.test.cloudsuite.com
 *   CLOUDSUITE_TEST_AUTH  volledige waarde van de auth-header, bijv. "Token abc…" of "Basic …"
 *   CLOUDSUITE_PROD_URL / CLOUDSUITE_PROD_AUTH  idem voor productie
 *   CLOUDSUITE_AUTH_HEADER  naam van de header (standaard Authorization)
 *   CLOUDSUITE_ORIGIN       origin-code (standaard wiltec)
 */

export type Env = Record<string, string | undefined>;
type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

const ENVS = { test: 'TEST', productie: 'PROD' } as const;
type EnvName = keyof typeof ENVS;

const ALLOWED_FIELDS = new Set([
  'key',
  'name',
  'active',
  'matrix',
  'filter',
  'filter_lowest_price',
  'overrule_product_name',
  'group_by',
  'products',
  'attributes',
  'origin',
]);

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

export const DEFAULT_PROD_WEBHOOK = 'https://wiltecgroep.app.n8n.cloud/webhook/cloudsuite-varianten-productie';

type Config = { mode: 'n8n'; webhook: string; secret?: string; header: string } | { mode: 'direct'; url: string; auth: string };

function config(env: Env, name: EnvName): Config | undefined {
  const p = ENVS[name];
  const webhook = env[`N8N_${p}_WEBHOOK`]?.trim() || (name === 'productie' ? DEFAULT_PROD_WEBHOOK : undefined);
  const secret = env.N8N_WEBHOOK_SECRET?.trim() || undefined;
  if (webhook) return { mode: 'n8n', webhook, secret, header: env.N8N_WEBHOOK_AUTH_HEADER?.trim() || 'X-Variant-Fixer-Key' };
  const url = env[`CLOUDSUITE_${p}_URL`]?.trim().replace(/\/+$/, '');
  const auth = env[`CLOUDSUITE_${p}_AUTH`]?.trim();
  return url && auth ? { mode: 'direct', url, auth } : undefined;
}

const readJson = async (res: Response) => {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
};

export const originOf = (env: Env) => env.CLOUDSUITE_ORIGIN?.trim() || 'wiltec';

export async function handleProxy(req: Request, env: Env, fetchFn: FetchFn = fetch): Promise<Response> {
  // Alleen aanroepen vanaf de app zelf.
  if (req.headers.get('sec-fetch-site') === 'cross-site') return json(403, { error: 'Cross-site aanroep geweigerd.' });

  if (req.method === 'GET') {
    // Alleen welke omgevingen zijn ingesteld; nooit URL's of sleutels.
    return json(200, {
      origin: originOf(env),
      omgevingen: { test: !!config(env, 'test'), productie: !!config(env, 'productie') },
      via: { test: config(env, 'test')?.mode ?? null, productie: config(env, 'productie')?.mode ?? null },
    });
  }
  if (req.method !== 'PUT') return json(405, { error: 'Alleen PUT is toegestaan.' });

  let input: { env?: unknown; key?: unknown; body?: unknown };
  try {
    input = await req.json();
  } catch {
    return json(400, { error: 'Ongeldige JSON.' });
  }
  const envName = input.env;
  if (envName !== 'test' && envName !== 'productie') return json(400, { error: 'Kies omgeving "test" of "productie".' });
  const cfg = config(env, envName);
  if (!cfg) return json(501, { error: `Cloudsuite-omgeving "${envName}" is niet ingesteld in Netlify.` });

  const key = typeof input.key === 'string' ? input.key.trim() : '';
  if (!key || key.length > 255) return json(400, { error: 'Ongeldige variant-key.' });
  const b = input.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json(400, { error: 'Body moet een object zijn.' });
  const extra = Object.keys(b).filter((k) => !ALLOWED_FIELDS.has(k));
  if (extra.length) return json(400, { error: `Onbekende velden: ${extra.join(', ')}` });

  const origin = originOf(env);
  const body = { ...(b as Record<string, unknown>), key, origin };
  const path = `/api/origin/${origin}/productvariant/${key}/`;

  if (cfg.mode === 'n8n') {
    let res: Response;
    try {
      res = await fetchFn(cfg.webhook, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...(cfg.secret ? { [cfg.header]: cfg.secret } : {}),
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      return json(502, { error: `n8n niet bereikbaar: ${(e as Error).message}` });
    }
    const data = await readJson(res);
    if (!res.ok) {
      const detail = typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data)?.slice(0, 300);
      const hint =
        res.status === 401 || res.status === 403
          ? cfg.secret
            ? ' Controleer N8N_WEBHOOK_AUTH_HEADER en N8N_WEBHOOK_SECRET in Netlify tegen de credential in n8n.'
            : ' De webhook vraagt om authenticatie: stel N8N_WEBHOOK_AUTH_HEADER en N8N_WEBHOOK_SECRET in Netlify in.'
          : res.status === 404
            ? ' Staat de workflow in n8n op Active?'
            : '';
      return json(502, { error: `n8n weigerde of faalde (HTTP ${res.status}): ${detail}${hint}` });
    }
    // Geeft de workflow { status, response } terug (Cloudsuite-status), dan die tonen; anders het n8n-antwoord zelf.
    if (data && typeof data === 'object' && typeof (data as { status?: unknown }).status === 'number') {
      const d = data as { status: number; response?: unknown };
      return json(200, { status: d.status, ok: d.status >= 200 && d.status < 300, omgeving: envName, via: 'n8n', path, response: d.response ?? null });
    }
    return json(200, { status: res.status, ok: true, omgeving: envName, via: 'n8n', alleenN8n: true, path, response: data });
  }

  const url = `${cfg.url}/api/origin/${encodeURIComponent(origin)}/productvariant/${encodeURIComponent(key)}/`;
  const header = env.CLOUDSUITE_AUTH_HEADER?.trim() || 'Authorization';
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', accept: 'application/json', [header]: cfg.auth },
      body: JSON.stringify(body),
    });
  } catch (e) {
    return json(502, { error: `Cloudsuite niet bereikbaar: ${(e as Error).message}` });
  }
  const data = await readJson(res);
  return json(200, { status: res.status, ok: res.ok, omgeving: envName, via: 'direct', path, response: data });
}
