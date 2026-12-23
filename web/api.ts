import type { Currency } from './i18n.ts';

export type User = { id: number; email: string; name: string; role: 'customer' | 'admin' | 'support' | 'warehouse'; twoFactor: boolean };
export type Product = { id: number; sku: string; name: string; description: string; category: string; priceCents: number; currency: Currency; stock: number; rating: number; reviewCount: number };
export type Review = { id: number; author: string; rating: number; body: string; createdAt: string };
export type Return = { id: number; orderId: number; status: string; reason: string; refundCents: number | null; currency: Currency; createdAt: string; items: { orderItemId: number; name: string; qty: number }[] };
export type Cart = { discountCodes: string[]; items: { productId: number; name: string; priceCents: number; qty: number; stock: number }[]; currency: Currency; subtotalCents: number; discountCents: number; deliveryCents: number; totalCents: number };
export type Order = { id: number; userId: number; status: string; currency: Currency; subtotalCents: number; discountCents: number; deliveryCents: number; totalCents: number; refundedCents: number; deliverySlot: string | null; discountCode: string | null; createdAt: string };
export type FullOrder = Order & { address: { name: string; line1: string; city: string; postcode: string }; items: { id: number; productId: number | null; name: string; priceCents: number; qty: number }[]; returns: Pick<Return, 'id' | 'status' | 'reason' | 'refundCents' | 'createdAt' | 'items'>[] };
export type Flag = { key: string; group: string; name: string; description: string; on: boolean; perRequest: boolean };
export type LabFlags = { flags: Flag[]; mysteryLeft: number };
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let csrf: string | null = null;
export const setCsrf = (token: string | null) => { csrf = token; };

export async function api<T = void>(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...(body && !form ? { 'content-type': 'application/json' } : {}), ...(csrf ? { 'x-csrf-token': csrf } : {}), ...headers },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', 'The shop could not be reached. Check your connection and try again.');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* handled as an unknown error below */ }
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'unknown', data?.error?.message ?? 'Something went wrong. Try again.');
  return data;
}
