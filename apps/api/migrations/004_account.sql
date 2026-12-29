---------------------------------------------------------------- deleted accounts
-- The row stays, because orders and the books point at it. The phone number is removed,
-- so the number is free again and nothing personal is left on the account itself.
ALTER TABLE customers ADD COLUMN deleted_at timestamptz;
