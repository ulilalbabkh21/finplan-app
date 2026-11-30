-- For fresh databases only; finplan_dev already has sort_order and m_distribution_default.
ALTER TABLE m_category ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 1 CHECK(sort_order BETWEEN 1 AND 999999);
CREATE TABLE IF NOT EXISTS m_distribution_default (
user_id TEXT NOT NULL, category_id TEXT NOT NULL, account_id TEXT NOT NULL,
created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, created_by TEXT NOT NULL,
changed_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, changed_by TEXT NOT NULL,
PRIMARY KEY(user_id,category_id),
FOREIGN KEY(user_id,category_id) REFERENCES m_category(user_id,id),
FOREIGN KEY(user_id,account_id) REFERENCES m_account(user_id,id)
);
