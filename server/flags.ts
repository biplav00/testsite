import { AsyncLocalStorage } from 'node:async_hooks';
import { query } from './db.ts';
import { HttpError } from './errors.ts';

type Flag = { group: string; name: string; description: string };

export const FLAGS = {
  discount_rounding: { group: 'Functional', name: 'Wrong discount rounding', description: 'Discounts are rounded down for each unit instead of once on the subtotal, so some totals are a few cents too high.' },
  broken_pagination: { group: 'Functional', name: 'Broken pagination', description: 'From page 2 on, product lists start one item early: one product repeats and the last one never appears.' },
  duplicate_order: { group: 'Functional', name: 'Duplicate order on double click', description: 'The Place order button stays active, payment takes half a second, and the Idempotency-Key header is ignored.' },

  refund_full_price: { group: 'Functional', name: 'Refunds ignore discounts', description: 'Approved returns pay back the full price, even if the order had a discount.' },
  hold_leak: { group: 'Functional', name: 'Stock holds never end', description: 'Items held at checkout stay blocked for other shoppers after the ten minutes are over.' },
  contract_break: { group: 'Functional', name: 'Broken API v2 contract', description: 'API v2 products lose their sku, and price.amount becomes a number instead of text.' },
  stale_suggestions: { group: 'Functional', name: 'Stale search suggestions', description: 'Search suggestions for shorter text answer later, and the page shows whichever answer comes last, so typing fast leaves the wrong list.' },
  toast_too_fast: { group: 'Functional', name: 'Toasts vanish too fast', description: 'Pop-up messages disappear after 0.8 seconds instead of 6, too fast to read or to check in a test.' },
  slot_dst_bug: { group: 'Functional', name: 'Delivery slots ignore clock changes', description: 'Delivery days are counted as 24 hours from the first one, so after the clocks change every slot is an hour off.' },
  slot_timezone_bug: { group: 'Functional', name: 'Delivery slots in the wrong time zone', description: "The checkout shows delivery slots in the browser's time zone while still calling it UK time." },
  chat_out_of_order: { group: 'Functional', name: 'Chat messages out of order', description: 'Live chat messages arrive after random delays, so quick ones can swap places.' },

  latency: { group: 'Resilience', name: 'Added latency', description: 'Every API request waits a little longer: 0.5 to 2 seconds unless you change it.' },
  random_errors: { group: 'Resilience', name: 'Random 500 errors', description: 'Some API requests fail with a 500: 20% unless you change it.' },
  dropped_connections: { group: 'Resilience', name: 'Dropped connections', description: 'Some API requests have their connection closed without a response: 10% unless you change it.' },

  double_charge: { group: 'Resilience', name: 'Retries charge twice', description: 'A repeated payment call uses a new idempotency key. Pay with card 4000000000000127 to be charged twice.' },

  n_plus_one: { group: 'Performance', name: 'N+1 queries', description: 'Product lists load ratings with one query per product instead of one for the page.' },
  redos: { group: 'Performance', name: 'Slow search check (ReDoS)', description: 'Product searches are checked with a regular expression that backtracks for seconds on text like "aaaaaaaaaaaaaaaaaaaaaaaaaaaa!". The app has one CPU, so every other request waits too. The first time is the slowest.' },
  missing_index: { group: 'Performance', name: 'Missing index', description: 'Drops the index on reviews.product_id, so every rating lookup scans the whole table.' },
  memory_leak: { group: 'Performance', name: 'Memory leak', description: 'Each product detail request keeps 256 KB forever. The app restarts when it reaches its memory limit, which also turns all flags off.' },
  oversell: { group: 'Performance', name: 'Oversell race', description: 'Checkout reads stock and writes it back without a lock, so simultaneous buyers can buy the same unit.' },

  sql_injection: { group: 'Security', name: 'SQL injection', description: 'The q parameter of GET /api/products is pasted into the SQL. It runs as a read-only role that can also read user names, emails and roles.' },
  stored_xss: { group: 'Security', name: 'Stored XSS', description: 'Review text is rendered as HTML, and the Content-Security-Policy header is not sent.' },
  idor: { group: 'Security', name: "Read other people's orders", description: 'GET /api/orders/:id does not check who owns the order.' },
  mass_assignment: { group: 'Security', name: 'Role change through profile', description: 'PATCH /api/auth/me accepts a role field, so a customer can become an admin.' },
  jwt_none: { group: 'Security', name: 'Unsigned tokens accepted', description: 'Bearer tokens with "alg": "none" are trusted without a signature.' },
  csrf_off: { group: 'Security', name: 'No CSRF check', description: 'Cookie-authenticated writes work without the X-CSRF-Token header. Attack it from a page on another localhost port.' },
  login_unlimited: { group: 'Security', name: 'No login rate limit', description: 'Failed logins are never blocked, so passwords can be guessed.' },
  verbose_errors: { group: 'Security', name: 'Detailed errors', description: 'Error responses include the stack trace and database details.' },

  open_redirect: { group: 'Security', name: 'Open redirect', description: 'After login, the next parameter can send people to another website.' },
  unsafe_upload: { group: 'Security', name: 'Unsafe file upload', description: 'Product images can be any file, and are served with the type the uploader claimed and no Content-Security-Policy. HTML files run scripts.' },
  weak_reset: { group: 'Security', name: 'Weak password reset links', description: 'Reset links use a four-digit number, so they can be guessed.' },
  two_factor_bypass: { group: 'Security', name: 'Two-factor login skipped', description: 'POST /api/auth/token does not ask for the two-factor code.' },

  staff_permissions_off: { group: 'Security', name: 'Staff roles not checked', description: 'Any staff role can use every admin route, so the warehouse can manage users.' },
  oauth_state_off: { group: 'Security', name: 'Sign-in state not checked', description: 'Sign-in runs without state, nonce and PKCE checks, so the callback accepts a code from any browser, so an attacker can log someone into the wrong account.' },
  graphql_no_limit: { group: 'Security', name: 'No GraphQL depth limit', description: 'GraphQL queries can nest without limit and overload the database.' },
  webhook_unsigned: { group: 'Security', name: 'Unsigned payment webhooks', description: 'Payment webhooks are trusted without a signature, so anyone who knows the reference can mark an order as paid. Staff can read references in the payment provider.' },

  cors_open: { group: 'Security', name: 'CORS open to every site', description: 'Any website may read API answers with the visitor\'s cookie, including the CSRF token. Log in again after turning it on, so the cookie is sent to other sites.' },
  clickjacking: { group: 'Security', name: 'Pages can be framed', description: 'Other websites may show the shop in a frame, so they can trick people into clicking its buttons.' },
  user_enumeration: { group: 'Security', name: 'Reveals which emails have accounts', description: 'Login and password reset say when no account uses an email address.' },
  cache_private: { group: 'Security', name: 'Private answers cached', description: 'Your account, cart and orders may be cached by the browser and proxies for ten minutes, so the next person on the computer can see them.' },
  session_fixation: { group: 'Security', name: 'Session fixation', description: 'Logging in keeps the session cookie the browser already had, so whoever planted it is logged in too.' },

  missing_labels: { group: 'Accessibility and visual', name: 'Missing labels', description: 'Form fields lose their labels, and images lose their alt text.' },
  poor_contrast: { group: 'Accessibility and visual', name: 'Poor contrast', description: 'Text and buttons become too pale to read easily.' },
  focus_order: { group: 'Accessibility and visual', name: 'Broken focus order', description: 'Tab jumps between fields in the wrong order, and the focus outline is hidden.' },
  layout_shift: { group: 'Accessibility and visual', name: 'Layout shift', description: 'A banner pushes the page down shortly after it loads.' },
} satisfies Record<string, Flag>;

export type FlagKey = keyof typeof FLAGS;

/** These change shared state, so one request can't have them alone. */
const APP_WIDE: FlagKey[] = ['missing_index', 'memory_leak'];
const isFlag = (key: string): key is FlagKey => Object.hasOwn(FLAGS, key);

/** The only flags the pages need to know about. */
const PAGE_FLAGS: FlagKey[] = ['stale_suggestions', 'toast_too_fast', 'slot_timezone_bug', 'duplicate_order', 'stored_xss', 'open_redirect', 'missing_labels', 'poor_contrast', 'focus_order', 'layout_shift'];

const appFlags = new Set<FlagKey>();
/** On, but not shown in the flag list. */
const mystery = new Set<FlagKey>();
/** Flags of the current request when it sent X-Lab-Flags. They replace the app-wide ones. */
export const requestFlags = new AsyncLocalStorage<Set<FlagKey> | null>();
export function isOn(key: FlagKey) {
  const own = APP_WIDE.includes(key) ? null : requestFlags.getStore();
  return own ? own.has(key) : appFlags.has(key) || mystery.has(key);
}

export function parseFlagHeader(header: string | string[] | undefined) {
  if (header === undefined) return null;
  const keys = String(header).split(',').map((k) => k.trim()).filter(Boolean);
  for (const key of keys) {
    if (!isFlag(key)) throw new HttpError(400, 'unknown_flag', `X-Lab-Flags: there is no flag called ${key}.`);
    if (APP_WIDE.includes(key)) throw new HttpError(400, 'app_wide_flag', `X-Lab-Flags: ${key} affects the whole app. Use PUT /api/lab/flags.`);
  }
  return new Set(keys as FlagKey[]);
}

const describe = (on: (key: FlagKey) => boolean) =>
  Object.entries(FLAGS).map(([key, f]) => ({ key, ...f, on: on(key as FlagKey), perRequest: !APP_WIDE.includes(key as FlagKey) }));
/** What this request sees, so a page opened with X-Lab-Flags shows those defects too. */
export const flagsForRequest = () => ({ flags: describe((key) => (APP_WIDE.includes(key) ? appFlags : requestFlags.getStore() ?? appFlags).has(key)), mysteryLeft: mystery.size });
export const flagsForApp = () => ({ flags: describe((key) => appFlags.has(key)), mysteryLeft: mystery.size });
export const pageFlags = () => PAGE_FLAGS.filter(isOn);

/** Turns on random defects without saying which. */
export function startMystery(count: number, group?: string) {
  const choices = (Object.keys(FLAGS) as FlagKey[]).filter((k) => !APP_WIDE.includes(k) && !appFlags.has(k) && (!group || FLAGS[k].group === group));
  if (choices.length < count) throw new HttpError(400, 'too_few_defects', `Only ${choices.length} defects can be hidden here.`);
  mystery.clear();
  while (mystery.size < count) mystery.add(choices[Math.floor(Math.random() * choices.length)]);
}

/** A right guess moves the defect to the normal list, still on. */
export function guessMystery(key: string) {
  const correct = isFlag(key) && mystery.delete(key);
  if (correct) appFlags.add(key as FlagKey);
  return { correct, left: mystery.size };
}

export function revealMystery() {
  for (const key of mystery) appFlags.add(key);
  mystery.clear();
}

const DEFAULTS = { latencyMinMs: 500, latencyMaxMs: 2000, errorPercent: 20, dropPercent: 10 };
export type Settings = typeof DEFAULTS;
export const settings: Settings = { ...DEFAULTS };

const leaked: Buffer[] = [];
export const leak = () => { leaked.push(Buffer.alloc(256 * 1024, 1)); };

export async function setFlags(changes: Partial<Record<FlagKey, boolean>>) {
  if (changes.missing_index !== undefined) {
    await query(changes.missing_index
      ? 'DROP INDEX IF EXISTS reviews_product_idx'
      : 'CREATE INDEX IF NOT EXISTS reviews_product_idx ON reviews (product_id)');
  }
  if (changes.memory_leak === false) leaked.length = 0;
  for (const [key, value] of Object.entries(changes)) {
    if (value) appFlags.add(key as FlagKey);
    else {
      appFlags.delete(key as FlagKey);
      mystery.delete(key as FlagKey);
    }
  }
}

export async function resetLab() {
  Object.assign(settings, DEFAULTS);
  await setFlags(Object.fromEntries(Object.keys(FLAGS).map((k) => [k, false])));
}
