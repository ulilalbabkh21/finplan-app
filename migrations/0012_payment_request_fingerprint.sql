-- Immutable retry identity for integrated payments; historical values intentionally remain NULL.
ALTER TABLE t_transaction ADD COLUMN request_fingerprint TEXT;
