-- Optional bank transfer destination number (never infer from bank name).
ALTER TABLE m_account ADD COLUMN account_number TEXT;
