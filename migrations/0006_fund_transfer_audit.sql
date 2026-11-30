-- Immutable audit of confirmation and cancellation, without changing booked transactions.
CREATE TABLE IF NOT EXISTS t_fund_transfer_audit (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 distribution_id TEXT NOT NULL,
 account_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0),
 event TEXT NOT NULL CHECK(event IN ('CONFIRMED','CANCELLED')),
 previous_transferred_on TEXT,
 transferred_on TEXT,
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fund_transfer_audit_period ON t_fund_transfer_audit(user_id,distribution_id,created_on);
CREATE TRIGGER IF NOT EXISTS trg_fund_transfer_audit
AFTER UPDATE OF transferred_on ON t_fund_distribution
WHEN (OLD.transferred_on IS NULL AND NEW.transferred_on IS NOT NULL)
  OR (OLD.transferred_on IS NOT NULL AND NEW.transferred_on IS NULL)
BEGIN
 INSERT INTO t_fund_transfer_audit(id,user_id,distribution_id,account_id,amount,event,previous_transferred_on,transferred_on,created_by)
 VALUES(lower(hex(randomblob(16))),NEW.user_id,NEW.id,NEW.account_id,NEW.amount,
 CASE WHEN NEW.transferred_on IS NULL THEN 'CANCELLED' ELSE 'CONFIRMED' END,
 OLD.transferred_on,NEW.transferred_on,NEW.changed_by);
END;
