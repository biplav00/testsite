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
| http://localhost:8080/playground | Awkward page elements: frames, shadow DOM, drag and drop, dialogs, a 10,000-row virtual list, animation |
| http://localhost:8080/docs | API docs (spec at `/docs/json`) |
| http://localhost:8025 | Inbox for every email the shop sends |
| http://localhost:9090 | Pretend outside services: the payment provider (`/charges` lists payments) and the "Pretend ID" sign-in |
| http://localhost:8474 | Toxiproxy's API, which the Lab uses for network faults |
| `postgres://shop:shop@localhost:5433/shop` | Database |

Stop it with `docker compose down`. Add `-v` to delete the data too. Upgrading to a newer version keeps your data: the app applies the database changes it needs when it starts.

**Only run this on your own machine.** Security defects are real when switched on, and the Lab has no login. All ports are bound to `127.0.0.1`; keep them that way.

## Test data

Every account uses the password `Password123!`.

| Account | Notes |
|---|---|
| `admin@shop.test` | Admin, may do everything |
| `support@shop.test` | Staff: sees and cancels orders, decides returns, answers chats |
| `warehouse@shop.test` | Staff: sees orders, marks them shipped and delivered |
| `alice@shop.test` | Owns orders 1 to 3 |
| `bob@shop.test` | Owns orders 4 and 5 |
| `user1@shop.test` to `user50@shop.test` | For load tests |

- Product 1 has only 10 in stock, for race tests. Product 2 is sold out.
- Delivery slots: two hours each in UK time, Monday to Saturday, three orders each. Next-day slots close at 18:00 UK time. Move the clock to late March or late October to test a clock change.
- `secure@shop.test` uses two-factor login. Its authenticator key is `JBSWY3DPEHPK3PXP`.
- Discount codes used alone: `SAVE10` (10% off), `SAVE15` (15% off, from $50, at most $30 off), `WELCOME` (10% off a first order, so use a new account), `SUMMER30` (30% off, only from June to August 2030) and `EXPIRED`, which is refused.
- Discount codes that combine, up to three: `GARDEN20` (20% off garden products), `TAKE5` ($5 off, from $30) and `FREESHIP` (free delivery, except international).
- Delivery: mainland $4.95, free from $50 after discount. Islands $9.95, free from $100. International $19.95.
- Euro amounts are the dollar amount times 0.9, limits and fees included.
- Returns: only delivered orders, up to 30 days after delivery. The refund shares out any discount and leaves out delivery. The delivered orders in the seed data are too old, so deliver a new one first.
- Checkout holds the stock in the cart for ten minutes.

| Card | What happens |
|---|---|
| `4242424242424242` | Pays |
| `4000000000000002` | Declined |
| `4000000000009995` | Declined: not enough money |
| `4000000000000077` | Pending, then paid after 3 seconds |
| `4000000000000341` | Pending, then declined after 3 seconds |
| `4000000000000259` | The provider doesn't answer in time. Pending, then paid |
| `4000000000000127` | The provider fails once after charging. The shop tries again and must not charge twice |

## Using it from tests

- **Wait for startup:** `GET /health`.
- **Your own test data:** `POST /api/lab/users` makes a new user, already logged in: use its `token` for the API, or put its `cookie` in a browser context and skip the login page. `POST /api/lab/products` makes a product with its own stock, and `POST /api/lab/orders` writes an order directly, delivered days ago if you like. Tests that use their own data can run in parallel without a reset in between.
- **Contract tests:** `POST /api/lab/provider-states` sets up the states a Pact provider verification asks for, such as `"a customer has an order"`, and returns the ids and token the contract needs. Point Pact's state change URL at it.
- **Network faults:** `PUT /api/lab/network/database` or `/payments` with `{"latencyMs": 1000}`, `{"stallMs": 5000}` or `{"down": true}` makes real connection problems through toxiproxy. They affect the whole app, so don't run them in parallel with other tests. The reset clears them.
- **Reset:** `POST /api/lab/reset` restores the data, turns defects off and ends all sessions. Run it once before a suite, not between parallel tests.
- **Defects:** `PUT /api/lab/flags` with, for example, `{"idor": true}`. `GET /api/lab/flags` lists them all. These apply to the whole app.
- **Defects for one request:** send `X-Lab-Flags: idor, latency`. It replaces the app-wide flags for that request, so tests with different defects can run in parallel. An empty value turns them all off. In a browser test, set it as an extra header on the whole browser context. `missing_index` and `memory_leak` only work app-wide.
- **Strength of delays and errors:** `PUT /api/lab/settings`.
- **Time:** `PUT /api/lab/clock` with `{"offsetSeconds": 86400}` moves the shop one day ahead, so a test needn't wait for links, sessions, sales, stock holds or return periods to run out. It affects the whole app, and logins older than their lifetime end. Two-factor codes, login limits and waiting times stay on real time.
- **Mystery defects:** `POST /api/lab/mystery` with `{"count": 1}` turns on a random defect without naming it. Find it with your tests, then check with `POST /api/lab/mystery/guess` or give up with `/reveal`. The Lab page does the same.
- **Version:** `GET /health` returns the app version, so a suite can check what it is testing.
- **API login:** `POST /api/auth/token`, then send `Authorization: Bearer <token>`.
- **Cookie login:** writes also need the `X-CSRF-Token` header. Its value comes from the login response or `GET /api/auth/me`.
- **New accounts** must be confirmed by email. Mailpit's API at `http://localhost:8025/api/v1` lets a test read the link.
- **Sign-in with Pretend ID:** `/api/auth/oauth/start` begins a standard OAuth code flow with PKCE. The provider's page lets you be anyone, with or without a verified email. If your browser runs inside Docker, set `OAUTH_PUBLIC_URL`.
- **Two REST versions:** `/api/v2` has products and orders with text ids, nested prices and cursors. Compare it with the first version in contract and compatibility tests.
- **GraphQL:** `POST /api/graphql`, with the same login as the rest of the API. Queries can nest up to 5 levels.
- **WebSocket:** `/api/ws` sends your order status changes and chat messages.
- **Payment webhook:** `/api/webhooks/payments` takes late payment results, signed with `PAYMENT_SECRET`. The provider sends each one twice on purpose.
- **Experiments:** each visitor gets variant a or b of `home_hero` and `add_button` at random, kept in a cookie. Pin one with `?exp=home_hero:b,add_button:a` on any page or by setting the cookie `exp_home_hero=b`. `document.body.dataset.experiments` shows what a page got. Pin them in visual tests, or the screenshots change from run to run.
- **Invoices:** `GET /api/orders/:id/invoice.pdf` downloads a PDF once the order is paid. The order page has a link to it.
- **Search suggestions:** `GET /api/products/suggest?q=ham`. The home page search box shows them as an accessible combobox.
- **Offline mode:** off until switched on in the footer, so no service worker gets between other tests and the network. Once on, visited pages work without a connection and cart changes are sent later.
- **Webhooks:** set `WEBHOOK_URL` to receive them yourself. Failed deliveries are tried three times.

## Finding out why it is slow

- `GET /metrics` has Prometheus metrics: request times per route, database connections, memory and event loop delay.
- Postgres records every query: `SELECT calls, mean_exec_time, query FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10`.
- For scale: on an 8-core Mac, 20 k6 users with no pauses, reading product lists, products and reviews for 50 seconds, got about 3,700 requests a second with a p95 of 42 ms and no failures.

Settings are listed in `.env.example`. The app is limited to 1 CPU and 512 MB so load results are comparable between runs. Your load tool shares the same machine, so compare runs with each other rather than reading them as real capacity.

## Tracing

```
docker compose -f compose.yaml -f compose.tracing.yaml up --build --wait
```

This adds Jaeger at http://localhost:16686 and sends it a trace of every request, with each database query and payment call. Every API answer has an `X-Trace-Id` header, so a failing test can log where to look. A test can also send its own `traceparent` header, and the app continues that trace.

## Site map

Each page and each step has its own URL, so it can map to one page object. The parts in the second table repeat across pages and suit shared component objects.

| Area | Pages |
|---|---|
| Public | `/`, `/shop` (filters live in the URL), `/products/:id`, `/help` |
| Accounts | `/login`, `/signup`, `/confirm`, `/forgot`, `/reset`, `/account` |
| Support | `/support` |
| Buying | `/cart`, `/checkout/address`, `/checkout/payment`, `/checkout/review`, `/orders`, `/orders/:id` |
| Admin | `/admin/products`, `/admin/products/new`, `/admin/products/:id`, `/admin/products/import`, `/admin/orders`, `/admin/returns`, `/admin/chats`, `/admin/chats/:id`, `/admin/users`, `/admin/reports` |

| Shared part | How to find it |
|---|---|
| Header, footer | `banner` and `contentinfo` roles, with navigation named Main, Account, Footer and For testers |
| Breadcrumbs, page buttons | Navigation named Breadcrumb and Pages |
| Product card, order row | `data-testid` of `product-card` and `order-row` |
| Form errors | `alert` role |

The API covers everything the pages do, so a suite can set up data through the API and use the browser only for what it is checking.

The site is in English, German and Arabic, which is written right to left, with prices in dollars and euros. It follows the browser language until changed in the footer. Product names, the admin area, the Lab and the Playground are always in English.

## Changing the code

- `server/domain` holds the pure rules (pricing, refunds, order status, permissions, CSV, two-factor codes), `server/services` the database work, and `server/routes` the HTTP layer. `fakes` is the payment and sign-in provider. That gives you a unit, an integration and an API level to test. `npm test` runs a few example unit tests.

- Database changes go in a new numbered file in `server/migrations`, such as `003_add_wishlists.sql`. Never edit a file that has already run: the app refuses to start when one changes.
- `server/flags.ts` defines every defect. Search for `isOn('` to see where each one acts.
- `npm install`, then `npm run dev:web` serves the site with live reload on http://127.0.0.1:5173, using the API in Docker.
- Pull requests run the UI tests from the [fernhill-ui-tests](https://github.com/biplav00/fernhill-ui-tests) image, `ghcr.io/biplav00/fernhill-ui-tests:latest`, for the areas they change, and none for docs-only changes. The file list is in `.github/scripts/pick-ui-tests.sh`. Release pull requests run every UI test.
- Releases are automatic. Pull requests are squash-merged, so each PR title becomes one Conventional Commit and one changelog line, and release-please keeps a release pull request open. Merging it bumps the version, updates `CHANGELOG.md`, tags `vX.Y.Z` and publishes `ghcr.io/biplav00/testsite:X.Y.Z`. To run a release instead of this code: `TESTSITE_VERSION=X.Y.Z docker compose up --no-build --wait`. The image is private, so log in first with `docker login ghcr.io`.
- `npm run typecheck` checks both the server and the site.
