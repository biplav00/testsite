import type { Permission } from './permissions.ts';

export type OrderStatus = 'pending' | 'payment_failed' | 'paid' | 'shipped' | 'delivered' | 'cancelled';

/** What staff may do. Only the payment provider moves an order out of pending. */
const NEXT: Record<OrderStatus, OrderStatus[]> = { pending: [], payment_failed: [], paid: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [] };
export const permissionFor = (to: OrderStatus): Permission => (to === 'cancelled' ? 'orders:cancel' : 'orders:ship');
export const canChange = (from: OrderStatus, to: OrderStatus) => NEXT[from].includes(to);
