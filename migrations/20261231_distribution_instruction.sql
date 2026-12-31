CREATE TABLE IF NOT EXISTS t_distribution_pool_instruction (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 plan_id TEXT NOT NULL,
 source_account_id TEXT NOT NULL,
 target_account_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0),
 notes TEXT,
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 cancelled_on TEXT,
 CHECK(source_account_id<>target_account_id)
);
CREATE INDEX IF NOT EXISTS idx_distribution_instruction_scope ON t_distribution_pool_instruction(user_id,plan_id,source_account_id);
CREATE VIEW IF NOT EXISTS v_distribution_pool_reserved AS
 SELECT i.user_id,i.plan_id,i.source_account_id AS account_id,i.amount,i.id FROM t_distribution_pool_instruction i
 WHERE i.cancelled_on IS NULL AND NOT EXISTS(SELECT 1 FROM t_distribution_pool_transfer t WHERE t.user_id=i.user_id AND t.id=i.id);
CREATE TRIGGER IF NOT EXISTS guard_instruction_account_delete BEFORE DELETE ON m_account
WHEN EXISTS(SELECT 1 FROM t_distribution_pool_instruction WHERE user_id=OLD.user_id AND (source_account_id=OLD.id OR target_account_id=OLD.id))
BEGIN SELECT RAISE(ABORT,'Rekening memiliki histori instruksi transfer'); END;
CREATE TRIGGER IF NOT EXISTS guard_instruction_plan_delete BEFORE DELETE ON t_monthly_plan
WHEN EXISTS(SELECT 1 FROM t_distribution_pool_instruction WHERE user_id=OLD.user_id AND plan_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'Periode memiliki histori instruksi transfer'); END;
