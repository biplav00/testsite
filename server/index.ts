import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import websocket from '@fastify/websocket';
import { trace } from '@opentelemetry/api';
import Fastify, { type FastifyError } from 'fastify';
import pkg from '../package.json' with { type: 'json' };
import { verifyJwt } from './crypto.ts';
import { pool, query } from './db.ts';
import { isOn, parseFlagHeader, requestFlags, setFlags, settings } from './flags.ts';
import { HttpError } from './errors.ts';
import { Err, sleep } from './http.ts';
import { addMetrics } from './metrics.ts';
import admin from './routes/admin.ts';
import auth from './routes/auth.ts';
import graphql from './routes/graphql.ts';
import lab from './routes/lab.ts';
import oauth from './routes/oauth.ts';
import orders from './routes/orders.ts';
import products from './routes/products.ts';
import realtime from './routes/realtime.ts';
import support from './routes/support.ts';
import v2 from './routes/v2.ts';
import { loadClock } from './clock.ts';
import { migrate } from './migrate.ts';
import { settlePending } from './services/orders.ts';
import { reset } from './seed.ts';

const allowedHosts = (process.env.ALLOWED_HOSTS || 'localhost,127.0.0.1,app,host.docker.internal').split(',');
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'";

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'warn' }, forceCloseConnections: true, ajv: { customOptions: { removeAdditional: false } } });

await app.register(cookie);
await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
await app.register(websocket, { options: { maxPayload: 1024 } });
await app.register(swagger, {
  openapi: {
    openapi: '3.1.0',
    info: {
      title: 'Fernhill Hardware API', version: pkg.version,
      description: 'Send a bearer token from POST /api/auth/token, or a session cookie. Writes that use the cookie also need the X-CSRF-Token header, with the value from GET /api/auth/me.',
    },
    components: { securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      cookie: { type: 'apiKey', in: 'cookie', name: 'sid' },
      csrf: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
    } },
  },
  transform: ({ schema, url, route }) => {
    const writes = route.method !== 'GET' && route.method !== 'HEAD';
    const security: Record<string, string[]>[] = route.config?.login ? [{ bearer: [] }, { cookie: [], ...(writes ? { csrf: [] } : {}) }] : [];
    return { schema: { ...schema, security }, url };
  },
});
await app.register(swaggerUi, { routePrefix: '/docs' });

// HTML forms can post here, as on many real sites. The CSRF check is what makes that safe.
app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
  done(null, Object.fromEntries(new URLSearchParams(body as string))));

app.decorateRequest('labFlags', null);
app.decorateRequest('user', null);
app.decorateRequest('session', null);

// Reading a request body loses the async context, so it is entered again before validation.
app.addHook('onRequest', (req, _reply, done) => {
  req.labFlags = parseFlagHeader(req.headers['x-lab-flags']);
  requestFlags.run(req.labFlags, done);
});
app.addHook('preValidation', (req, _reply, done) => requestFlags.run(req.labFlags, done));
addMetrics(app);

app.addHook('onRequest', async (req, reply) => {
  // Stops other websites from reaching this app by pointing their own domain at 127.0.0.1.
  if (!allowedHosts.includes(req.hostname)) throw new HttpError(403, 'unknown_host', 'This host name is not in ALLOWED_HOSTS.');

  reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'same-origin');
  const traceId = trace.getActiveSpan()?.spanContext().traceId;
  if (traceId) reply.header('x-trace-id', traceId);
  const framing = isOn('clickjacking') ? '' : "; frame-ancestors 'self'";
  if (!isOn('clickjacking')) reply.header('x-frame-options', 'SAMEORIGIN');
  if (!req.url.startsWith('/docs') && !isOn('stored_xss')) reply.header('content-security-policy', CSP + framing);

  // A cached page would keep its old security headers after a flag changes.
  reply.header('cache-control', req.url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-store');
  if (isOn('cache_private') && /^\/api\/(auth\/me|orders|cart)\b/.test(req.url)) reply.header('cache-control', 'public, max-age=600');

  // Without the flag no other site may read answers, because no CORS headers are sent at all.
  if (isOn('cors_open') && req.headers.origin) {
    reply.header('access-control-allow-origin', req.headers.origin).header('access-control-allow-credentials', 'true').header('vary', 'Origin');
    if (req.method === 'OPTIONS') {
      reply.header('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE')
        .header('access-control-allow-headers', req.headers['access-control-request-headers'] ?? '').code(204).send();
      return reply;
    }
  }

  if (!req.url.startsWith('/api/')) return;

  if (!req.url.startsWith('/api/lab/')) {
    if (isOn('latency')) await sleep(settings.latencyMinMs + Math.random() * (settings.latencyMaxMs - settings.latencyMinMs));
    if (isOn('dropped_connections') && Math.random() * 100 < settings.dropPercent) {
      reply.hijack();
      req.raw.socket.destroy();
      return;
    }
    if (isOn('random_errors') && Math.random() * 100 < settings.errorPercent) throw new Error('Random failure from the Lab flag random_errors');
  }

  const authorization = req.headers.authorization;
  if (authorization) {
    const claims = authorization.startsWith('Bearer ') ? verifyJwt(authorization.slice(7), isOn('jwt_none')) : null;
    if (!claims) throw new HttpError(401, 'invalid_token', 'The bearer token is invalid or has expired.');
    const [user] = await query('SELECT id, email, name, role, totp_enabled AS "twoFactor", token_version FROM users WHERE id = $1', [claims.sub]);
    if (!user || (claims.signed && user.token_version !== claims.v)) throw new HttpError(401, 'invalid_token', 'The bearer token is invalid or has expired.');
    req.user = user;
  } else if (req.cookies.sid) {
    const [row] = await query(`SELECT u.id, u.email, u.name, u.role, u.totp_enabled AS "twoFactor", s.csrf FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > app_now()`, [req.cookies.sid]);
    if (row) {
      const { csrf, ...user } = row;
      req.user = user;
      req.session = { id: req.cookies.sid, csrf };
    }
  }

  const writes = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  const exempt = req.url.startsWith('/api/lab/') || req.url === '/api/auth/login';
  if (req.session && writes && !exempt && !isOn('csrf_off') && req.headers['x-csrf-token'] !== req.session.csrf) {
    throw new HttpError(403, 'csrf', 'The X-CSRF-Token header is missing or wrong.');
  }
});

app.setErrorHandler((err: FastifyError, req, reply) => {
  const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
  if (status >= 500) req.log.error(err);
  const error: Record<string, unknown> = status >= 500
    ? { code: 'internal', message: 'Something went wrong on our side. Try again.' }
    : { code: err.validation ? 'validation' : err.code, message: err.message };
  if (requestFlags.run(req.labFlags, () => isOn('verbose_errors'))) {
    const { detail, hint, table, column, position } = err as FastifyError & Record<string, unknown>;
    Object.assign(error, { message: err.message, dbCode: err.code, detail, hint, table, column, position, stack: err.stack });
  }
  return reply.code(status).send({ error });
});

await app.register(async (api) => {
  api.addHook('onRoute', (route) => { route.schema = { ...route.schema, response: { ...route.schema?.response as object, '5xx': Err } }; });
  await api.register(auth, { prefix: '/auth' });
  await api.register(oauth, { prefix: '/auth/oauth' });
  await api.register(products);
  await api.register(orders);
  await api.register(admin, { prefix: '/admin' });
  await api.register(realtime);
  await api.register(support, { prefix: '/support' });
  await api.register(graphql);
  await api.register(v2, { prefix: '/v2' });
  await api.register(lab, { prefix: '/lab' });
}, { prefix: '/api' });

app.get('/health', { schema: { summary: 'Ready when the database answers', tags: ['Lab'] } }, async () => {
  await query('SELECT 1');
  return { status: 'ok', version: pkg.version };
});

const root = new URL('../dist', import.meta.url).pathname;
await app.register(fastifyStatic, { root, cacheControl: false });
app.setNotFoundHandler((req, reply) => {
  if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/assets/')) return reply.sendFile('index.html');
  return reply.code(404).send({ error: { code: 'not_found', message: 'There is nothing at this address.' } });
});

await migrate();
await loadClock();
await setFlags({ missing_index: false });
if (!(await query('SELECT 1 FROM users LIMIT 1')).length) await reset();
await query(`UPDATE reports SET status = 'failed' WHERE status IN ('queued', 'running')`);

await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 8080) });

const settling = setInterval(() => settlePending().catch((err) => console.error('checking pending payments failed:', err.message)), 15_000);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, async () => {
    clearInterval(settling);
    await app.close();
    await pool.end();
    process.exit(0);
  });
}
