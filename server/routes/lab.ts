import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { FLAGS, flagsForApp, flagsForRequest, resetLab, setFlags, settings, type FlagKey } from '../flags.ts';
import { Err, HttpError } from '../http.ts';
import { reset } from '../seed.ts';

const Flags = Type.Object({ flags: Type.Array(Type.Object({
  key: Type.String(), group: Type.String(), name: Type.String(), description: Type.String(), on: Type.Boolean(), perRequest: Type.Boolean(),
})) });
const Changes = Type.Object(
  Object.fromEntries(Object.keys(FLAGS).map((key) => [key, Type.Optional(Type.Boolean())])),
  { additionalProperties: false },
);

const percent = Type.Integer({ minimum: 0, maximum: 100 });
const ms = Type.Integer({ minimum: 0, maximum: 30_000 });
const Settings = Type.Object({ latencyMinMs: ms, latencyMaxMs: ms, errorPercent: percent, dropPercent: percent });

const lab: FastifyPluginAsyncTypebox = async (app) => {
  // No login here, so tests can call it freely. Other websites still must not.
  app.addHook('onRequest', async (req) => {
    const { origin } = req.headers;
    if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) {
      throw new HttpError(403, 'cross_origin', 'The Lab only accepts requests from this site or from outside a browser.');
    }
  });

  app.get('/flags', { schema: { tags: ['Lab'], summary: 'List all defects', description: 'With an X-Lab-Flags header, shows what that request sees.', response: { 200: Flags } } },
    async () => ({ flags: flagsForRequest() }));

  app.put('/flags', { schema: {
    tags: ['Lab'], summary: 'Turn defects on or off', description: 'Flags you leave out keep their value.',
    body: Changes, response: { 200: Flags, '4xx': Err },
  } }, async (req) => {
    await setFlags(req.body as Partial<Record<FlagKey, boolean>>);
    return { flags: flagsForApp() };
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

  app.post('/reset', { schema: {
    tags: ['Lab'], summary: 'Restore the seed data and turn all defects off', description: 'Ends every session.',
    response: { 200: Flags, '4xx': Err },
  } }, async () => {
    await resetLab();
    await reset();
    return { flags: flagsForApp() };
  });
};
export default lab;
