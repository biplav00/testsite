import { createHmac } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

export const toBase32 = (bytes: Buffer) =>
  [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('').match(/.{1,5}/g)!.map((bits) => ALPHABET[parseInt(bits.padEnd(5, '0'), 2)]).join('');

const fromBase32 = (text: string) =>
  Buffer.from([...text].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g)!.map((bits) => parseInt(bits, 2)));

/** The six-digit code of an authenticator app (RFC 6238, SHA-1, 30 seconds). */
export function totp(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The time step a code belongs to, or null. Allows one step of clock drift and refuses steps already used. */
export function matchTotp(secret: string, code: string, lastStep: number, now = Date.now()) {
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  return [current, current - 1, current + 1].find((step) => step > lastStep && totp(secret, step) === code) ?? null;
}
