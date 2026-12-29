-- Money is stored as integers in minor units: LYD in thousandths, USD in cents.

---------------------------------------------------------------- people
CREATE TABLE customers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone      text UNIQUE,                    -- set only after the number is verified by code
  is_blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash  bytea PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_customer ON sessions(customer_id);

CREATE TABLE otp_challenges (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone      text NOT NULL,
  code_hash  bytea NOT NULL,
  attempts   int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_phone ON otp_challenges(phone, created_at DESC);

---------------------------------------------------------------- catalogue
CREATE TABLE categories (
  code       text PRIMARY KEY,
  name_ar    text NOT NULL,
  margin_bps int CHECK (margin_bps BETWEEN 0 AND 9000),
  sort       int NOT NULL DEFAULT 0
);

CREATE TABLE brands (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug      text NOT NULL UNIQUE,
  name      text NOT NULL,
  category  text NOT NULL REFERENCES categories(code),
  search    text NOT NULL DEFAULT '',        -- Arabic spellings, e.g. 'بلايستيشن بلاستيشن'
  color     text CHECK (color ~ '^#[0-9A-F]{6}$'),  -- dark enough for white text
  about_ar  text,
  redeem_ar text,                            -- one step per line
  terms_ar  text
);

-- One brand in one region.
CREATE TABLE products (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service    text NOT NULL CHECK (service IN ('GIFT_CARD','TOPUP','BILL','TRANSFER')),
  brand_id   uuid NOT NULL REFERENCES brands(id),
  region     text NOT NULL,
  image_key  text,
  margin_bps int CHECK (margin_bps BETWEEN 0 AND 9000),
  sort       int NOT NULL DEFAULT 0,
  is_active  boolean NOT NULL DEFAULT false,
  UNIQUE (service, brand_id, region),
  CHECK (NOT is_active OR image_key IS NOT NULL)
);

-- Fixed value when both limits are equal, otherwise the customer picks a value in between.
CREATE TABLE variants (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id),
  face_ccy   char(3) NOT NULL,
  min_minor  bigint NOT NULL CHECK (min_minor > 0),
  max_minor  bigint NOT NULL,
  is_active  boolean NOT NULL DEFAULT false,
  CHECK (max_minor >= min_minor),
  UNIQUE (product_id, face_ccy, min_minor, max_minor)
);

---------------------------------------------------------------- suppliers
CREATE TABLE suppliers (
  code             text PRIMARY KEY,
  is_enabled       boolean NOT NULL DEFAULT true,
  priority         int NOT NULL DEFAULT 1,
  last_sync_ok_at  timestamptz,
  balance_cents    bigint,
  min_balance_cents bigint NOT NULL DEFAULT 0
);

-- What the supplier sent. variant_id stays empty until a person maps it.
CREATE TABLE supplier_items (
  supplier           text NOT NULL REFERENCES suppliers(code),
  sku                text NOT NULL,
  name               text NOT NULL,
  face_ccy           char(3) NOT NULL,
  min_minor          bigint NOT NULL CHECK (min_minor > 0),
  max_minor          bigint NOT NULL,
  variant_id         uuid REFERENCES variants(id),
  cost_ratio         numeric(14,8) CHECK (cost_ratio > 0),  -- US cents per minor unit of face value
  pending_cost_ratio numeric(14,8),                         -- suspicious change waiting for a decision
  in_stock           boolean NOT NULL DEFAULT false,
  raw                jsonb NOT NULL,
  seen_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (supplier, sku),
  CHECK (max_minor >= min_minor)
);
CREATE INDEX supplier_unmapped ON supplier_items(supplier) WHERE variant_id IS NULL;
CREATE INDEX supplier_variant ON supplier_items(variant_id);

CREATE TABLE sync_runs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier    text NOT NULL REFERENCES suppliers(code),
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  items_seen  int NOT NULL DEFAULT 0,
  error       text
);

---------------------------------------------------------------- pricing
CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- APPLIED is used for prices. HELD keeps the old price. PAUSED stops sales until someone decides.
CREATE TABLE fx_rates (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source      text NOT NULL,
  rate_micro  bigint NOT NULL CHECK (rate_micro > 0),   -- LYD per USD x 1,000,000
  observed_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  status      text NOT NULL CHECK (status IN ('APPLIED','HELD','PAUSED','REJECTED')),
  decided_by  text
);
CREATE INDEX fx_rates_latest ON fx_rates(id DESC) WHERE status = 'APPLIED';

---------------------------------------------------------------- cart and orders
CREATE TABLE cart_items (
  customer_id uuid NOT NULL REFERENCES customers(id),
  variant_id  uuid NOT NULL REFERENCES variants(id),
  face_minor  bigint NOT NULL CHECK (face_minor > 0),
  quantity    int NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, variant_id, face_minor)
);

CREATE TABLE orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number          bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,  -- shown as LC-1042
  buyer_id        uuid NOT NULL REFERENCES customers(id),
  channel         text NOT NULL CHECK (channel IN ('WEB','ANDROID','IOS','B2B')),
  idempotency_key text NOT NULL,
  request_hash    bytea NOT NULL,
  first_name      text NOT NULL,
  last_name       text NOT NULL,
  phone           text NOT NULL,
  gift_phone      text,
  gift_message    text,
  discount_minor  bigint NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  total_minor     bigint NOT NULL CHECK (total_minor > 0),
  total_ccy       char(3) NOT NULL DEFAULT 'LYD' CHECK (total_ccy = 'LYD'),
  fee_bps         int NOT NULL CHECK (fee_bps BETWEEN 0 AND 2000),
  rate_micro      bigint NOT NULL,
  price_expires   timestamptz NOT NULL,
  status          text NOT NULL DEFAULT 'AWAITING_PAYMENT' CHECK (status IN
                  ('AWAITING_PAYMENT','EXPIRED','PROCESSING','NEEDS_REVIEW','COMPLETED')),
  attention       text,                       -- why a person should look at it
  paid_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (buyer_id, idempotency_key),
  CHECK (status NOT IN ('PROCESSING','COMPLETED') OR paid_at IS NOT NULL)
);
CREATE INDEX orders_buyer ON orders(buyer_id, created_at DESC);
CREATE INDEX orders_gift ON orders(gift_phone) WHERE gift_phone IS NOT NULL;
CREATE INDEX orders_paid ON orders(paid_at) WHERE paid_at IS NOT NULL;

-- One row is one card and one code.
CREATE TABLE order_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id      uuid NOT NULL REFERENCES orders(id),
  variant_id    uuid NOT NULL REFERENCES variants(id),
  face_minor    bigint NOT NULL CHECK (face_minor > 0),
  price_minor   bigint NOT NULL CHECK (price_minor > 0),
  service_input jsonb NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN
                ('PENDING','PROCESSING','DELIVERED','REFUND_PENDING','REFUNDED')),
  next_run_at   timestamptz NOT NULL DEFAULT now(),
  tries         int NOT NULL DEFAULT 0
);
CREATE INDEX order_items_order ON order_items(order_id);
CREATE INDEX order_items_due ON order_items(next_run_at) WHERE status IN ('PENDING','PROCESSING');

-- Cards minus discount must equal what the customer pays.
CREATE FUNCTION order_total_ok() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o uuid;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN o := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN o := OLD.order_id;
  ELSE o := NEW.order_id; END IF;
  IF EXISTS (
    SELECT 1 FROM orders WHERE id = o AND total_minor + discount_minor IS DISTINCT FROM
      (SELECT sum(price_minor) FROM order_items WHERE order_id = o)
  ) THEN RAISE EXCEPTION 'order total mismatch %', o; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER order_total_ck AFTER INSERT OR UPDATE ON orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION order_total_ok();
CREATE CONSTRAINT TRIGGER item_total_ck AFTER INSERT OR UPDATE OR DELETE ON order_items
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION order_total_ok();

---------------------------------------------------------------- payments
CREATE TABLE payment_methods (
  code              text PRIMARY KEY,
  gateway           text NOT NULL CHECK (gateway IN ('EZONE')),
  gateway_method_id int NOT NULL,             -- Id from LookUp/paymentMethods
  name_ar           text NOT NULL,
  logo_key          text NOT NULL,            -- two methods can share a logo, which is then shown once
  currency          char(3) NOT NULL DEFAULT 'LYD',
  fee_bps           int CHECK (fee_bps BETWEEN 0 AND 2000),
  is_enabled        boolean NOT NULL DEFAULT false,
  sort              int NOT NULL DEFAULT 0,
  UNIQUE (gateway, gateway_method_id),
  CHECK (NOT is_enabled OR fee_bps IS NOT NULL)
);

-- reference is the order number and the attempt number, e.g. LC-1042-1. Sent to Ezone as OrderReference.
CREATE TABLE payment_attempts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id),
  gateway         text NOT NULL CHECK (gateway IN ('EZONE')),
  offered_methods int[] NOT NULL CHECK (cardinality(offered_methods) > 0),
  paid_method     text,                       -- as Ezone names it, read after payment
  reference       text NOT NULL UNIQUE,
  link_id         bigint,
  link_url        text,
  creating_until  timestamptz,                -- lease held by the request that is creating the link
  create_tried    boolean NOT NULL DEFAULT false,
  expires_at      timestamptz NOT NULL,
  amount_minor    bigint NOT NULL CHECK (amount_minor > 0),
  status          text NOT NULL DEFAULT 'PENDING' CHECK (status IN
                  ('PENDING','PAID','EXPIRED','FAILED','PAID_LATE','PAID_DUPLICATE','REVIEW')),
  checks          int NOT NULL DEFAULT 0,
  next_check_at   timestamptz,
  asked_at        timestamptz,                -- last time a waiting customer made us ask Ezone
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gateway, link_id)
);
CREATE UNIQUE INDEX one_open_attempt ON payment_attempts(order_id) WHERE status IN ('PENDING','PAID','REVIEW');
CREATE INDEX attempts_due ON payment_attempts(next_check_at) WHERE next_check_at IS NOT NULL;

-- Every notification is stored once, however many times it arrives.
CREATE TABLE gateway_events (
  gateway     text NOT NULL,
  event_key   text NOT NULL,
  body        jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (gateway, event_key)
);

CREATE TABLE health (
  component  text PRIMARY KEY,
  failures   int NOT NULL DEFAULT 0,
  down_since timestamptz,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

---------------------------------------------------------------- delivery
CREATE TABLE fulfillments (
  reference  uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- sent to the supplier, so a retry is the same purchase
  item_id    uuid NOT NULL REFERENCES order_items(id),
  supplier   text NOT NULL REFERENCES suppliers(code),
  sku        text NOT NULL,
  status     text NOT NULL DEFAULT 'SENT' CHECK (status IN ('SENT','PROCESSING','UNKNOWN','DELIVERED','REJECTED')),
  cost_cents bigint,
  reason     text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_live_fulfillment ON fulfillments(item_id) WHERE status <> 'REJECTED';

CREATE TABLE vault_codes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id     uuid NOT NULL REFERENCES variants(id),
  face_minor     bigint NOT NULL CHECK (face_minor > 0),
  ciphertext     bytea NOT NULL,
  wrapped_key    bytea NOT NULL,
  fingerprint    bytea NOT NULL UNIQUE,       -- keyed hash, so the same code cannot be stored twice
  cost_cents     bigint NOT NULL CHECK (cost_cents >= 0),
  status         text NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','RESERVED','SOLD','VOID')),
  item_id        uuid REFERENCES order_items(id),
  reserved_until timestamptz,
  CHECK ((status IN ('RESERVED','SOLD')) = (item_id IS NOT NULL) OR status = 'VOID')
);
CREATE UNIQUE INDEX one_code_per_item ON vault_codes(item_id) WHERE status IN ('RESERVED','SOLD');
CREATE INDEX vault_pick ON vault_codes(variant_id, face_minor) WHERE status = 'AVAILABLE';

CREATE TABLE code_reveals (  -- who opened a code, and when
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id     uuid NOT NULL REFERENCES order_items(id),
  customer_id uuid NOT NULL REFERENCES customers(id),
  ip          text,
  at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX code_reveals_item ON code_reveals(item_id);

-- One refund per card, or per duplicate payment.
CREATE TABLE refunds (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     uuid NOT NULL REFERENCES orders(id),
  item_id      uuid UNIQUE REFERENCES order_items(id),
  attempt_id   uuid UNIQUE REFERENCES payment_attempts(id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  reason       text NOT NULL,
  destination  text CHECK (destination IN ('BALANCE','GATEWAY')),
  status       text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','DONE')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  done_at      timestamptz,
  CHECK ((item_id IS NULL) <> (attempt_id IS NULL))
);
CREATE INDEX refunds_order ON refunds(order_id);

---------------------------------------------------------------- messages
CREATE TABLE notifications (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dedupe_key text NOT NULL UNIQUE,
  phone      text NOT NULL,
  kind       text NOT NULL,
  data       jsonb NOT NULL DEFAULT '{}',     -- never a card code or a payment link
  next_try_at timestamptz DEFAULT now(),
  tries      int NOT NULL DEFAULT 0,
  sent_at    timestamptz
);
CREATE INDEX notifications_due ON notifications(next_try_at) WHERE sent_at IS NULL;

---------------------------------------------------------------- ledger
-- Positive is debit, negative is credit.
CREATE TABLE ledger_accounts (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text NOT NULL,
  ccy  char(3) NOT NULL,
  UNIQUE (code, ccy)
);

CREATE TABLE ledger_tx (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tx_id      uuid NOT NULL REFERENCES ledger_tx(id),
  account_id bigint NOT NULL REFERENCES ledger_accounts(id),
  minor      bigint NOT NULL CHECK (minor <> 0)
);
CREATE INDEX ledger_entries_account ON ledger_entries(account_id);
CREATE INDEX ledger_entries_tx ON ledger_entries(tx_id);

-- Every movement must sum to zero in each currency.
CREATE FUNCTION ledger_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
    WHERE e.tx_id = NEW.tx_id GROUP BY a.ccy HAVING sum(e.minor) <> 0
  ) THEN RAISE EXCEPTION 'unbalanced ledger tx %', NEW.tx_id; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_balanced_ck AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_balanced();

CREATE TABLE audit_log (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor  text NOT NULL,
  action text NOT NULL,
  target text,
  data   jsonb NOT NULL DEFAULT '{}',
  at     timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE TRIGGER ledger_entries_fixed BEFORE UPDATE OR DELETE ON ledger_entries FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER ledger_tx_fixed BEFORE UPDATE OR DELETE ON ledger_tx FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER ledger_accounts_fixed BEFORE UPDATE OR DELETE ON ledger_accounts FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER audit_fixed BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION append_only();
CREATE TRIGGER ledger_entries_no_truncate BEFORE TRUNCATE ON ledger_entries FOR EACH STATEMENT EXECUTE FUNCTION append_only();
CREATE TRIGGER audit_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION append_only();
