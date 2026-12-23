import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import Type, { type TSchema } from 'typebox';
import { HttpError } from './errors.ts';
import { can, ROLES, type Permission, type Role as RoleName } from './domain/permissions.ts';
import { isOn, type FlagKey } from './flags.ts';

type Guard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

export type User = { id: number; email: string; name: string; role: RoleName; twoFactor: boolean };
export const USER_COLUMNS = 'id, email, name, role, totp_enabled AS "twoFactor"';

declare module 'fastify' {
  interface FastifyContextConfig {
    login?: boolean;
  }
  interface FastifyRequest {
    labFlags: Set<FlagKey> | null;
    user: User | null;
    session: { id: string; csrf: string } | null;
  }
}

export async function requireUser(req: FastifyRequest, _reply: FastifyReply) {
  if (!req.user) throw new HttpError(401, 'unauthenticated', 'Log in to do this.');
}

export function requirePermission(user: User, permission: Permission) {
  if (can(user.role, permission) || (user.role !== 'customer' && isOn('staff_permissions_off'))) return;
  throw new HttpError(403, 'forbidden', 'Your role does not allow this.');
}

/** Route options for staff routes: login plus one permission. */
export const allow = (permission: Permission) => guarded(async (req, reply) => {
  await requireUser(req, reply);
  requirePermission(req.user!, permission);
});

/** Marks a route as needing login, both for the server and in the OpenAPI spec. */
export const guarded = (check: Guard) => ({ preValidation: check, config: { login: true } });

/** Does the same for every route added to this plugin afterwards. */
export function guard(app: FastifyInstance<any, any, any, any, any>, check: Guard) {
  app.addHook('preValidation', check);
  app.addHook('onRoute', (route: { config?: object }) => { route.config = { ...route.config, login: true }; });
}

/** Refuses browser requests that come from another website. */
export function requireSameOrigin(req: FastifyRequest) {
  const { origin } = req.headers;
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) {
    throw new HttpError(403, 'cross_origin', 'Requests from other websites are not accepted here.');
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Schemas shared by routes. They validate input, shape output and become the OpenAPI spec.
export const Err = Type.Object(
  { error: Type.Object({ code: Type.String(), message: Type.String() }, { additionalProperties: true }) },
  { description: 'Error' },
);
export const Id = Type.Object({ id: Type.Integer({ minimum: 1, maximum: 2147483647 }) });
export const Paging = {
  page: Type.Integer({ minimum: 1, maximum: 100000, default: 1 }),
  pageSize: Type.Integer({ minimum: 1, maximum: 100, default: 24 }),
};
export const Page = <T extends TSchema>(item: T) =>
  Type.Object({ items: Type.Array(item), total: Type.Integer(), page: Type.Integer(), pageSize: Type.Integer() });
export const Empty = Type.Null({ description: 'Done' });
export const Role = Type.Enum([...ROLES]);
export const UserOut = Type.Object({ id: Type.Integer(), email: Type.String(), name: Type.String(), role: Role, twoFactor: Type.Boolean() });
export const Status = Type.Enum(['pending', 'paid', 'payment_failed', 'shipped', 'delivered', 'cancelled']);

export const Currency = Type.Enum(['USD', 'EUR'], { default: 'USD' });
export const Region = Type.Enum(['mainland', 'islands', 'international'], { default: 'mainland' });

const time = Type.String({ format: 'date-time' });
export const Product = Type.Object({
  id: Type.Integer(), sku: Type.String(), name: Type.String(), description: Type.String(), category: Type.String(),
  priceCents: Type.Integer(), currency: Currency, stock: Type.Integer(), createdAt: time,
  rating: Type.Number(), reviewCount: Type.Integer(),
});
export const Review = Type.Object({
  id: Type.Integer(), author: Type.String(), rating: Type.Integer(), body: Type.String(), createdAt: time,
});
const orderFields = {
  id: Type.Integer(), userId: Type.Integer(), status: Status, currency: Currency,
  subtotalCents: Type.Integer(), discountCents: Type.Integer(), deliveryCents: Type.Integer(), refundedCents: Type.Integer(),
  totalCents: Type.Integer(), discountCode: Type.Union([Type.String(), Type.Null()]), createdAt: time,
  deliverySlot: Type.Union([time, Type.Null()], { description: 'Start of the two-hour delivery window, if one was chosen' }),
};
export const OrderSummary = Type.Object(orderFields);
export const Address = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 100 }), line1: Type.String({ minLength: 1, maxLength: 200 }),
  city: Type.String({ minLength: 1, maxLength: 100 }), postcode: Type.String({ minLength: 3, maxLength: 12 }), region: Region,
});
export const ReturnStatus = Type.Enum(['requested', 'approved', 'rejected']);
export const Order = Type.Object({
  ...orderFields,
  address: Address,
  items: Type.Array(Type.Object({
    id: Type.Integer(), productId: Type.Union([Type.Integer(), Type.Null()]), name: Type.String(), priceCents: Type.Integer(), qty: Type.Integer(),
  })),
  returns: Type.Array(Type.Object({
    id: Type.Integer(), status: ReturnStatus, reason: Type.String(), refundCents: Type.Union([Type.Integer(), Type.Null()]), createdAt: time,
    items: Type.Array(Type.Object({ orderItemId: Type.Integer(), qty: Type.Integer() })),
  })),
});
export const ORDER_COLUMNS = `id, user_id AS "userId", status, currency, delivery_cents AS "deliveryCents", refunded_cents AS "refundedCents", subtotal_cents AS "subtotalCents", discount_cents AS "discountCents",
  total_cents AS "totalCents", discount_code AS "discountCode", created_at AS "createdAt", delivery_slot AS "deliverySlot"`;
