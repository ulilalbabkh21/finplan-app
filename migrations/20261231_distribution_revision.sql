CREATE TABLE IF NOT EXISTS t_distribution_adjustment (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 plan_id TEXT NOT NULL,
 plan_detail_id TEXT NOT NULL,
 distribution_id TEXT NOT NULL,
 account_id TEXT NOT NULL,
 target_account_id TEXT,
 amount INTEGER NOT NULL CHECK(amount>0),
 kind TEXT NOT NULL CHECK(kind IN ('RELEASE','REUSE','MOVE')),
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_distribution_adjustment_pool ON t_distribution_adjustment(user_id,plan_id,account_id);
CREATE INDEX IF NOT EXISTS idx_distribution_adjustment_row ON t_distribution_adjustment(user_id,distribution_id);
CREATE TRIGGER IF NOT EXISTS guard_adjusted_plan_delete BEFORE DELETE ON t_monthly_plan_detail
WHEN EXISTS(SELECT 1 FROM t_distribution_adjustment WHERE user_id=OLD.user_id AND plan_detail_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'Anggaran memiliki histori penyesuaian distribusi'); END;
CREATE TRIGGER IF NOT EXISTS guard_adjusted_account_delete BEFORE DELETE ON m_account
WHEN EXISTS(SELECT 1 FROM t_distribution_adjustment WHERE user_id=OLD.user_id AND (account_id=OLD.id OR target_account_id=OLD.id))
BEGIN SELECT RAISE(ABORT,'Rekening memiliki histori penyesuaian distribusi'); END;
