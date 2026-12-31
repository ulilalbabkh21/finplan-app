-- Metadata only; no existing monetary or allocation values are changed.
ALTER TABLE t_transaction ADD COLUMN payment_method_id TEXT;
ALTER TABLE t_transaction ADD COLUMN payment_method_name TEXT;
