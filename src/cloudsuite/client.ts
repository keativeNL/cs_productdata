import type { VariantBody } from './payload';

/**
 * Versturen gaat rechtstreeks vanuit de browser naar de n8n-webhook. n8n controleert de login (Header Auth,
 * Basic Auth of JWT) en zet de variant in Cloudsuite. De Netlify-teamlogin laat geen POST/PUT naar een function
 * door, daarom geen tussenstap via Netlify.
 */
export interface N8nSettings {
  webhookUrl: string;
  /** Naam van de header die de n8n-webhook controleert, bijv. Authorization of X-API-Key. */
  authHeader: string;
  /** Waarde van die header. Staat alleen in deze browser (localStorage). */
  authValue: string;
}

export const DEFAULT_N8N_SETTINGS: N8nSettings = {
  webhookUrl: 'https://wiltecgroep.app.n8n.cloud/webhook/cloudsuite-varianten-productie',
  authHeader: 'Authorization',
  authValue: '',
};

export interface SendResult {
  /** HTTP-status van Cloudsuite als de workflow die teruggeeft, anders die van n8n. */
  status: number;
  ok: boolean;
  /** n8n gaf geen Cloudsuite-status terug: alleen bekend dat n8n het bericht ontving. */
  alleenN8n: boolean;
  response: unknown;
}

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** Wat ontbreekt er nog in de instellingen? Leeg = klaar om te versturen. */
export function settingsProblems(s: N8nSettings): string[] {
  const p: string[] = [];
  let url: URL | undefined;
  try {
    url = new URL(s.webhookUrl.trim());
  } catch {
    p.push('Vul in Instellingen de n8n-webhook-URL in.');
  }
  if (url && url.protocol !== 'https:') p.push('De webhook-URL moet met https:// beginnen.');
  if (url && url.pathname.includes('/webhook-test/'))
    p.push('Dit is de test-URL van de webhook (/webhook-test/); gebruik de Production URL (/webhook/).');
  if (!s.authHeader.trim() || !HEADER_NAME.test(s.authHeader.trim())) p.push('Vul in Instellingen een geldige headernaam in.');
  if (!s.authValue.trim()) p.push('Vul in Instellingen de n8n-login (waarde van de header) in.');
  return p;
}

/** Antwoord van de webhook vertalen. De voorbeeldworkflow antwoordt met { status, response } van Cloudsuite. */
export function interpretResponse(httpStatus: number, data: unknown): SendResult {
  if (data && typeof data === 'object' && typeof (data as { status?: unknown }).status === 'number') {
    const d = data as { status: number; response?: unknown };
    return { status: d.status, ok: d.status >= 200 && d.status < 300, alleenN8n: false, response: d.response ?? null };
  }
  return { status: httpStatus, ok: true, alleenN8n: true, response: data };
}

export async function sendVariant(s: N8nSettings, body: VariantBody): Promise<SendResult> {
  const problems = settingsProblems(s);
  if (problems.length) throw new Error(problems.join(' '));
  let res: Response;
  try {
    res = await fetch(s.webhookUrl.trim(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', [s.authHeader.trim()]: s.authValue.trim() },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    // De browser geeft bij een CORS-weigering bewust geen details.
    throw new Error(
      `n8n is niet bereikbaar vanuit de browser. Meestal staat CORS niet goed: zet in n8n op de Webhook-node bij Options → Allowed Origins (CORS) "${location.origin}". Controleer ook de URL en je internetverbinding.`,
    );
  }
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* geen JSON */
  }
  if (!res.ok) {
    const detail = (typeof data === 'string' ? data : JSON.stringify(data) ?? '').slice(0, 300);
    const hint =
      res.status === 401 || res.status === 403
        ? ' De login klopt niet: controleer in Instellingen de headernaam en waarde tegen de credential van de Webhook-node in n8n.'
        : res.status === 404
          ? ' n8n kent deze webhook niet: staat de workflow op Active en klopt de URL?'
          : '';
    throw new Error(`n8n weigerde of faalde (HTTP ${res.status}): ${detail}${hint}`);
  }
  return interpretResponse(res.status, data);
}
