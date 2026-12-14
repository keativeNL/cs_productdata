import { describe, expect, it, vi } from 'vitest';
import { loadAll } from './helpers';
import { applyAccepted, buildProposals, type Decisions } from '../fix/rules';
import { buildVariantPayloads, validateBody } from '../cloudsuite/payload';
import { DEFAULT_PROD_WEBHOOK, handleProxy } from '../cloudsuite/proxy';

const { ctx, byVariant, analyses } = loadAll();

function corrected(variant: string) {
  const a = byVariant(variant);
  let decisions: Decisions = {};
  let props = buildProposals(ctx, a, decisions);
  for (let i = 0; i < 3; i++) {
    for (const p of props) if (!decisions[p.key]) decisions = { ...decisions, [p.key]: { status: 'geaccepteerd' } };
    props = buildProposals(ctx, a, decisions);
  }
  return { a, corrected: applyAccepted(ctx, props) };
}

describe('Cloudsuite payload', () => {
  it('na split: één body per Model, één group_by-string, alleen actieve producten', () => {
    const { a, corrected: corr } = corrected('18569 dant');
    const ps = buildVariantPayloads(ctx, a, corr);
    expect(ps.map((p) => p.key).sort()).toEqual(['18569 dant', '18569 dant (custom-item)']);
    for (const p of ps) {
      expect(typeof p.body.group_by).toBe('string');
      expect(p.body.origin).toBe('wiltec');
      expect(p.body.key).toBe(p.key);
      expect(p.body.products.length).toBeGreaterThan(0);
      expect(validateBody(JSON.parse(JSON.stringify(p.body))).errors).toEqual([]);
    }
    expect(ps.find((p) => p.key === '18569 dant (custom-item)')!.body.products.every((id) => id.startsWith('custom-item-'))).toBe(true);
  });

  it('elke body voor elke fixture-variant is geldig JSON volgens de API-regels', () => {
    for (const a of analyses) {
      for (const p of buildVariantPayloads(ctx, a, new Map())) {
        expect(validateBody(JSON.parse(JSON.stringify(p.body))).errors).toEqual([]);
        expect(p.body.attributes.map((x) => x.sequence)).toEqual(p.body.attributes.map((_, i) => i));
        expect(new Set(p.body.products).size).toBe(p.body.products.length);
      }
    }
  });

  it('producten die volgens de foutlog niet bestaan gaan niet mee', () => {
    const a = analyses.find((x) => x.missing.some((m) => m.inModel));
    expect(a).toBeDefined();
    const ps = buildVariantPayloads(ctx, a!, new Map());
    const sent = new Set(ps.flatMap((p) => p.body.products));
    for (const m of a!.missing) expect(sent.has(m.key)).toBe(false);
    expect(ps.flatMap((p) => p.excluded).some((x) => x.reden.includes('foutlog'))).toBe(true);
  });

  it('validateBody keurt de bekende fouten af', () => {
    const ok = { key: 'k', name: 'n', origin: 'wiltec', group_by: 'group_by_variant', overrule_product_name: false };
    expect(validateBody(ok).errors).toEqual([]);
    expect(validateBody({ ...ok, group_by: ['group_by_variant', 'group_by_attributes'] }).errors).toHaveLength(1);
    expect(validateBody({ ...ok, name: '' }).errors).toHaveLength(1);
    expect(validateBody({ ...ok, overrule_product_name: 'true' }).errors).toHaveLength(1);
  });
});

describe('Cloudsuite proxy', () => {
  const env = { CLOUDSUITE_TEST_URL: 'https://shop.test.example/', CLOUDSUITE_TEST_AUTH: 'Token geheim' };
  const put = (data: unknown, headers: Record<string, string> = {}) =>
    new Request('https://app/api/cloudsuite', { method: 'PUT', headers, body: JSON.stringify(data) });

  it('GET toont alleen welke omgevingen zijn ingesteld', async () => {
    const r = await handleProxy(new Request('https://app/api/cloudsuite'), env);
    const d = await r.json();
    expect(d).toEqual({ origin: 'wiltec', omgevingen: { test: true, productie: true }, via: { test: 'direct', productie: 'n8n' } });
    expect(JSON.stringify(d)).not.toContain('geheim');
  });

  it('PUT stuurt naar de juiste URL met auth en geforceerde origin/key', async () => {
    const f = vi.fn(async () => new Response('{"key":"a b"}', { status: 200 }));
    const r = await handleProxy(put({ env: 'test', key: 'a b', body: { key: 'x', name: 'N', origin: 'andere' } }), env, f);
    const d = await r.json();
    expect(d.ok).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://shop.test.example/api/origin/wiltec/productvariant/a%20b/');
    expect(init.method).toBe('PUT');
    expect((init.headers as Record<string, string>).Authorization).toBe('Token geheim');
    expect(JSON.parse(init.body as string)).toMatchObject({ key: 'a b', origin: 'wiltec' });
  });

  it('weigert test zonder configuratie, onbekende velden en cross-site', async () => {
    const f = vi.fn();
    expect((await handleProxy(put({ env: 'test', key: 'k', body: {} }), {}, f)).status).toBe(501);
    expect((await handleProxy(put({ env: 'test', key: 'k', body: { evil: 1 } }), env, f)).status).toBe(400);
    expect((await handleProxy(put({ env: 'test', key: 'k', body: {} }, { 'sec-fetch-site': 'cross-site' }), env, f)).status).toBe(403);
    expect((await handleProxy(new Request('https://app/api/cloudsuite', { method: 'DELETE' }), env, f)).status).toBe(405);
    expect(f).not.toHaveBeenCalled();
  });

  it('geeft een afkeuring van Cloudsuite door met status', async () => {
    const f = vi.fn(async () => new Response('{"name":["Not a valid string."]}', { status: 400 }));
    const d = await (await handleProxy(put({ env: 'test', key: 'k', body: { name: '' } }), env, f)).json();
    expect(d).toMatchObject({ status: 400, ok: false, response: { name: ['Not a valid string.'] } });
  });

  describe('via n8n (productie)', () => {
    it('productie gaat standaard naar de n8n-webhook met de variant-JSON als body, zonder Cloudsuite-sleutel', async () => {
      const f = vi.fn(async () => new Response('{"status":201,"response":{"key":"k"}}', { status: 200 }));
      const d = await (await handleProxy(put({ env: 'productie', key: 'k', body: { name: 'N', products: ['item-1'] } }), env, f)).json();
      expect(d).toMatchObject({ status: 201, ok: true, omgeving: 'productie', via: 'n8n', response: { key: 'k' } });
      const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(DEFAULT_PROD_WEBHOOK);
      expect(url).toBe('https://wiltecgroep.app.n8n.cloud/webhook/cloudsuite-varianten-productie');
      expect(init.method).toBe('POST');
      const h = init.headers as Record<string, string>;
      expect(h.Authorization).toBeUndefined();
      expect(h['X-Variant-Fixer-Key']).toBeUndefined();
      expect(JSON.parse(init.body as string)).toEqual({ name: 'N', products: ['item-1'], key: 'k', origin: 'wiltec' });
    });

    it('geheime header en andere URL als ingesteld', async () => {
      const f = vi.fn(async () => new Response('{"status":200}'));
      const e2 = { N8N_PROD_WEBHOOK: 'https://n8n.example/webhook/x', N8N_WEBHOOK_SECRET: 'n8n-geheim' };
      await handleProxy(put({ env: 'productie', key: 'k', body: {} }), e2, f);
      const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('https://n8n.example/webhook/x');
      expect((init.headers as Record<string, string>)['X-Variant-Fixer-Key']).toBe('n8n-geheim');
    });

    it('eigen headernaam (bijv. Basic Auth) en duidelijke melding bij 403', async () => {
      const f = vi.fn(async () => new Response('Authorization data is wrong!', { status: 403 }));
      const e3 = { N8N_WEBHOOK_AUTH_HEADER: 'Authorization', N8N_WEBHOOK_SECRET: 'Basic dTpw' };
      const r = await handleProxy(put({ env: 'productie', key: 'k', body: {} }), e3, f);
      const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
      expect((init.headers as Record<string, string>).Authorization).toBe('Basic dTpw');
      expect(r.status).toBe(502);
      expect((await r.json()).error).toContain('N8N_WEBHOOK_AUTH_HEADER');
      const r2 = await handleProxy(put({ env: 'productie', key: 'k', body: {} }), {}, f);
      expect((await r2.json()).error).toContain('vraagt om authenticatie');
    });

    it('antwoord zonder Cloudsuite-status: alleen ontvangen door n8n', async () => {
      const f = vi.fn(async () => new Response('{"message":"Workflow was started"}', { status: 200 }));
      const d = await (await handleProxy(put({ env: 'productie', key: 'k', body: {} }), {}, f)).json();
      expect(d).toMatchObject({ status: 200, ok: true, alleenN8n: true, response: { message: 'Workflow was started' } });
    });

    it('Cloudsuite-afkeuring via n8n komt door; n8n-fout geeft 502', async () => {
      const ok = vi.fn(async () => new Response('{"status":400,"response":{"name":["Not a valid string."]}}'));
      expect(await (await handleProxy(put({ env: 'productie', key: 'k', body: {} }), {}, ok)).json()).toMatchObject({ status: 400, ok: false });
      const bad = vi.fn(async () => new Response('Workflow could not be started!', { status: 500 }));
      const r = await handleProxy(put({ env: 'productie', key: 'k', body: {} }), {}, bad);
      expect(r.status).toBe(502);
      expect((await r.json()).error).toContain('Workflow could not be started');
    });
  });
});
