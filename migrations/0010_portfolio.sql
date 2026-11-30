ALTER TABLE m_account ADD COLUMN portfolio_type TEXT;
ALTER TABLE m_account ADD COLUMN portfolio_category_id TEXT;
ALTER TABLE m_account ADD COLUMN portfolio_notes TEXT;
ALTER TABLE t_monthly_plan_detail ADD COLUMN portfolio_allocation_json TEXT;
CREATE INDEX IF NOT EXISTS idx_portfolio_category ON m_account(user_id,portfolio_category_id,active);
