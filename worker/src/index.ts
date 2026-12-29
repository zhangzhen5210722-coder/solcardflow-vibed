import { Hono } from 'hono';
import { cors } from 'hono/cors';

type Bindings = {
  VIBED_API_KEY: string;
  VIBED_WEBHOOK_SECRET: string;
  DAILY_SPEND_CAP_USD?: string;
  BLOCKED_MERCHANTS?: string;
};

const VIBED_API_BASE = 'https://vibed.cards/api/v1';
const processedEvents = new Set<string>();

const app = new Hono<{ Bindings: Bindings }>();

app.use('/api/*', cors({ origin: '*', allowMethods: ['GET', 'POST', 'OPTIONS'] }));

/**
 * Constant-time WebCrypto HMAC-SHA256 verification of Vibed's `X-Vibed-Signature` header.
 */
async function verifyVibedSignature(rawBody: string, signatureHex: string, secret: string): Promise<boolean> {
  if (!signatureHex || !secret) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const macBuf = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  const expected = Array.from(new Uint8Array(macBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
  if (expected.length !== signatureHex.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signatureHex.charCodeAt(i);
  return diff === 0;
}

async function callVibed(env: Bindings, path: string, method = 'GET', body?: Record<string, unknown>, idempotencyKey?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${env.VIBED_API_KEY}`
  };
  if (method === 'POST' && idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const res = await fetch(`${VIBED_API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json() };
}

app.get('/health', (c) => c.json({ ok: true, service: 'solcardflow-vibed-edge', runtime: 'cloudflare-workers-hono' }));

// Public live pricing proxy with open CORS for SolCardFlow frontend
app.get('/api/pricing', async (c) => {
  const res = await fetch(`${VIBED_API_BASE}/pricing`);
  const data = await res.json();
  return c.json({ ok: res.ok, source: 'live-edge-proxy', pricing: data });
});

// Server-side Solana USDC customer checkout creation (VIBED_API_KEY never touches the browser)
app.post('/api/payments', async (c) => {
  if (!c.env.VIBED_API_KEY) return c.json({ error: 'Configure VIBED_API_KEY secret via wrangler secret put' }, 503);
  const input = await c.req.json<{ type: 'card' | 'topup'; card_type?: 'standard' | 'online'; card_id?: string; amount_usd: number; client_ref: string; phone?: string; email?: string; name?: string }>();
  const idem = c.req.header('Idempotency-Key') || `scf_edge_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  const out = await callVibed(c.env, '/payments', 'POST', input as unknown as Record<string, unknown>, idem);
  return c.json(out.data, out.status as 200);
});

/**
 * Production Vibed Webhook Receiver with Real-Time Spend Guard Auto-Freeze:
 * - Verifies `X-Vibed-Signature` (HMAC-SHA256)
 * - Deduplicates retried webhook `id`s
 * - On `card.transaction`, checks amount against DAILY_SPEND_CAP_USD & BLOCKED_MERCHANTS;
 *   if breached, immediately fires `POST /api/v1/cards/{card_id}/freeze`!
 */
app.post('/webhooks/vibed', async (c) => {
  const rawBody = await c.req.text();
  const sig = c.req.header('X-Vibed-Signature') || '';
  const eventType = c.req.header('X-Vibed-Event') || 'unknown';

  const valid = await verifyVibedSignature(rawBody, sig, c.env.VIBED_WEBHOOK_SECRET || '');
  if (!valid) return c.json({ error: 'INVALID_VIBED_SIGNATURE' }, 401);

  const event = JSON.parse(rawBody) as { id: string; type: string; data: { card_id?: string; amount_usd?: number; description?: string; status?: string; code?: string } };
  if (processedEvents.has(event.id)) return c.json({ ok: true, deduplicated: true });
  processedEvents.add(event.id);

  let autoFreezeTriggered = false;
  if (event.type === 'card.transaction' && event.data?.card_id) {
    const cap = Number(c.env.DAILY_SPEND_CAP_USD || 250);
    const spend = Math.abs(Number(event.data.amount_usd || 0));
    const blocked = (c.env.BLOCKED_MERCHANTS || 'UNVERIFIED,GAMBLING,CRYPTO_CASINO').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    const merchant = String(event.data.description || '').toUpperCase();
    const merchantBlocked = blocked.some(term => merchant.includes(term));

    if ((spend > cap || merchantBlocked) && c.env.VIBED_API_KEY) {
      await callVibed(c.env, `/cards/${encodeURIComponent(event.data.card_id)}/freeze`, 'POST', {}, `autofreeze_${event.id}`);
      autoFreezeTriggered = true;
    }
  }

  return c.json({ ok: true, eventId: event.id, eventType, autoFreezeTriggered });
});

export default app;
