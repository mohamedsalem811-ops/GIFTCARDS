---------------------------------------------------------------- staff
CREATE TABLE staff (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login         text NOT NULL UNIQUE CHECK (login ~ '^[a-z0-9._-]{3,30}$'),
  name          text NOT NULL,
  role          text NOT NULL CHECK (role IN ('OWNER','MANAGER','SUPPORT')),
  password_hash text,
  totp_secret   bytea,                        -- encrypted
  totp_step     bigint NOT NULL DEFAULT 0,    -- last code used, so a code works once
  failures      int NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- No account can exist with a password and without the second step.
  CHECK ((password_hash IS NULL) = (totp_secret IS NULL))
);

-- A one-time link with which a person sets their own password and second step.
CREATE TABLE staff_setups (
  token_hash  bytea PRIMARY KEY,
  staff_id    uuid NOT NULL REFERENCES staff(id),
  totp_secret bytea NOT NULL,
  expires_at  timestamptz NOT NULL
);

CREATE TABLE staff_sessions (
  token_hash bytea PRIMARY KEY,
  staff_id   uuid NOT NULL REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at    timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX staff_sessions_staff ON staff_sessions(staff_id);

---------------------------------------------------------------- decisions that need two people
CREATE TABLE change_requests (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         text NOT NULL,
  target       text NOT NULL,
  payload      jsonb NOT NULL,
  before       jsonb NOT NULL,                -- the values the requester saw
  after        jsonb NOT NULL,
  note         text,
  status       text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  requested_by uuid NOT NULL REFERENCES staff(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by   uuid REFERENCES staff(id),
  decided_at   timestamptz,
  CHECK ((status = 'PENDING') = (decided_by IS NULL)),
  CHECK (status <> 'APPROVED' OR decided_by <> requested_by)
);
CREATE UNIQUE INDEX one_open_change ON change_requests(kind, target) WHERE status = 'PENDING';

-- Money leaves through the gateway only when one person approves and another sends.
ALTER TABLE refunds
  ADD COLUMN approved_by uuid REFERENCES staff(id),
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN sent_by     uuid REFERENCES staff(id),
  ADD COLUMN gateway_ref text,
  ADD CONSTRAINT refund_two_people CHECK (sent_by IS NULL OR (approved_by IS NOT NULL AND approved_by <> sent_by)),
  ADD CONSTRAINT refund_gateway_done CHECK (destination IS DISTINCT FROM 'GATEWAY' OR status = 'PENDING' OR sent_by IS NOT NULL);

---------------------------------------------------------------- launch
CREATE TABLE launch_confirmations (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item     text NOT NULL,
  is_done  boolean NOT NULL,
  note     text NOT NULL DEFAULT '',
  staff_id uuid NOT NULL REFERENCES staff(id),
  at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX launch_latest ON launch_confirmations(item, id DESC);
CREATE TRIGGER launch_fixed BEFORE UPDATE OR DELETE ON launch_confirmations FOR EACH ROW EXECUTE FUNCTION append_only();

---------------------------------------------------------------- pictures uploaded by staff
CREATE TABLE card_images (
  key         text PRIMARY KEY,               -- 'u-' and the start of the file's hash
  data        bytea NOT NULL CHECK (octet_length(data) <= 400000),
  uploaded_by text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);

---------------------------------------------------------------- nightly matching
CREATE TABLE reconciliations (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at       timestamptz NOT NULL DEFAULT now(),
  checked  int NOT NULL,
  problems jsonb NOT NULL
);
