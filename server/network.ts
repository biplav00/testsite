// Real network faults between the app and the services it calls, made by the toxiproxy container.
import { HttpError } from './errors.ts';

const BASE = process.env.TOXIPROXY_URL;
const PROXIES = { database: 'db', payments: 'payments' } as const;
export type Target = keyof typeof PROXIES;
export const TARGETS = Object.keys(PROXIES) as Target[];
export type Faults = { down: boolean; latencyMs: number; jitterMs: number; stallMs: number };
type Proxy = { enabled: boolean; toxics: { name: string; attributes: Record<string, number> }[] };

async function call(path: string, method = 'GET', body?: object) {
  if (!BASE) throw new HttpError(503, 'no_toxiproxy', 'Network faults need the toxiproxy container, which docker compose starts.');
  const res = await fetch(BASE + path, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(3000) });
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) throw new Error(`toxiproxy answered ${res.status} to ${method} ${path}: ${await res.text()}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

export async function readFaults(): Promise<Record<Target, Faults>> {
  const proxies = (await call('/proxies')) as Record<string, Proxy>;
  return Object.fromEntries(TARGETS.map((target) => {
    const { enabled, toxics } = proxies[PROXIES[target]];
    const attr = (toxic: string, key: string) => toxics.find((t) => t.name === toxic)?.attributes[key] ?? 0;
    return [target, { down: !enabled, latencyMs: attr('lab_latency', 'latency'), jitterMs: attr('lab_latency', 'jitter'), stallMs: attr('lab_stall', 'timeout') }];
  })) as Record<Target, Faults>;
}

export async function setFaults(target: Target, changes: Partial<Faults>) {
  const next = { ...(await readFaults())[target], ...changes };
  if (next.jitterMs > next.latencyMs) throw new HttpError(400, 'invalid_range', 'jitterMs must not be more than latencyMs.');
  const proxy = `/proxies/${PROXIES[target]}`;
  await call(proxy, 'POST', { enabled: !next.down });
  for (const name of ['lab_latency', 'lab_stall']) await call(`${proxy}/toxics/${name}`, 'DELETE');
  if (next.latencyMs) await call(`${proxy}/toxics`, 'POST', { name: 'lab_latency', type: 'latency', stream: 'downstream', attributes: { latency: next.latencyMs, jitter: next.jitterMs } });
  // Data stops flowing, and the connection is closed after stallMs.
  if (next.stallMs) await call(`${proxy}/toxics`, 'POST', { name: 'lab_stall', type: 'timeout', stream: 'downstream', attributes: { timeout: next.stallMs } });
  return readFaults();
}

/** Called by the Lab reset. Without toxiproxy there is nothing to clear. */
export async function clearFaults() {
  if (BASE) await call('/reset', 'POST');
}
