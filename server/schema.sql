CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- The app's own time. The Lab moves it forward so tests don't have to wait.
CREATE TABLE IF NOT EXISTS clock (offset_seconds int NOT NULL);
INSERT INTO clock SELECT 0 WHERE NOT EXISTS (SELECT FROM clock);
CREATE OR REPLACE FUNCTION app_now() RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT now() + offset_seconds * interval '1 second' FROM clock $$;

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin', 'support', 'warehouse')),
  confirmed boolean NOT NULL DEFAULT false,
  oauth_subject text UNIQUE,
  token_version int NOT NULL DEFAULT 0,
  totp_secret text,
  totp_enabled boolean NOT NULL DEFAULT false,
  totp_last_step bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT app_now()
);

CREATE TABLE IF NOT EXISTS email_tokens (
  token text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('confirm', 'reset')),
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  csrf text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id serial PRIMARY KEY,
  sku text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL,
  category text NOT NULL,
  price_cents int NOT NULL CHECK (price_cents > 0),
  stock int NOT NULL CHECK (stock >= 0),
  created_at timestamptz NOT NULL DEFAULT app_now()
);

CREATE TABLE IF NOT EXISTS product_images (
  product_id int PRIMARY KEY REFERENCES products ON DELETE CASCADE,
  mime text NOT NULL,
  data bytea NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
  id serial PRIMARY KEY,
  product_id int NOT NULL REFERENCES products ON DELETE CASCADE,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  rating int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX IF NOT EXISTS reviews_product_idx ON reviews (product_id);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  product_id int NOT NULL REFERENCES products ON DELETE CASCADE,
  qty int NOT NULL CHECK (qty BETWEEN 1 AND 99),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS stock_holds (
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  product_id int NOT NULL REFERENCES products ON DELETE CASCADE,
  qty int NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, product_id)
);
CREATE INDEX IF NOT EXISTS stock_holds_product_idx ON stock_holds (product_id);

CREATE TABLE IF NOT EXISTS discounts (
  code text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('percent', 'fixed', 'delivery')),
  value int NOT NULL DEFAULT 0,
  category text,
  min_spend_cents int NOT NULL DEFAULT 0,
  max_discount_cents int,
  combinable boolean NOT NULL DEFAULT false,
  first_order_only boolean NOT NULL DEFAULT false,
  valid_from timestamptz,
  valid_until timestamptz
);

CREATE TABLE IF NOT EXISTS orders (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'payment_failed', 'shipped', 'delivered', 'cancelled')),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'EUR')),
  subtotal_cents int NOT NULL,
  discount_cents int NOT NULL,
  delivery_cents int NOT NULL,
  total_cents int NOT NULL,
  discount_code text,
  address jsonb NOT NULL,
  idempotency_key text,
  payment_ref uuid UNIQUE,
  refunded_cents int NOT NULL DEFAULT 0,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT app_now(),
  UNIQUE (user_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS order_items (
  id serial PRIMARY KEY,
  order_id int NOT NULL REFERENCES orders ON DELETE CASCADE,
  product_id int REFERENCES products ON DELETE SET NULL,
  name text NOT NULL,
  price_cents int NOT NULL,
  qty int NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

CREATE TABLE IF NOT EXISTS returns (
  id serial PRIMARY KEY,
  order_id int NOT NULL REFERENCES orders ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'rejected')),
  reason text NOT NULL,
  refund_cents int,
  created_at timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX IF NOT EXISTS returns_order_idx ON returns (order_id);

CREATE TABLE IF NOT EXISTS return_items (
  return_id int NOT NULL REFERENCES returns ON DELETE CASCADE,
  order_item_id int NOT NULL REFERENCES order_items ON DELETE CASCADE,
  qty int NOT NULL CHECK (qty > 0),
  PRIMARY KEY (return_id, order_item_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id serial PRIMARY KEY,
  customer_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  sender_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT app_now()
);
CREATE INDEX IF NOT EXISTS chat_customer_idx ON chat_messages (customer_id, id);

CREATE TABLE IF NOT EXISTS reports (
  id serial PRIMARY KEY,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT app_now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id serial PRIMARY KEY,
  event text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT app_now()
);

-- The SQL injection flag runs searches as this read-only login, so an attack can read but not write.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lab_reader') THEN
    CREATE ROLE lab_reader LOGIN PASSWORD 'lab_reader' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
GRANT SELECT ON products, reviews TO lab_reader;
GRANT SELECT (id, email, name, role) ON users TO lab_reader;
