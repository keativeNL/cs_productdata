/**
 * Server-side proxy naar de Cloudsuite Product Variant API (draait als Netlify Function).
 * De API-sleutel staat alleen in de omgevingsvariabelen van Netlify en komt nooit in de browser.
 *
 * Omgevingsvariabelen per omgeving (TEST / PROD):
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

function config(env: Env, name: EnvName) {
  const p = ENVS[name];
  const url = env[`CLOUDSUITE_${p}_URL`]?.trim().replace(/\/+$/, '');
  const auth = env[`CLOUDSUITE_${p}_AUTH`]?.trim();
  return url && auth ? { url, auth } : undefined;
}

export const originOf = (env: Env) => env.CLOUDSUITE_ORIGIN?.trim() || 'wiltec';

export async function handleProxy(req: Request, env: Env, fetchFn: FetchFn = fetch): Promise<Response> {
  // Alleen aanroepen vanaf de app zelf.
  if (req.headers.get('sec-fetch-site') === 'cross-site') return json(403, { error: 'Cross-site aanroep geweigerd.' });

  if (req.method === 'GET') {
    // Alleen welke omgevingen zijn ingesteld; nooit URL's of sleutels.
    return json(200, {
      origin: originOf(env),
      omgevingen: { test: !!config(env, 'test'), productie: !!config(env, 'productie') },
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
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* geen JSON: tekst teruggeven */
  }
  return json(200, { status: res.status, ok: res.ok, omgeving: envName, path: `/api/origin/${origin}/productvariant/${key}/`, response: data });
}
