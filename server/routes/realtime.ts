import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { hmac, sameBytes } from '../crypto.ts';
import { query } from '../db.ts';
import { events, WEBHOOK_SECRET } from '../events.ts';
import { HttpError } from '../errors.ts';
import { isOn } from '../flags.ts';
import { PAYMENT_SECRET } from '../payments.ts';
import { settle } from '../services/orders.ts';
import { Empty, Err, requireSameOrigin, requireUser } from '../http.ts';

const realtime: FastifyPluginAsyncTypebox = async (app) => {
  // With `websocket: true` the plugin would hide this route from the API docs.
  app.route({
    method: 'GET', url: '/ws',
    config: { login: true },
    schema: {
      tags: ['Realtime'], summary: 'Live events (WebSocket)',
      description: `Connect with ws://, not a normal GET, so "Try it out" can't open it. Browsers must connect from the shop's own address. The server sends JSON messages and ignores anything it receives:

- \`{"type": "connected"}\` once, when the connection is ready
- \`{"type": "order.status", "orderId": 1, "userId": 4, "status": "shipped"}\` to the owner of the order
- \`{"type": "chat.message", "message": {…}}\` to the customer in the chat and to staff who answer chats. The message has the same fields as in GET /api/support/messages.`,
      response: { 101: Type.Null({ description: 'Switched to WebSocket' }), '4xx': Err },
    },
    preValidation: async (req, reply) => {
      // Browsers send cookies on cross-site WebSockets, so another site could otherwise listen in.
      requireSameOrigin(req);
      await requireUser(req, reply);
    },
    handler: async () => { throw new HttpError(404, 'not_found', 'Connect with a WebSocket.'); },
    wsHandler: (socket, req) => {
      const user = req.user!;
      const send: Parameters<typeof events.on<'live'>>[1] = (event, mayReceive) => { if (mayReceive(user)) socket.send(JSON.stringify(event)); };
      events.on('live', send);
      socket.on('close', () => events.off('live', send));
      socket.on('error', () => socket.terminate());
      socket.send(JSON.stringify({ type: 'connected' }));
    },
  });

  // The signature covers the exact bytes sent, so this route needs the raw body.
  await app.register(async (raw) => {
    raw.removeContentTypeParser('application/json');
    raw.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    const read = (req: { body: unknown; headers: Record<string, unknown> }, header: string, secret: string, check = true) => {
      const body = String(req.body ?? '');
      const signature = Buffer.from(String(req.headers[header] ?? ''), 'hex');
      if (check && !sameBytes(signature, hmac(body, secret))) throw new HttpError(401, 'invalid_signature', 'The webhook signature is wrong.');
      try { return JSON.parse(body) ?? {}; } catch { throw new HttpError(400, 'invalid_json', 'The body is not valid JSON.'); }
    };

    raw.post('/webhooks/receiver', { schema: {
      tags: ['Realtime'], summary: 'Built-in webhook receiver',
      description: 'Expects X-Webhook-Signature: the hex HMAC-SHA256 of the raw body, keyed with WEBHOOK_SECRET.',
      response: { 204: Empty, '4xx': Err },
    } }, async (req, reply) => {
      const payload = read(req, 'x-webhook-signature', WEBHOOK_SECRET);
      await query('INSERT INTO webhook_deliveries (event, payload) VALUES ($1, $2)', [String(payload.type), JSON.stringify(payload)]);
      return reply.code(204).send(null);
    });

    raw.post('/webhooks/payments', { schema: {
      tags: ['Realtime'], summary: 'Late answers from the payment provider',
      description: 'JSON with reference and status (approved or declined). Expects X-Payment-Signature: the hex HMAC-SHA256 of the raw body, keyed with PAYMENT_SECRET. Repeats are ignored.',
      response: { 204: Empty, '4xx': Err },
    } }, async (req, reply) => {
      const { reference, status } = read(req, 'x-payment-signature', PAYMENT_SECRET, !isOn('webhook_unsigned'));
      if (!/^[0-9a-f-]{36}$/.test(String(reference)) || !['approved', 'declined'].includes(status)) throw new HttpError(400, 'invalid_event', 'Expected reference and status.');
      await settle(reference, status);
      return reply.code(204).send(null);
    });
  });
};
export default realtime;
