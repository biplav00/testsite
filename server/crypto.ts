import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { nowMs } from './clock.ts';

const scryptAsync = promisify(scrypt) as (password: string, salt: string, length: number) => Promise<Buffer>;
export const randomToken = () => randomBytes(24).toString('base64url');

export async function hashPassword(password: string) {
  const salt = randomToken();
  return `${salt}:${(await scryptAsync(password, salt, 32)).toString('hex')}`;
}

export async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scryptAsync(password, salt, 32), Buffer.from(hash, 'hex'));
}

export const hmac = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest();

export function sameBytes(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}

const JWT_SECRET = process.env.JWT_SECRET || randomToken();
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
type Claims = { sub: number; v?: number; exp: number };

export function signJwt(claims: Claims) {
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`;
  return `${body}.${hmac(body, JWT_SECRET).toString('base64url')}`;
}

export function verifyJwt(token: string, allowUnsigned: boolean): (Claims & { signed: boolean }) | null {
  const [head, payload, signature] = token.split('.');
  try {
    const { alg } = JSON.parse(Buffer.from(head, 'base64url').toString());
    const signed = alg === 'HS256' && sameBytes(Buffer.from(signature, 'base64url'), hmac(`${head}.${payload}`, JWT_SECRET));
    if (!signed && !(allowUnsigned && alg === 'none')) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return Number.isInteger(claims.sub) && claims.exp > nowMs() / 1000 ? { ...claims, signed } : null;
  } catch {
    return null;
  }
}
