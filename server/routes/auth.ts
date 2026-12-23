import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { randomBytes, randomInt } from 'node:crypto';
import Type from 'typebox';
import { checkPassword, hashPassword, randomToken, signJwt } from '../crypto.ts';
import { query, tx } from '../db.ts';
import { matchTotp, toBase32 } from '../domain/totp.ts';
import { isOn } from '../flags.ts';
import { HttpError } from '../errors.ts';
import { Empty, Err, guarded, requireUser, USER_COLUMNS, UserOut } from '../http.ts';
import { APP_URL, sendMail } from '../mail.ts';
import { nowMs } from '../clock.ts';
import { permissionsOf } from '../domain/permissions.ts';
import { startSession } from '../services/sessions.ts';

const Email = Type.String({ pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$', maxLength: 200 });
const Password = Type.String({ minLength: 8, maxLength: 200 });
const Name = Type.String({ minLength: 1, maxLength: 100 });
const Credentials = Type.Object({ email: Email, password: Type.String({ maxLength: 200 }), code: Type.Optional(Type.String({ maxLength: 10, description: 'Two-factor code, if the account uses one' })) });
const Me = Type.Object({ user: UserOut, permissions: Type.Array(Type.String()), csrfToken: Type.Union([Type.String(), Type.Null()]) });

const LIMIT = Number(process.env.LOGIN_RATE_LIMIT) || 5;
const failures = new Map<string, { count: number; until: number }>();
const dummyHash = await hashPassword(randomToken());

/** Counts an attempt before the check runs, so parallel guesses can't slip past the limit. */
function attempt(key: string) {
  const now = Date.now();
  if (failures.size > 10_000) for (const [k, f] of failures) if (f.until < now) failures.delete(k);
  let entry = failures.get(key);
  if (!entry || entry.until < now) failures.set(key, (entry = { count: 0, until: now + 60_000 }));
  if (entry.count >= LIMIT && !isOn('login_unlimited')) {
    throw new HttpError(429, 'too_many_attempts', 'Too many attempts. Wait a minute and try again.');
  }
  entry.count++;
  return entry;
}
const limitCodes = (userId: number) => attempt(`code:${userId}`);

async function login(input: { email: string; password: string; code?: string }, skipTwoFactor = false) {
  const email = input.email.toLowerCase();
  const entry = attempt(email);
  const [user] = await query('SELECT * FROM users WHERE email = $1', [email]);
  if (!user && isOn('user_enumeration')) throw new HttpError(401, 'unknown_email', 'No account uses this email address.');
  // An unknown email costs the same time as a wrong password.
  const ok = await checkPassword(input.password, user?.password_hash ?? dummyHash);
  if (!user || !ok) throw new HttpError(401, 'invalid_credentials', 'The email or password is wrong.');
  const needsCode = user.totp_enabled && !skipTwoFactor;
  // A wrong code stays counted, so codes can't be guessed either.
  if (needsCode && input.code) await useCode(user.id, input.code);
  entry.count = Math.max(0, entry.count - 1);
  if (needsCode && !input.code) throw new HttpError(401, 'two_factor_required', 'Enter the six-digit code from your authenticator app.');
  if (!user.confirmed) throw new HttpError(403, 'email_not_confirmed', 'Confirm your email address first. We sent you a link.');
  return { ...user, twoFactor: user.totp_enabled };
}

/** Accepts each code once, even if two requests send it together. */
async function useCode(userId: number, code: string) {
  const [{ totp_secret: secret, totp_last_step: last }] = await query('SELECT totp_secret, totp_last_step FROM users WHERE id = $1', [userId]);
  const step = secret && matchTotp(secret, code, Number(last));
  const used = step && (await query('UPDATE users SET totp_last_step = $2 WHERE id = $1 AND totp_last_step < $2 RETURNING id', [userId, step])).length;
  if (!used) throw new HttpError(401, 'invalid_code', 'The code is wrong or was already used.');
}

const auth: FastifyPluginAsyncTypebox = async (app) => {
  const tags = ['Accounts'];

  app.post('/signup', { schema: {
    tags, summary: 'Create an account and email a confirmation link',
    body: Type.Object({ email: Email, name: Name, password: Password }), response: { 201: UserOut, '4xx': Err },
  } }, async (req, reply) => {
    const { name, password } = req.body;
    const email = req.body.email.toLowerCase();
    const token = randomToken();
    const hash = await hashPassword(password);
    const user = await tx(async (c) => {
      const { rows } = await c.query(`INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
        ON CONFLICT DO NOTHING RETURNING ${USER_COLUMNS}`, [email, name, hash]);
      if (!rows[0]) throw new HttpError(409, 'email_taken', 'An account with this email already exists.');
      await c.query(`INSERT INTO email_tokens VALUES ($1, $2, 'confirm', app_now() + interval '1 day')`, [token, rows[0].id]);
      return rows[0];
    });
    sendMail(email, 'Confirm your email address', `Hello ${name},\n\nConfirm your email address:\n${APP_URL}/confirm?token=${token}\n`);
    return reply.code(201).send(user);
  });

  app.post('/confirm', { schema: {
    tags, summary: 'Confirm an email address', body: Type.Object({ token: Type.String() }), response: { 204: Empty, '4xx': Err },
  } }, async (req, reply) => {
    const rows = await query(`WITH t AS (DELETE FROM email_tokens WHERE token = $1 AND kind = 'confirm' AND expires_at > app_now() RETURNING user_id)
      UPDATE users SET confirmed = true FROM t WHERE id = t.user_id RETURNING id`, [req.body.token]);
    if (!rows.length) throw new HttpError(400, 'invalid_link', 'This link has expired or was already used.');
    return reply.code(204).send(null);
  });

  app.post('/login', { schema: {
    tags, summary: 'Log in with a session cookie', body: Credentials, response: { 200: Me, '4xx': Err },
  } }, async (req, reply) => {
    const user = await login(req.body);
    const csrf = await startSession(reply, user.id, req.cookies.sid);
    return { user, permissions: permissionsOf(user.role), csrfToken: csrf };
  });

  app.post('/token', { schema: {
    tags, summary: 'Get a bearer token that lasts one hour', body: Credentials,
    response: { 200: Type.Object({ token: Type.String(), expiresIn: Type.Integer() }), '4xx': Err },
  } }, async (req) => {
    const user = await login(req.body, isOn('two_factor_bypass'));
    return { token: signJwt({ sub: user.id, v: user.token_version, exp: Math.floor(nowMs() / 1000) + 3600 }), expiresIn: 3600 };
  });

  app.post('/logout', { schema: { tags, summary: 'End the session', response: { 204: Empty, '4xx': Err } } }, async (req, reply) => {
    if (req.session) await query('DELETE FROM sessions WHERE id = $1', [req.session.id]);
    return reply.clearCookie('sid', { path: '/' }).code(204).send(null);
  });

  app.get('/me', { ...guarded(requireUser), schema: {
    tags, summary: 'The logged-in user and their CSRF token', response: { 200: Me, '4xx': Err },
  } }, async (req) => ({ user: req.user!, permissions: permissionsOf(req.user!.role), csrfToken: req.session?.csrf ?? null }));

  app.patch('/me', { ...guarded(requireUser), schema: {
    tags, summary: 'Update your profile', body: Type.Object({ name: Name }), response: { 200: UserOut, '4xx': Err },
  } }, async (req) => {
    const { role } = req.body as { role?: string };
    const newRole = isOn('mass_assignment') && (role === 'admin' || role === 'customer') ? role : req.user!.role;
    const [user] = await query(`UPDATE users SET name = $2, role = $3 WHERE id = $1 RETURNING ${USER_COLUMNS}`,
      [req.user!.id, req.body.name, newRole]);
    return user;
  });

  app.post('/2fa/setup', { ...guarded(requireUser), schema: {
    tags, summary: 'Start two-factor login', description: 'Returns a secret for an authenticator app. It applies once you confirm a code.',
    response: { 200: Type.Object({ secret: Type.String(), uri: Type.String() }), '4xx': Err },
  } }, async (req) => {
    const secret = toBase32(randomBytes(20));
    const rows = await query('UPDATE users SET totp_secret = $2, totp_last_step = 0 WHERE id = $1 AND NOT totp_enabled RETURNING id', [req.user!.id, secret]);
    if (!rows.length) throw new HttpError(409, 'two_factor_on', 'Two-factor login is already on.');
    return { secret, uri: `otpauth://totp/Fernhill%20Hardware:${encodeURIComponent(req.user!.email)}?secret=${secret}&issuer=Fernhill%20Hardware` };
  });

  for (const [path, on, summary] of [['/2fa/enable', true, 'Turn two-factor login on'], ['/2fa/disable', false, 'Turn two-factor login off']] as const) {
    app.post(path, { ...guarded(requireUser), schema: {
      tags, summary, body: Type.Object({ code: Type.String({ pattern: '^\\d{6}$' }) }), response: { 200: UserOut, '4xx': Err },
    } }, async (req) => {
      limitCodes(req.user!.id);
      await useCode(req.user!.id, req.body.code);
      const [user] = await query(`UPDATE users SET totp_enabled = $2 WHERE id = $1 RETURNING ${USER_COLUMNS}`, [req.user!.id, on]);
      return user;
    });
  }

  app.post('/forgot', { schema: {
    tags, summary: 'Email a password reset link', description: 'Answers the same way whether or not the account exists.',
    body: Type.Object({ email: Email }), response: { 202: Empty, '4xx': Err },
  } }, async (req, reply) => {
    const token = isOn('weak_reset') ? String(randomInt(10_000)).padStart(4, '0') : randomToken();
    // Only the short tokens of the flag can clash; the newer one wins.
    const [user] = await query(`INSERT INTO email_tokens SELECT $1, id, 'reset', app_now() + interval '1 hour' FROM users
      WHERE email = $2 ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, expires_at = EXCLUDED.expires_at RETURNING user_id`, [token, req.body.email.toLowerCase()]);
    if (!user && isOn('user_enumeration')) throw new HttpError(404, 'unknown_email', 'No account uses this email address.');
    if (user) sendMail(req.body.email.toLowerCase(), 'Reset your password', `Choose a new password:\n${APP_URL}/reset?token=${token}\n\nThe link lasts one hour.\n`);
    return reply.code(202).send(null);
  });

  app.post('/reset', { schema: {
    tags, summary: 'Set a new password', description: 'Ends every session and bearer token of the account.',
    body: Type.Object({ token: Type.String(), password: Password }), response: { 204: Empty, '4xx': Err },
  } }, async (req, reply) => {
    const hash = await hashPassword(req.body.password);
    await tx(async (c) => {
      const { rows } = await c.query(`DELETE FROM email_tokens WHERE token = $1 AND kind = 'reset' AND expires_at > app_now() RETURNING user_id`, [req.body.token]);
      if (!rows[0]) throw new HttpError(400, 'invalid_link', 'This link has expired or was already used.');
      const id = rows[0].user_id;
      await c.query('UPDATE users SET password_hash = $2, confirmed = true, token_version = token_version + 1 WHERE id = $1', [id, hash]);
      await c.query('DELETE FROM sessions WHERE user_id = $1', [id]);
      await c.query(`DELETE FROM email_tokens WHERE user_id = $1 AND kind = 'reset'`, [id]);
    });
    return reply.code(204).send(null);
  });
};
export default auth;
