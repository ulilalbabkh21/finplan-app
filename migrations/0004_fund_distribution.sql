-- Existing finplan_dev already contains this table; safe for fresh installations.
CREATE TABLE IF NOT EXISTS t_fund_distribution (
 id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL,plan_detail_id TEXT NOT NULL,account_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0),transferred_on TEXT,
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,created_by TEXT NOT NULL,
 changed_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,changed_by TEXT NOT NULL,
 FOREIGN KEY(user_id,plan_detail_id) REFERENCES t_monthly_plan_detail(user_id,id),
 FOREIGN KEY(user_id,account_id) REFERENCES m_account(user_id,id)
);
CREATE INDEX IF NOT EXISTS idx_fund_distribution_plan ON t_fund_distribution(user_id,plan_detail_id);
