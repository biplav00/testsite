import { createHash } from 'node:crypto';
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import Type from 'typebox';
import { hashPassword, hmac, randomToken, sameBytes } from '../crypto.ts';
import { query } from '../db.ts';
import { isOn } from '../flags.ts';
import { startSession } from '../services/sessions.ts';

const PUBLIC_URL = process.env.OAUTH_PUBLIC_URL || 'http://localhost:9090';
const PRIVATE_URL = process.env.OAUTH_URL || 'http://127.0.0.1:9090';
const CLIENT = { id: 'shop', secret: process.env.OAUTH_SECRET || 'shop-secret' };
const COOKIE = { path: '/api/auth/oauth', httpOnly: true, sameSite: 'lax', maxAge: 600 } as const;

type Identity = { iss: string; aud: string; exp: number; nonce: string; sub: string; email: string; email_verified: boolean; name: string };

/** Checks the signature before reading anything else. */
function readIdToken(token: string): Identity | null {
  const [head, payload, signature] = token.split('.');
  if (!signature || !sameBytes(Buffer.from(signature, 'base64url'), hmac(`${head}.${payload}`, CLIENT.secret))) return null;
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Identity;
  return claims.iss === PUBLIC_URL && claims.aud === CLIENT.id && claims.exp > Date.now() / 1000 ? claims : null;
}

/** Finds the account for an identity, linking or creating one. Returns an error code if that would be unsafe. */
async function findUser(who: Identity): Promise<number | string> {
  const [known] = await query('SELECT id, totp_enabled FROM users WHERE oauth_subject = $1', [who.sub]);
  if (known) return known.totp_enabled ? 'oauth_two_factor' : known.id;
  // Without this, anyone could claim someone else's address at the provider and get their account.
  if (!who.email_verified) return 'oauth_unverified';
  const [sameEmail] = await query('SELECT id, totp_enabled FROM users WHERE email = $1', [who.email.toLowerCase()]);
  if (sameEmail?.totp_enabled) return 'oauth_two_factor';
  if (sameEmail) {
    await query('UPDATE users SET oauth_subject = $2, confirmed = true WHERE id = $1', [sameEmail.id, who.sub]);
    return sameEmail.id;
  }
  const [created] = await query(`INSERT INTO users (email, name, password_hash, confirmed, oauth_subject) VALUES ($1, $2, $3, true, $4) RETURNING id`,
    [who.email.toLowerCase(), who.name, await hashPassword(randomToken()), who.sub]);
  return created.id;
}

const oauth: FastifyPluginAsyncTypebox = async (app) => {
  const tags = ['Accounts'];
  const Redirect = { 302: Type.Null({ description: 'Redirect' }) };

  app.get('/start', { schema: { tags, summary: 'Send the browser to the sign-in provider', response: Redirect } }, async (req, reply) => {
    const [state, nonce, verifier] = [randomToken(), randomToken(), randomToken() + randomToken()];
    reply.setCookie('oauth', [state, nonce, verifier].join('.'), COOKIE);
    const url = new URL('/oauth/authorize', PUBLIC_URL);
    // PKCE alone would also stop a stolen code, so the defect has to leave it out too.
    const pkce: Record<string, string> = isOn('oauth_state_off') ? {} : { code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
    url.search = new URLSearchParams({
      client_id: CLIENT.id, response_type: 'code', redirect_uri: `http://${req.headers.host}/api/auth/oauth/callback`, state, nonce, ...pkce,
    }).toString();
    return reply.redirect(url.href);
  });

  app.get('/callback', { schema: {
    tags, summary: 'Finish signing in', querystring: Type.Object({ code: Type.Optional(Type.String()), state: Type.Optional(Type.String()), error: Type.Optional(Type.String()) }), response: Redirect,
  } }, async (req, reply) => {
    const fail = (code: string) => reply.redirect(`/login?error=${code}`);
    const [state, nonce, verifier] = (req.cookies.oauth ?? '').split('.');
    reply.clearCookie('oauth', { path: COOKIE.path });
    const checked = !isOn('oauth_state_off');
    // The state proves that this browser started the sign-in.
    if (checked && (!state || state !== req.query.state)) return fail('oauth_state');
    if (req.query.error || !req.query.code) return fail('oauth_cancelled');
    let who: Identity | null = null;
    try {
      const res = await fetch(`${PRIVATE_URL}/oauth/token`, { method: 'POST', signal: AbortSignal.timeout(5000), body: new URLSearchParams({
        grant_type: 'authorization_code', code: req.query.code, client_id: CLIENT.id, client_secret: CLIENT.secret,
        redirect_uri: `http://${req.headers.host}/api/auth/oauth/callback`, code_verifier: verifier ?? '',
      }) });
      if (res.ok) who = readIdToken(((await res.json()) as { id_token: string }).id_token);
    } catch (err) { req.log.error(err); }
    if (!who || (checked && who.nonce !== nonce)) return fail('oauth_failed');
    const result = await findUser(who);
    if (typeof result === 'string') return fail(result);
    await startSession(reply, result);
    return reply.redirect('/');
  });
};
export default oauth;
