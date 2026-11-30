-- Preserve the existing carry formula; reject any transaction write that would invalidate a previously carried amount.
-- Fast path: changes that cannot reduce the available source balance do not execute the aggregate.
CREATE TRIGGER IF NOT EXISTS trg_finplan_carry_insert AFTER INSERT ON t_transaction
WHEN (CASE WHEN NEW.kind='INCOME' THEN NEW.amount WHEN NEW.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -NEW.amount ELSE 0 END)<0
BEGIN
 SELECT RAISE(ABORT,'FINPLAN_CARRY_PROTECTED') WHERE EXISTS(
 SELECT 1 FROM t_monthly_plan p
 WHERE p.user_id=NEW.user_id AND p.year=CAST(substr(NEW.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(NEW.transaction_date,6,2) AS INTEGER)
 AND EXISTS(SELECT 1 FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id AND dst.carry_amount>0)
 AND (SELECT COALESCE(SUM(dst.carry_amount),0) FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id)>
 p.carry_amount+COALESCE((SELECT SUM(CASE WHEN t.kind='INCOME' THEN t.amount WHEN t.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -t.amount ELSE 0 END) FROM t_transaction t WHERE t.user_id=p.user_id AND t.transaction_date>=printf('%04d-%02d-01',p.year,p.month) AND t.transaction_date<date(printf('%04d-%02d-01',p.year,p.month),'+1 month')),0)
);
END;
CREATE TRIGGER IF NOT EXISTS trg_finplan_carry_delete AFTER DELETE ON t_transaction
WHEN (CASE WHEN OLD.kind='INCOME' THEN OLD.amount WHEN OLD.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -OLD.amount ELSE 0 END)>0
BEGIN
 SELECT RAISE(ABORT,'FINPLAN_CARRY_PROTECTED') WHERE EXISTS(
 SELECT 1 FROM t_monthly_plan p
 WHERE p.user_id=OLD.user_id AND p.year=CAST(substr(OLD.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(OLD.transaction_date,6,2) AS INTEGER)
 AND EXISTS(SELECT 1 FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id AND dst.carry_amount>0)
 AND (SELECT COALESCE(SUM(dst.carry_amount),0) FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id)>
 p.carry_amount+COALESCE((SELECT SUM(CASE WHEN t.kind='INCOME' THEN t.amount WHEN t.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -t.amount ELSE 0 END) FROM t_transaction t WHERE t.user_id=p.user_id AND t.transaction_date>=printf('%04d-%02d-01',p.year,p.month) AND t.transaction_date<date(printf('%04d-%02d-01',p.year,p.month),'+1 month')),0)
);
END;
CREATE TRIGGER IF NOT EXISTS trg_finplan_carry_update_old AFTER UPDATE OF user_id,transaction_date,kind,amount ON t_transaction
WHEN ((OLD.user_id=NEW.user_id AND substr(OLD.transaction_date,1,7)=substr(NEW.transaction_date,1,7)) AND (CASE WHEN NEW.kind='INCOME' THEN NEW.amount WHEN NEW.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -NEW.amount ELSE 0 END)<(CASE WHEN OLD.kind='INCOME' THEN OLD.amount WHEN OLD.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -OLD.amount ELSE 0 END)) OR (NOT (OLD.user_id=NEW.user_id AND substr(OLD.transaction_date,1,7)=substr(NEW.transaction_date,1,7)) AND (CASE WHEN OLD.kind='INCOME' THEN OLD.amount WHEN OLD.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -OLD.amount ELSE 0 END)>0)
BEGIN
 SELECT RAISE(ABORT,'FINPLAN_CARRY_PROTECTED') WHERE EXISTS(
 SELECT 1 FROM t_monthly_plan p
 WHERE p.user_id=OLD.user_id AND p.year=CAST(substr(OLD.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(OLD.transaction_date,6,2) AS INTEGER)
 AND EXISTS(SELECT 1 FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id AND dst.carry_amount>0)
 AND (SELECT COALESCE(SUM(dst.carry_amount),0) FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id)>
 p.carry_amount+COALESCE((SELECT SUM(CASE WHEN t.kind='INCOME' THEN t.amount WHEN t.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -t.amount ELSE 0 END) FROM t_transaction t WHERE t.user_id=p.user_id AND t.transaction_date>=printf('%04d-%02d-01',p.year,p.month) AND t.transaction_date<date(printf('%04d-%02d-01',p.year,p.month),'+1 month')),0)
);
END;
CREATE TRIGGER IF NOT EXISTS trg_finplan_carry_update_new AFTER UPDATE OF user_id,transaction_date,kind,amount ON t_transaction
WHEN NOT (OLD.user_id=NEW.user_id AND substr(OLD.transaction_date,1,7)=substr(NEW.transaction_date,1,7)) AND (CASE WHEN NEW.kind='INCOME' THEN NEW.amount WHEN NEW.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -NEW.amount ELSE 0 END)<0
BEGIN
 SELECT RAISE(ABORT,'FINPLAN_CARRY_PROTECTED') WHERE EXISTS(
 SELECT 1 FROM t_monthly_plan p
 WHERE p.user_id=NEW.user_id AND p.year=CAST(substr(NEW.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(NEW.transaction_date,6,2) AS INTEGER)
 AND EXISTS(SELECT 1 FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id AND dst.carry_amount>0)
 AND (SELECT COALESCE(SUM(dst.carry_amount),0) FROM t_monthly_plan dst WHERE dst.user_id=p.user_id AND dst.carry_from_id=p.id)>
 p.carry_amount+COALESCE((SELECT SUM(CASE WHEN t.kind='INCOME' THEN t.amount WHEN t.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -t.amount ELSE 0 END) FROM t_transaction t WHERE t.user_id=p.user_id AND t.transaction_date>=printf('%04d-%02d-01',p.year,p.month) AND t.transaction_date<date(printf('%04d-%02d-01',p.year,p.month),'+1 month')),0)
);
END;
