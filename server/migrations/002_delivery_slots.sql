-- Orders can name a two-hour delivery window. Never edit a migration that has run: add a new file instead.
ALTER TABLE orders ADD COLUMN delivery_slot timestamptz;
CREATE INDEX orders_delivery_slot_idx ON orders (delivery_slot) WHERE delivery_slot IS NOT NULL;
