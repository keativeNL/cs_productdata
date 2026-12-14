import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_N8N_SETTINGS, interpretResponse, sendVariant, settingsProblems } from '../cloudsuite/client';

const settings = { ...DEFAULT_N8N_SETTINGS, authHeader: 'X-API-Key', authValue: ' geheim ' };
const body = { key: 'Ø125', name: 'N', products: ['item-1'], origin: 'wiltec' } as never;

describe('n8n-client (rechtstreeks vanuit de browser)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('standaard-URL is de productiewebhook; zonder login niet klaar', () => {
    expect(DEFAULT_N8N_SETTINGS.webhookUrl).toBe('https://wiltecgroep.app.n8n.cloud/webhook/cloudsuite-varianten-productie');
    expect(settingsProblems(DEFAULT_N8N_SETTINGS)).toEqual(['Vul in Instellingen de n8n-login (waarde van de header) in.']);
    expect(settingsProblems(settings)).toEqual([]);
    expect(settingsProblems({ ...settings, webhookUrl: 'https://x.app.n8n.cloud/webhook-test/a' })[0]).toContain('/webhook-test/');
    expect(settingsProblems({ ...settings, webhookUrl: 'http://x/webhook/a' })[0]).toContain('https://');
    expect(settingsProblems({ ...settings, authHeader: 'Mijn Header' })[0]).toContain('headernaam');
  });

  it('POST de variant-JSON ongewijzigd met de login-header', async () => {
    const f = vi.fn(async () => new Response('{"status":201,"response":{"key":"Ø125"}}', { status: 200 }));
    vi.stubGlobal('fetch', f);
    await expect(sendVariant(settings, body)).resolves.toEqual({ status: 201, ok: true, alleenN8n: false, response: { key: 'Ø125' } });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DEFAULT_N8N_SETTINGS.webhookUrl);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('geheim');
    expect(JSON.parse(init.body as string)).toEqual({ key: 'Ø125', name: 'N', products: ['item-1'], origin: 'wiltec' });
  });

  it('verstuurt niets zonder login', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await expect(sendVariant(DEFAULT_N8N_SETTINGS, body)).rejects.toThrow('n8n-login');
    expect(f).not.toHaveBeenCalled();
  });

  it('heldere meldingen bij 403, 404 en CORS', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Authorization data is wrong!', { status: 403 })));
    await expect(sendVariant(settings, body)).rejects.toThrow(/HTTP 403.*login klopt niet/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"not registered"}', { status: 404 })));
    await expect(sendVariant(settings, body)).rejects.toThrow(/Active/);
    vi.stubGlobal('location', { origin: 'https://variant-fixer.netlify.app' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(sendVariant(settings, body)).rejects.toThrow('Allowed Origins (CORS) "https://variant-fixer.netlify.app"');
  });

  it('antwoord zonder Cloudsuite-status: alleen ontvangen door n8n', () => {
    expect(interpretResponse(200, { message: 'Workflow was started' })).toEqual({ status: 200, ok: true, alleenN8n: true, response: { message: 'Workflow was started' } });
    expect(interpretResponse(200, { status: 400, response: { name: ['x'] } })).toMatchObject({ status: 400, ok: false, alleenN8n: false });
  });
});

import { stepUrl } from '../ui/format';
describe('STEP-link', () => {
  it('zet het item-ID na selection=', () => {
    expect(stepUrl('custom-item-667002')).toBe(
      'https://wiltec-prod.mdm.stibosystems.com/webui/wui_WiltecPortal#contextID=nl-NL&workspaceID=Main&selection=custom-item-667002&nodeType=product&selectedTab=576616238.0',
    );
    expect(stepUrl(' item-1 ')).toContain('selection=item-1&');
  });
});
