CREATE TABLE IF NOT EXISTS t_distribution_pool_transfer (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 plan_id TEXT NOT NULL,
 source_account_id TEXT NOT NULL,
 target_account_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0),
 notes TEXT,
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(source_account_id<>target_account_id)
);
CREATE INDEX IF NOT EXISTS idx_distribution_pool_transfer_source ON t_distribution_pool_transfer(user_id,plan_id,source_account_id);
CREATE INDEX IF NOT EXISTS idx_distribution_pool_transfer_target ON t_distribution_pool_transfer(user_id,plan_id,target_account_id);
CREATE VIEW IF NOT EXISTS v_distribution_pool_delta AS
 SELECT user_id,plan_id,account_id,CASE WHEN kind='RELEASE' THEN amount ELSE -amount END AS delta FROM t_distribution_adjustment
 UNION ALL SELECT user_id,plan_id,source_account_id,-amount FROM t_distribution_pool_transfer
 UNION ALL SELECT user_id,plan_id,target_account_id,amount FROM t_distribution_pool_transfer;
CREATE TRIGGER IF NOT EXISTS guard_pool_transfer_account_delete BEFORE DELETE ON m_account
WHEN EXISTS(SELECT 1 FROM t_distribution_pool_transfer WHERE user_id=OLD.user_id AND (source_account_id=OLD.id OR target_account_id=OLD.id))
BEGIN SELECT RAISE(ABORT,'Rekening memiliki histori pemindahan dana'); END;
CREATE TRIGGER IF NOT EXISTS guard_pool_transfer_plan_delete BEFORE DELETE ON t_monthly_plan
WHEN EXISTS(SELECT 1 FROM t_distribution_pool_transfer WHERE user_id=OLD.user_id AND plan_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'Periode memiliki histori pemindahan dana'); END;
