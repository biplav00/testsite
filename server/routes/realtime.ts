import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { hmac, sameBytes } from '../crypto.ts';
import { query } from '../db.ts';
import { events, WEBHOOK_SECRET, type StatusEvent } from '../events.ts';
import { Empty, Err, HttpError, requireUser } from '../http.ts';

const realtime: FastifyPluginAsyncTypebox = async (app) => {
  app.get('/ws', {
    websocket: true,
    schema: { hide: true },
    preValidation: async (req, reply) => {
      const { origin } = req.headers;
      // Browsers send cookies on cross-site WebSockets, so another site could otherwise listen in.
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) throw new HttpError(403, 'cross_origin', 'This page may not connect.');
      await requireUser(req, reply);
    },
  }, (socket, req) => {
    const userId = req.user!.id;
    const send = (event: StatusEvent) => { if (event.userId === userId) socket.send(JSON.stringify(event)); };
    events.on('status', send);
    socket.on('close', () => events.off('status', send));
    socket.on('error', () => socket.terminate());
    socket.send(JSON.stringify({ type: 'connected' }));
  });

  // The signature covers the exact bytes sent, so this route needs the raw body.
  await app.register(async (raw) => {
    raw.removeContentTypeParser('application/json');
    raw.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    raw.post('/webhooks/receiver', { schema: {
      tags: ['Realtime'], summary: 'Built-in webhook receiver',
      description: 'Expects X-Webhook-Signature: the hex HMAC-SHA256 of the raw body, keyed with WEBHOOK_SECRET.',
      response: { 204: Empty, '4xx': Err },
    } }, async (req, reply) => {
      const body = String(req.body ?? '');
      const signature = Buffer.from(String(req.headers['x-webhook-signature'] ?? ''), 'hex');
      if (!sameBytes(signature, hmac(body, WEBHOOK_SECRET))) throw new HttpError(401, 'invalid_signature', 'The webhook signature is wrong.');
      const payload = JSON.parse(body);
      await query('INSERT INTO webhook_deliveries (event, payload) VALUES ($1, $2)', [String(payload.type), body]);
      return reply.code(204).send(null);
    });
  });
};
export default realtime;
