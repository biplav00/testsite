import type { FastifyReply } from 'fastify';
import { randomToken } from '../crypto.ts';
import { query } from '../db.ts';

export async function startSession(reply: FastifyReply, userId: number) {
  const [id, csrf] = [randomToken(), randomToken()];
  await query('DELETE FROM sessions WHERE expires_at < app_now()');
  await query(`INSERT INTO sessions VALUES ($1, $2, $3, app_now() + interval '7 days')`, [id, userId, csrf]);
  reply.setCookie('sid', id, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400 });
  return csrf;
}
