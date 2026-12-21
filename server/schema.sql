CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  confirmed boolean NOT NULL DEFAULT false,
  token_version int NOT NULL DEFAULT 0,
  totp_secret text,
  totp_enabled boolean NOT NULL DEFAULT false,
  totp_last_step bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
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
  created_at timestamptz NOT NULL DEFAULT now()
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
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reviews_product_idx ON reviews (product_id);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  product_id int NOT NULL REFERENCES products ON DELETE CASCADE,
  qty int NOT NULL CHECK (qty BETWEEN 1 AND 99),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS discounts (
  code text PRIMARY KEY,
  percent int NOT NULL CHECK (percent BETWEEN 1 AND 100),
  min_spend_cents int NOT NULL DEFAULT 0,
  max_discount_cents int,
  active boolean NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'shipped', 'delivered', 'cancelled')),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'EUR')),
  subtotal_cents int NOT NULL,
  discount_cents int NOT NULL,
  delivery_cents int NOT NULL,
  total_cents int NOT NULL,
  discount_code text,
  address jsonb NOT NULL,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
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

CREATE TABLE IF NOT EXISTS reports (
  id serial PRIMARY KEY,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id serial PRIMARY KEY,
  event text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- The SQL injection flag runs searches as this read-only login, so an attack can read but not write.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lab_reader') THEN
    CREATE ROLE lab_reader LOGIN PASSWORD 'lab_reader' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END $$;
GRANT SELECT ON products, reviews TO lab_reader;
GRANT SELECT (id, email, name, role) ON users TO lab_reader;
