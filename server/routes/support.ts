import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { Err, guard, requireUser } from '../http.ts';
import { readChat, sendChat } from '../services/chat.ts';

export const Message = Type.Object({
  id: Type.Integer(), customerId: Type.Integer(), author: Type.String(), fromStaff: Type.Boolean(), body: Type.String(), createdAt: Type.String({ format: 'date-time' }),
});

const support: FastifyPluginAsyncTypebox = async (app) => {
  guard(app, requireUser);
  const tags = ['Support chat'];

  app.get('/messages', { schema: {
    tags, summary: 'Your chat with support, oldest first', description: 'New messages also arrive on the WebSocket as chat.message events. Sort by id.',
    querystring: Type.Object({ after: Type.Integer({ minimum: 0, default: 0, description: 'Only messages with a higher id' }) }), response: { 200: Type.Array(Message), '4xx': Err },
  } }, async (req) => readChat(req.user!.id, req.query.after));

  app.post('/messages', { schema: {
    tags, summary: 'Write to support', body: Type.Object({ body: Type.String({ minLength: 1, maxLength: 1000 }) }), response: { 201: Message, '4xx': Err },
  } }, async (req, reply) => reply.code(201).send(await sendChat(req.user!.id, req.user!, req.body.body)));
};
export default support;
