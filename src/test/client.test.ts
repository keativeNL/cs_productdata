import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOGIN_EXPIRED, sendVariant } from '../cloudsuite/client';

const loginHtml =
  "<!DOCTYPE html> <html> <head> <title>Login Redirect</title> </head> <body> <script> var url = new URL('https:\\/\\/app.netlify.com\\/edge-access?domain=variant-fixer.netlify.app');</script></body></html>";

describe('client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('verlopen Netlify-login geeft een duidelijke melding in plaats van HTML', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(loginHtml, { status: 200, headers: { 'content-type': 'text/html' } })));
    await expect(sendVariant('productie', { key: 'k' } as never)).rejects.toThrow(LOGIN_EXPIRED);
  });

  it('ook bij een 401 met HTML', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(loginHtml, { status: 401 })));
    await expect(sendVariant('productie', { key: 'k' } as never)).rejects.toThrow('Netlify heeft het versturen tegengehouden');
  });

  it('normaal JSON-antwoord komt door', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"status":200,"ok":true,"omgeving":"productie","path":"/x","response":null}', { headers: { 'content-type': 'application/json' } })));
    await expect(sendVariant('productie', { key: 'k' } as never)).resolves.toMatchObject({ status: 200, ok: true });
  });
});
