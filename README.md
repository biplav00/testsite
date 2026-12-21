# Testsite

A local hardware shop to practise testing on: browser UI, API, load, accessibility, visual and security. It works correctly by default, and the **Lab** switches individual defects on, so you can check that your tests catch them.

This repo is only the app. Tests live in their own repo.

## Start

```
docker compose up --build --wait
```

| Address | What it is |
|---|---|
| http://localhost:8080 | The shop |
| http://localhost:8080/lab | Switch defects on and off, reset data |
| http://localhost:8080/playground | Awkward page elements: frames, shadow DOM, drag and drop, dialogs |
| http://localhost:8080/docs | API docs (spec at `/docs/json`) |
| http://localhost:8025 | Inbox for every email the shop sends |
| `postgres://shop:shop@localhost:5433/shop` | Database |

Stop it with `docker compose down`. Add `-v` to delete the data too, which you need after changing `server/schema.sql`.

**Only run this on your own machine.** Security defects are real when switched on, and the Lab has no login. All ports are bound to `127.0.0.1`; keep them that way.

## Test data

Every account uses the password `Password123!`.

| Account | Notes |
|---|---|
| `admin@shop.test` | Admin |
| `alice@shop.test` | Owns orders 1 to 3 |
| `bob@shop.test` | Owns orders 4 and 5 |
| `user1@shop.test` to `user50@shop.test` | For load tests |

- Product 1 has only 10 in stock, for race tests. Product 2 is sold out.
- `secure@shop.test` uses two-factor login. Its authenticator key is `JBSWY3DPEHPK3PXP`.
- Discount codes: `SAVE10` (10% off), `SAVE15` (15% off, from $50, at most $30 off), and `EXPIRED`, which is refused.
- Delivery: mainland $4.95, free from $50 after discount. Islands $9.95, free from $100. International $19.95.
- Euro amounts are the dollar amount times 0.9, limits and fees included.
- Card `4242424242424242` pays, and `4000000000000002` is declined.

## Using it from tests

- **Wait for startup:** `GET /health`.
- **Reset:** `POST /api/lab/reset` restores the data, turns defects off and ends all sessions. Run it once before a suite, not between parallel tests.
- **Defects:** `PUT /api/lab/flags` with, for example, `{"idor": true}`. `GET /api/lab/flags` lists them all. These apply to the whole app.
- **Defects for one request:** send `X-Lab-Flags: idor, latency`. It replaces the app-wide flags for that request, so tests with different defects can run in parallel. An empty value turns them all off. In a browser test, set it as an extra header on the whole browser context. `missing_index` and `memory_leak` only work app-wide.
- **Strength of delays and errors:** `PUT /api/lab/settings`.
- **Version:** `GET /health` returns the app version, so a suite can check what it is testing.
- **API login:** `POST /api/auth/token`, then send `Authorization: Bearer <token>`.
- **Cookie login:** writes also need the `X-CSRF-Token` header. Its value comes from the login response or `GET /api/auth/me`.
- **New accounts** must be confirmed by email. Mailpit's API at `http://localhost:8025/api/v1` lets a test read the link.
- **WebSocket:** `/api/ws` sends your order status changes.
- **Webhooks:** set `WEBHOOK_URL` to receive them yourself. Failed deliveries are tried three times.

## Finding out why it is slow

- `GET /metrics` has Prometheus metrics: request times per route, database connections, memory and event loop delay.
- Postgres records every query: `SELECT calls, mean_exec_time, query FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10`.
- For scale: on an 8-core Mac, 20 k6 users with no pauses, reading product lists, products and reviews for 50 seconds, got about 3,700 requests a second with a p95 of 42 ms and no failures.

Settings are listed in `.env.example`. The app is limited to 1 CPU and 512 MB so load results are comparable between runs. Your load tool shares the same machine, so compare runs with each other rather than reading them as real capacity.

## Site map

Each page and each step has its own URL, so it can map to one page object. The parts in the second table repeat across pages and suit shared component objects.

| Area | Pages |
|---|---|
| Public | `/`, `/shop` (filters live in the URL), `/products/:id`, `/help` |
| Accounts | `/login`, `/signup`, `/confirm`, `/forgot`, `/reset`, `/account` |
| Buying | `/cart`, `/checkout/address`, `/checkout/payment`, `/checkout/review`, `/orders`, `/orders/:id` |
| Admin | `/admin/products`, `/admin/products/new`, `/admin/products/:id`, `/admin/orders`, `/admin/reports` |

| Shared part | How to find it |
|---|---|
| Header, footer | `banner` and `contentinfo` roles, with navigation named Main, Account, Footer and For testers |
| Breadcrumbs, page buttons | Navigation named Breadcrumb and Pages |
| Product card, order row | `data-testid` of `product-card` and `order-row` |
| Form errors | `alert` role |

The API covers everything the pages do, so a suite can set up data through the API and use the browser only for what it is checking.

The site is in English and German, with prices in dollars and euros. It follows the browser language until changed in the footer. Product names, the admin area, the Lab and the Playground are always in English.

## Changing the code

- `server/domain` holds the pure rules (pricing, order status, two-factor codes), `server/services` the database work, and `server/routes` the HTTP layer. That gives you a unit, an integration and an API level to test. `npm test` runs a few example unit tests.

- `server/flags.ts` defines every defect. Search for `isOn('` to see where each one acts.
- `npm install`, then `npm run dev:web` serves the site with live reload on http://127.0.0.1:5173, using the API in Docker.
- Releases are automatic. Commits follow Conventional Commits, and release-please keeps a release pull request open. Merging it bumps the version, updates `CHANGELOG.md` and tags `vX.Y.Z`.
- `npm run typecheck` checks both the server and the site.
