import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { readClock, setClock } from '../clock.ts';
import { FLAGS, flagsForApp, flagsForRequest, guessMystery, pageFlags, resetLab, revealMystery, setFlags, settings, startMystery, type FlagKey } from '../flags.ts';
import { HttpError } from '../errors.ts';
import { Err, requireSameOrigin } from '../http.ts';
import { reset } from '../seed.ts';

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

  app.post('/reset', { schema: {
    tags: ['Lab'], summary: 'Restore the seed data and turn all defects off', description: 'Ends every session.',
    response: { 200: Flags, '4xx': Err },
  } }, async () => {
    await resetLab();
    await setClock(0);
    await reset();
    return flagsForApp();
  });
};
export default lab;
