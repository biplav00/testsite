// Two outside services in one small container: a payment provider and a sign-in provider. Everything is in memory.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import Fastify from 'fastify';

const SHOP = process.env.SHOP_URL || 'http://127.0.0.1:8080';
const PAYMENT_SECRET = process.env.PAYMENT_SECRET || 'payment-secret';
const CLIENT = { id: 'shop', secret: process.env.OAUTH_SECRET || 'shop-secret' };
const ISSUER = process.env.OAUTH_PUBLIC_URL || 'http://localhost:9090';
const HOSTS = (process.env.ALLOWED_HOSTS || 'localhost,127.0.0.1,app,host.docker.internal').split(',');
const KEEP = 10_000;

const app = Fastify({ logger: { level: 'warn' }, forceCloseConnections: true });
app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
  done(null, Object.fromEntries(new URLSearchParams(body as string))));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- Payments ----
type Charge = { id: string; reference: string; amountCents: number; currency: string; last4: string; status: 'approved' | 'declined' | 'pending'; reason?: string; createdAt: string; refundedCents: number };
const charges: Charge[] = [];
const byKey = new Map<string, Charge>();
const refunds = new Set<string>();

async function notify(charge: Charge, delayMs: number, status: 'approved' | 'declined') {
  await wait(delayMs);
  charge.status = status;
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'charge.updated', reference: charge.reference, status });
  const headers = { 'content-type': 'application/json', 'x-payment-signature': createHmac('sha256', PAYMENT_SECRET).update(body).digest('hex') };
  // Sent twice on purpose: real providers deliver at least once, so the shop must cope with repeats.
  for (let sent = 0, tries = 0; sent < 2 && tries < 5; tries++) {
    const res = await fetch(`${SHOP}/api/webhooks/payments`, { method: 'POST', headers, body, signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (res?.ok) sent++;
    else await wait(1000);
  }
}

app.post('/charges', { schema: { body: { type: 'object', required: ['reference', 'amountCents', 'currency', 'cardNumber'], properties: {
  reference: { type: 'string', maxLength: 100 }, amountCents: { type: 'integer', minimum: 1 }, currency: { type: 'string', maxLength: 3 }, cardNumber: { type: 'string', pattern: '^\\d{16}$' },
} } } }, async (req, reply) => {
  const { reference, amountCents, currency, cardNumber } = req.body as { reference: string; amountCents: number; currency: string; cardNumber: string };
  const key = String(req.headers['idempotency-key'] ?? randomUUID());
  const existing = byKey.get(key);
  if (existing) return existing;
  const last4 = cardNumber.slice(-4);
  const charge: Charge = { id: `ch_${randomUUID()}`, reference, amountCents, currency, last4, status: 'approved', createdAt: new Date().toISOString(), refundedCents: 0 };
  // Another attempt at the same payment means the first one already had its bad moment.
  const firstTry = !charges.some((c) => c.reference === reference);
  charges.push(charge);
  byKey.set(key, charge);
  if (charges.length > KEEP) { charges.shift(); byKey.delete(byKey.keys().next().value!); }

  if (last4 === '0002') Object.assign(charge, { status: 'declined', reason: 'card_declined' });
  if (last4 === '9995') Object.assign(charge, { status: 'declined', reason: 'insufficient_funds' });
  if (last4 === '0077') { charge.status = 'pending'; void notify(charge, 3000, 'approved'); }
  if (last4 === '0341') { charge.status = 'pending'; void notify(charge, 3000, 'declined'); }
  if (last4 === '0259') { void notify(charge, 5000, 'approved'); await wait(8000); }
  if (last4 === '0127' && firstTry) return reply.code(500).send({ error: 'Charged, but the answer got lost.' });
  return charge;
});

app.get('/charges', async (req) => {
  const { reference } = req.query as { reference?: string };
  return reference ? charges.filter((c) => c.reference === reference) : charges.slice(-100).reverse();
});

app.post('/refunds', async (req, reply) => {
  const { reference, amountCents } = req.body as { reference: string; amountCents: number };
  const key = String(req.headers['idempotency-key'] ?? randomUUID());
  const charge = charges.find((c) => c.reference === reference && c.status === 'approved');
  // After a restart this service has forgotten old payments. There is nothing useful to retry then.
  if (!charge || refunds.has(key)) return { ok: true };
  if (!(amountCents > 0) || charge.refundedCents + amountCents > charge.amountCents) return reply.code(409).send({ error: 'More than was paid.' });
  refunds.add(key);
  charge.refundedCents += amountCents;
  return { ok: true };
});

// ---- Sign-in (OAuth 2 authorization code flow with PKCE and an OpenID Connect ID token) ----
type Grant = { redirectUri: string; challenge: string; nonce: string; email: string; name: string; verified: boolean; until: number };
const codes = new Map<string, Grant>();
const escape = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function validRequest(p: Record<string, string>) {
  if (p.client_id !== CLIENT.id || p.response_type !== 'code' || !URL.canParse(p.redirect_uri)) return false;
  const uri = new URL(p.redirect_uri);
  return uri.protocol === 'http:' && HOSTS.includes(uri.hostname) && uri.pathname === '/api/auth/oauth/callback';
}

app.get('/oauth/authorize', async (req, reply) => {
  const p = req.query as Record<string, string>;
  if (!validRequest(p)) return reply.code(400).send({ error: 'Unknown client_id or redirect_uri.' });
  const hidden = ['client_id', 'response_type', 'redirect_uri', 'state', 'nonce', 'code_challenge']
    .map((k) => `<input type="hidden" name="${k}" value="${escape(p[k])}">`).join('');
  return reply.type('text/html; charset=utf-8').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'").send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sign in with Pretend ID</title>
<style>body{font:16px/1.5 system-ui;max-width:380px;margin:48px auto;padding:0 20px}label{display:block;margin:14px 0 4px;font-weight:600}input[type=email],input[type=text]{font:inherit;width:100%;padding:8px;box-sizing:border-box}button{font:inherit;padding:8px 14px;margin:18px 8px 0 0}</style></head>
<body><main><h1>Pretend ID</h1><p>A practice sign-in service. Choose who to be.</p>
<form method="post" action="/oauth/authorize">${hidden}
<label for="email">Email</label><input id="email" name="email" type="email" required value="alice@shop.test">
<label for="name">Name</label><input id="name" name="name" type="text" required maxlength="100" value="Alice Archer">
<label><input type="checkbox" name="verified" value="yes" checked> Email address is verified</label>
<button name="decision" value="allow">Continue</button><button name="decision" value="deny" formnovalidate>Cancel</button></form></main></body></html>`);
});

app.post('/oauth/authorize', async (req, reply) => {
  const p = req.body as Record<string, string>;
  if (!validRequest(p)) return reply.code(400).send({ error: 'Unknown client_id or redirect_uri.' });
  const back = new URL(p.redirect_uri);
  if (p.state) back.searchParams.set('state', p.state);
  if (p.decision !== 'allow') back.searchParams.set('error', 'access_denied');
  else {
    const code = randomUUID();
    for (const [k, g] of codes) if (g.until < Date.now()) codes.delete(k);
    codes.set(code, { redirectUri: p.redirect_uri, challenge: p.code_challenge ?? '', nonce: p.nonce ?? '', email: String(p.email).toLowerCase(), name: String(p.name).slice(0, 100), verified: p.verified === 'yes', until: Date.now() + 60_000 });
    back.searchParams.set('code', code);
  }
  return reply.redirect(back.href, 303);
});

app.post('/oauth/token', async (req, reply) => {
  const p = req.body as Record<string, string>;
  const grant = codes.get(p.code);
  codes.delete(p.code);
  const verifier = createHash('sha256').update(p.code_verifier ?? '').digest('base64url');
  const ok = grant && grant.until > Date.now() && p.client_id === CLIENT.id && p.client_secret === CLIENT.secret
    && p.redirect_uri === grant.redirectUri && (!grant.challenge || grant.challenge === verifier);
  if (!ok) return reply.code(400).send({ error: 'invalid_grant' });
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    iss: ISSUER, aud: CLIENT.id, iat: now, exp: now + 300, nonce: grant.nonce, sub: createHash('sha256').update(grant.email).digest('hex').slice(0, 24),
    email: grant.email, email_verified: grant.verified, name: grant.name,
  })}`;
  return { token_type: 'Bearer', id_token: `${body}.${createHmac('sha256', CLIENT.secret).update(body).digest('base64url')}` };
});

app.get('/health', async () => ({ status: 'ok' }));
await app.listen({ host: '0.0.0.0', port: 9090 });
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => app.close().then(() => process.exit(0)));
