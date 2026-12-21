export type OrderStatus = 'paid' | 'shipped' | 'delivered' | 'cancelled';

const NEXT: Record<OrderStatus, OrderStatus[]> = { paid: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [] };
export const canChange = (from: OrderStatus, to: OrderStatus) => NEXT[from].includes(to);
