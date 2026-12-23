import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { readClock, setClock } from '../clock.ts';
import { FLAGS, flagsForApp, flagsForRequest, guessMystery, pageFlags, resetLab, revealMystery, setFlags, settings, startMystery, type FlagKey } from '../flags.ts';
import { HttpError } from '../errors.ts';
import { Err, requireSameOrigin } from '../http.ts';
import { clearFaults, readFaults, setFaults, TARGETS, type Target } from '../network.ts';
import { reset } from '../seed.ts';
import { createOrder, createProduct, createUser, PROVIDER_STATES } from '../services/factories.ts';
import { ROLES } from '../domain/permissions.ts';
import { Order, Product, UserOut, Currency, Status } from '../http.ts';

const Flags = Type.Object({ flags: Type.Array(Type.Object({
  key: Type.String(), group: Type.String(), name: Type.String(), description: Type.String(), on: Type.Boolean(), perRequest: Type.Boolean(),
})), mysteryLeft: Type.Integer({ description: 'Hidden defects still to find' }) });
const Changes = Type.Object(
  Object.fromEntries(Object.keys(FLAGS).map((key) => [key, Type.Optional(Type.Boolean())])),
  { additionalProperties: false },
);

const percent = Type.Integer({ minimum: 0, maximum: 100 });
const ms = Type.Integer({ minimum: 0, maximum: 30_000 });
const Settings = Type.Object({ latencyMinMs: ms, latencyMaxMs: ms, errorPercent: percent, dropPercent: percent });

const lab: FastifyPluginAsyncTypebox = async (app) => {
  // No login here, so tests can call it freely. Other websites still must not.
  app.addHook('onRequest', async (req) => requireSameOrigin(req));

  app.get('/flags', { schema: { tags: ['Lab'], summary: 'List all defects', description: 'With an X-Lab-Flags header, shows what that request sees.', response: { 200: Flags } } },
    async () => flagsForRequest());

  app.put('/flags', { schema: {
    tags: ['Lab'], summary: 'Turn defects on or off', description: 'Flags you leave out keep their value.',
    body: Changes, response: { 200: Flags, '4xx': Err },
  } }, async (req) => {
    await setFlags(req.body as Partial<Record<FlagKey, boolean>>);
    return flagsForApp();
  });

  app.get('/settings', { schema: { tags: ['Lab'], summary: 'Strength of the resilience defects', response: { 200: Settings } } }, async () => settings);

  app.put('/settings', { schema: {
    tags: ['Lab'], summary: 'Change the strength of the resilience defects', description: 'Settings you leave out keep their value.',
    body: Type.Partial(Settings, { additionalProperties: false }), response: { 200: Settings, '4xx': Err },
  } }, async (req) => {
    const next = { ...settings, ...req.body };
    if (next.latencyMinMs > next.latencyMaxMs) throw new HttpError(400, 'invalid_range', 'latencyMinMs must not be more than latencyMaxMs.');
    return Object.assign(settings, next);
  });

  app.get('/page-flags', { schema: { tags: ['Lab'], summary: 'Defects the pages apply themselves', description: 'Used by the site. Can give away a mystery defect.', response: { 200: Type.Array(Type.String()) } } }, async () => pageFlags());

  app.post('/mystery', { schema: {
    tags: ['Lab'], summary: 'Turn on random defects without naming them',
    body: Type.Object({ count: Type.Integer({ minimum: 1, maximum: 5, default: 1 }), group: Type.Optional(Type.Enum([...new Set(Object.values(FLAGS).map((f) => f.group))])) }),
    response: { 200: Flags, '4xx': Err },
  } }, async (req) => {
    startMystery(req.body.count, req.body.group);
    return flagsForApp();
  });

  app.post('/mystery/guess', { schema: {
    tags: ['Lab'], summary: 'Guess a hidden defect', body: Type.Object({ key: Type.String() }),
    response: { 200: Type.Object({ correct: Type.Boolean(), left: Type.Integer() }), '4xx': Err },
  } }, async (req) => guessMystery(req.body.key));

  app.post('/mystery/reveal', { schema: { tags: ['Lab'], summary: 'Give up and show the hidden defects', response: { 200: Flags, '4xx': Err } } }, async () => {
    revealMystery();
    return flagsForApp();
  });

  const Clock = Type.Object({ now: Type.String({ format: 'date-time' }), offsetSeconds: Type.Integer() });
  app.get('/clock', { schema: { tags: ['Lab'], summary: "The app's own time", response: { 200: Clock } } }, async () => readClock());

  app.put('/clock', { schema: {
    tags: ['Lab'], summary: 'Move the app forward in time',
    description: 'offsetSeconds is how far the app is ahead of real time; 0 goes back to normal. Sessions, tokens, links, sales, stock holds and returns follow it. Two-factor codes and login limits use real time.',
    body: Type.Object({ offsetSeconds: Type.Integer({ minimum: 0, maximum: 315_360_000 }) }, { additionalProperties: false }), response: { 200: Clock, '4xx': Err },
  } }, async (req) => {
    await setClock(req.body.offsetSeconds);
    return readClock();
  });

  const dataTags = ['Test data'];
  const Made = Type.Object({
    user: UserOut, email: Type.String(), password: Type.String(), token: Type.String({ description: 'Bearer token, valid one hour' }),
    cookie: Type.Object({ name: Type.String(), value: Type.String() }, { description: 'Session cookie for a browser context' }), csrfToken: Type.String(),
    totpSecret: Type.Union([Type.String(), Type.Null()]),
  });

  app.post('/users', { schema: {
    tags: dataTags, summary: 'Make a user that only your test knows', description: 'The email is unique. Logs in at once: use the token for the API, or the cookie and csrfToken in a browser.',
    body: Type.Object({ role: Type.Optional(Type.Enum([...ROLES])), name: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })), confirmed: Type.Optional(Type.Boolean()), twoFactor: Type.Optional(Type.Boolean()) }, { additionalProperties: false }),
    response: { 201: Made, '4xx': Err },
  } }, async (req, reply) => reply.code(201).send(await createUser(req.body ?? {})));

  app.post('/products', { schema: {
    tags: dataTags, summary: 'Make a product that only your test uses', description: 'Its own stock means parallel tests never take each other\'s items.',
    body: Type.Object({
      name: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })), description: Type.Optional(Type.String({ maxLength: 2000 })), category: Type.Optional(Type.String({ minLength: 1, maxLength: 60 })),
      priceCents: Type.Optional(Type.Integer({ minimum: 1, maximum: 10_000_000 })), stock: Type.Optional(Type.Integer({ minimum: 0, maximum: 100_000 })),
    }, { additionalProperties: false }),
    response: { 201: Product, '4xx': Err },
  } }, async (req, reply) => reply.code(201).send(await createProduct(req.body ?? {})));

  app.post('/orders', { schema: {
    tags: dataTags, summary: 'Write an order directly', description: 'No payment and no change to stock. Use it to set up order history, returns and invoices quickly.',
    body: Type.Object({
      userId: Type.Integer(), items: Type.Array(Type.Object({ productId: Type.Integer(), qty: Type.Integer({ minimum: 1, maximum: 99 }) }), { minItems: 1, maxItems: 50 }),
      status: Type.Optional(Status), currency: Type.Optional(Currency), deliveredDaysAgo: Type.Optional(Type.Integer({ minimum: 0, maximum: 3650, description: 'For delivered orders' })),
    }, { additionalProperties: false }),
    response: { 201: Order, '4xx': Err },
  } }, async (req, reply) => reply.code(201).send(await createOrder(req.body)));

  app.post('/provider-states', { schema: {
    tags: dataTags, summary: 'Set up a provider state for contract tests',
    description: `For Pact provider verification. States: ${Object.keys(PROVIDER_STATES).map((s) => `"${s}"`).join(', ')}. The answer holds the ids the contract needs. Teardown does nothing; reset instead.`,
    body: Type.Object({ state: Type.String(), params: Type.Optional(Type.Record(Type.String(), Type.Unknown())), action: Type.Optional(Type.Enum(['setup', 'teardown'])), consumer: Type.Optional(Type.String()) }),
    response: { 200: Type.Record(Type.String(), Type.Unknown()), '4xx': Err },
  } }, async (req) => {
    const { state, params = {}, action = 'setup' } = req.body;
    const setup = PROVIDER_STATES[state];
    if (!setup) throw new HttpError(400, 'unknown_state', `Unknown provider state "${state}". Known: ${Object.keys(PROVIDER_STATES).join(', ')}.`);
    return action === 'teardown' ? {} : setup(params);
  });

  const Faults = Type.Object({
    down: Type.Boolean({ description: 'Refuse and close every connection' }),
    latencyMs: Type.Integer({ minimum: 0, maximum: 30_000, description: 'Added to every answer' }), jitterMs: Type.Integer({ minimum: 0, maximum: 30_000, description: 'Random part of latencyMs' }),
    stallMs: Type.Integer({ minimum: 0, maximum: 60_000, description: 'No data gets through, and connections close after this long. 0 is off.' }),
  });
  const Network = Type.Object(Object.fromEntries(TARGETS.map((t) => [t, Faults])));

  app.get('/network', { schema: { tags: ['Lab'], summary: 'Network faults between the app and its services', response: { 200: Network, '4xx': Err } } }, async () => readFaults());

  app.put('/network/:target', { schema: {
    tags: ['Lab'], summary: 'Break the connection to the database or the payment provider',
    description: 'Made by the toxiproxy container on real connections. Affects the whole app, including requests with X-Lab-Flags. The Lab reset clears it.',
    params: Type.Object({ target: Type.Enum(TARGETS) }), body: Type.Partial(Faults, { additionalProperties: false }), response: { 200: Network, '4xx': Err },
  } }, async (req) => setFaults(req.params.target as Target, req.body));

  app.post('/reset', { schema: {
    tags: ['Lab'], summary: 'Restore the seed data and turn all defects off', description: 'Ends every session.',
    response: { 200: Flags, '4xx': Err },
  } }, async () => {
    // First, because the reset needs the database.
    await clearFaults();
    await resetLab();
    await setClock(0);
    await reset();
    return flagsForApp();
  });
};
export default lab;
