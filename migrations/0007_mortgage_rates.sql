-- Historical KPR installments, no duplicate payment ledger.
CREATE TABLE IF NOT EXISTS t_mortgage_rate (
 id TEXT PRIMARY KEY NOT NULL,
 user_id TEXT NOT NULL,
 obligation_id TEXT NOT NULL,
 start_installment INTEGER NOT NULL CHECK(start_installment>=1),
 monthly_amount INTEGER NOT NULL CHECK(monthly_amount>0),
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 created_by TEXT NOT NULL,
 changed_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 changed_by TEXT NOT NULL,
 UNIQUE(user_id,obligation_id,start_installment),
 FOREIGN KEY(user_id,obligation_id) REFERENCES t_obligation(user_id,id)
);
CREATE INDEX IF NOT EXISTS idx_mortgage_rate_lookup ON t_mortgage_rate(user_id,obligation_id,start_installment DESC);
