-- Sprint 33 (Phase 9): performance by sales channel, market and staff in MARIS Business
-- Intelligence (spec Part 21, M27). Orders keep where they came from (the store's own name for the
-- sales channel), where they ship to (country and province), and the seller the store recorded.
-- NULL: the store did not say (orders read before this sprint until they are read again).

ALTER TABLE commerce.orders
  ADD COLUMN source   text CHECK (length(source) BETWEEN 1 AND 100),
  ADD COLUMN country  text CHECK (country ~ '^[A-Z]{2}$'),
  ADD COLUMN region   text CHECK (length(region) BETWEEN 1 AND 200),
  ADD COLUMN seller   text CHECK (length(seller) BETWEEN 1 AND 200);

-- Read the recent orders again so they get these (the first read covers 60 days).
UPDATE commerce.stores SET orders_cursor = NULL WHERE status <> 'removed';
