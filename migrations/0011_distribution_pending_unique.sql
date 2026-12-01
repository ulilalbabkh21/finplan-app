CREATE UNIQUE INDEX IF NOT EXISTS ux_fund_distribution_pending ON t_fund_distribution(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL;
