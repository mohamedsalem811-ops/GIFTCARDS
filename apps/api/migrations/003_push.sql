---------------------------------------------------------------- phone notifications
-- One row per installed app. The address belongs to whoever uses that phone now,
-- so signing in or out simply moves it.
CREATE TABLE push_devices (
  token       text PRIMARY KEY CHECK (length(token) <= 200),
  customer_id uuid NOT NULL REFERENCES customers(id),
  platform    text NOT NULL CHECK (platform IN ('ANDROID', 'IOS')),
  seen_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_devices_customer ON push_devices(customer_id);
