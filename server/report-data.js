// Read-only report data: bounded grouped queries, no transaction creation.
export async function reportData({request,env,uid,json}){
 if(request.method!=="GET")return json({error:"Metode tidak tersedia"},405);
 const period=new URL(request.url).searchParams.get("period");
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||"")||Number(period.slice(0,4))<1901)return json({error:"Periode tidak valid"},400);
 const year=Number(period.slice(0,4)),prev=year-1,start=prev+"-01-01",end=year+"-12-31",db=env.DB;
 const read=async(sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
 const [plans,flows,accounts,moves,obligations,rates,payments,dist]=await Promise.all([
 read("SELECT p.year,p.month,d.category_id,c.kind,c.name,c.parent_id,SUM(d.planned_amount) AS amount FROM t_monthly_plan p JOIN t_monthly_plan_detail d ON d.user_id=p.user_id AND d.plan_id=p.id JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE p.user_id=? AND p.year BETWEEN ? AND ? GROUP BY p.year,p.month,d.category_id ORDER BY p.year,p.month,c.sort_order,c.name",uid,prev,year),
 read("SELECT substr(t.transaction_date,1,7) AS period,CASE WHEN t.kind='DEBT_PAYMENT' AND a.kind='INVESTMENT' THEN 'INVESTMENT_INSTALLMENT' ELSE t.kind END AS kind,SUM(t.amount) AS amount,SUM(COALESCE(t.cost_basis,t.amount)) AS cost FROM t_transaction t LEFT JOIN m_account a ON a.user_id=t.user_id AND a.id=t.to_account_id WHERE t.user_id=? AND t.transaction_date BETWEEN ? AND ? GROUP BY 1,2",uid,start,end),
 read("SELECT id,name,kind,portfolio_type,opening_balance,created_on FROM m_account WHERE user_id=? AND kind IN ('SAVING','INVESTMENT')",uid),
 read("WITH movements AS (SELECT to_account_id AS account_id,transaction_date,amount AS delta FROM t_transaction WHERE user_id=? AND to_account_id IS NOT NULL AND transaction_date<=? UNION ALL SELECT from_account_id,transaction_date,-COALESCE(cost_basis,amount) FROM t_transaction WHERE user_id=? AND from_account_id IS NOT NULL AND transaction_date<=?) SELECT m.account_id,CASE WHEN m.transaction_date<? THEN 'OPEN' ELSE substr(m.transaction_date,1,7) END AS period,SUM(m.delta) AS delta FROM movements m JOIN m_account a ON a.id=m.account_id AND a.user_id=? AND a.kind IN ('SAVING','INVESTMENT') GROUP BY 1,2",uid,end,uid,end,start,uid),
 read("SELECT id,name,kind,principal,start_date,due_date,tenor,installment_amount,opening_paid_installments,status,created_on FROM t_obligation WHERE user_id=?",uid),
 read("SELECT obligation_id,start_installment,monthly_amount FROM t_mortgage_rate WHERE user_id=? ORDER BY obligation_id,start_installment",uid),
 read("SELECT obligation_id,COALESCE(installment_no,0) AS installment_no,CASE WHEN transaction_date<? THEN 'OPEN' ELSE substr(transaction_date,1,7) END AS period,SUM(amount) AS amount FROM t_transaction WHERE user_id=? AND transaction_date<=? AND kind IN ('KPR_PAYMENT','DEBT_PAYMENT','CREDIT_CARD_PAYMENT','RECEIVABLE_PAYMENT') AND obligation_id IS NOT NULL GROUP BY 1,2,3",start,uid,end),
 read("SELECT p.year,p.month,f.account_id,a.name,SUM(f.amount) AS amount,SUM(CASE WHEN f.transferred_on IS NOT NULL THEN f.amount ELSE 0 END) AS transferred FROM t_fund_distribution f JOIN t_monthly_plan_detail d ON d.user_id=f.user_id AND d.id=f.plan_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id JOIN m_account a ON a.user_id=f.user_id AND a.id=f.account_id WHERE f.user_id=? AND p.year BETWEEN ? AND ? GROUP BY p.year,p.month,f.account_id ORDER BY p.year,p.month,a.name",uid,prev,year)
 ]);
 return json({data:{period,plans,flows,accounts,moves,obligations,rates,payments,dist}});
}
