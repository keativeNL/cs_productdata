import type { CloudsuiteEnv, VariantBody } from './payload';

const ENDPOINT = '/api/cloudsuite';

export interface ProxyStatus {
  origin: string;
  omgevingen: Record<CloudsuiteEnv, boolean>;
  via?: Record<CloudsuiteEnv, 'n8n' | 'direct' | null>;
}

export interface SendResult {
  status: number;
  ok: boolean;
  omgeving: CloudsuiteEnv;
  via?: 'n8n' | 'direct';
  /** n8n gaf geen Cloudsuite-status terug: alleen bekend dat n8n het bericht ontving. */
  alleenN8n?: boolean;
  path: string;
  response: unknown;
}

export const LOGIN_EXPIRED =
  'Netlify heeft het versturen tegengehouden (toegangsbeveiliging van de site, HTTP 401). Er is niets naar n8n of Cloudsuite gestuurd.';

/** Netlify-toegangsbeveiliging geeft bij een verlopen login een HTML-loginpagina terug in plaats van JSON. */
export const isLoginPage = (res: Response, text: string) =>
  (res.headers.get('content-type') ?? '').includes('text/html') ||
  /^\s*<!doctype html|<html/i.test(text) ||
  /app\.netlify\.com\/(edge-access|login)/.test(text);

async function read(res: Response) {
  const text = await res.text();
  if (isLoginPage(res, text)) return { error: LOGIN_EXPIRED, loginExpired: true };
  try {
    return JSON.parse(text);
  } catch {
    return { error: text.slice(0, 300) || `HTTP ${res.status}` };
  }
}

export async function fetchProxyStatus(): Promise<ProxyStatus> {
  const res = await fetch(ENDPOINT, { method: 'GET' });
  const data = await read(res);
  if (!res.ok || !data.omgevingen)
    throw new Error(
      res.status === 404
        ? 'De Cloudsuite-koppeling is alleen beschikbaar op de Netlify-site (niet in de lokale dev-server).'
        : (data.error ?? `HTTP ${res.status}`),
    );
  return data as ProxyStatus;
}

export async function sendVariant(env: CloudsuiteEnv, body: VariantBody): Promise<SendResult> {
  const res = await fetch(ENDPOINT, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ env, key: body.key, body }),
  });
  const data = await read(res);
  if (!res.ok || data.loginExpired || typeof data.status !== 'number') throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as SendResult;
}
