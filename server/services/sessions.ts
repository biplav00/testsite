import type { FastifyReply } from 'fastify';
import { randomToken } from '../crypto.ts';
import { query } from '../db.ts';
import { isOn } from '../flags.ts';

/** requestedId is the session cookie the browser already had. Only the session_fixation defect keeps it. */
export async function startSession(reply: FastifyReply, userId: number, requestedId?: string) {
  const fixed = isOn('session_fixation') && requestedId && requestedId.length <= 100 ? requestedId : null;
  const [id, csrf] = [fixed ?? randomToken(), randomToken()];
  await query('DELETE FROM sessions WHERE expires_at < app_now()');
  await query(`INSERT INTO sessions VALUES ($1, $2, $3, app_now() + interval '7 days')
    ON CONFLICT (id) DO UPDATE SET user_id = EXCLUDED.user_id, csrf = EXCLUDED.csrf, expires_at = EXCLUDED.expires_at`, [id, userId, csrf]);
  // Other sites only get the cookie with SameSite=None, which the open CORS defect needs to be exploitable.
  const sameSite = isOn('cors_open') ? { sameSite: 'none', secure: true } as const : { sameSite: 'lax' } as const;
  reply.setCookie('sid', id, { path: '/', httpOnly: true, maxAge: 7 * 86400, ...sameSite });
  return csrf;
}
