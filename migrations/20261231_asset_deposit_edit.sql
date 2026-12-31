CREATE TABLE IF NOT EXISTS t_asset_deposit_bank (
 user_id TEXT NOT NULL,
 transaction_id TEXT NOT NULL,
 account_id TEXT NOT NULL,
 PRIMARY KEY(user_id,transaction_id)
);
CREATE INDEX IF NOT EXISTS idx_asset_deposit_bank_account ON t_asset_deposit_bank(user_id,account_id);
CREATE TRIGGER IF NOT EXISTS guard_asset_deposit_bank_delete BEFORE DELETE ON m_account
WHEN EXISTS(SELECT 1 FROM t_asset_deposit_bank WHERE user_id=OLD.user_id AND account_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'Rekening memiliki histori setoran aset'); END;
CREATE TRIGGER IF NOT EXISTS cleanup_asset_deposit_bank AFTER DELETE ON t_transaction
BEGIN DELETE FROM t_asset_deposit_bank WHERE user_id=OLD.user_id AND transaction_id=OLD.id; END;
CREATE TABLE IF NOT EXISTS t_asset_deposit_revision (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 transaction_id TEXT NOT NULL,
 old_detail_id TEXT,
 new_detail_id TEXT NOT NULL,
 old_bank_id TEXT,
 new_bank_id TEXT NOT NULL,
 old_amount INTEGER NOT NULL,
 new_amount INTEGER NOT NULL,
 old_date TEXT NOT NULL,
 new_date TEXT NOT NULL,
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
