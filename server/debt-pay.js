import {paymentCategoryAllowed} from '../public/assets/js/payment-category.js';
import {isCarryProtected,carryProtectedMessage} from './carry-protection.js';
import {paymentFingerprint} from './payment-fingerprint.js';
// Atomic debt payment, monthly budget and planned bank distribution.
// Receivable receipts retain their original endpoint; credit cards use separate linked budget rows.
export function paymentBudget({left,monthly,monthPaid,amount,planned,actual,distributed,atBank}){
 const due=monthly?Math.min(monthly,left+monthPaid):amount;
 const pending=Math.max(amount,due-monthPaid);
 const target=Math.max(planned,actual+pending,distributed);
 const extra=Math.max(0,pending-atBank,actual+amount-distributed);
 return {due,pending,target,extra,valid:Number.isSafeInteger(target)&&Number.isSafeInteger(extra)&&extra<=target-distributed};
}
export async function debtPay({request,env,uid,json,card=false}){
 const obligationKind=card?"CREDIT_CARD":"DEBT",paymentKind=card?"CREDIT_CARD_PAYMENT":"DEBT_PAYMENT";
 if(request.method!=="POST")return json({error:"Metode tidak tersedia"},405);
 if(!request.headers.get("Content-Type")?.startsWith("application/json"))return json({error:"JSON diperlukan"},415);
 const b=await request.json().catch(()=>null),date=b?.transaction_date,amount=b?.amount,token=b?.idempotency_key;
 if(typeof b?.obligation_id!=="string"||typeof b.category_id!=="string"||typeof b.account_id!=="string"||!Number.isSafeInteger(amount)||amount<=0||typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||Number(date.slice(0,4))<1900||typeof token!=="string"||!/^[A-Za-z0-9_-]{16,128}$/.test(token))return json({error:"Periksa hutang, subkategori, bank, nominal dan tanggal pembayaran."},400);
 const db=env.DB,year=Number(date.slice(0,4)),month=Number(date.slice(5,7)),period=date.slice(0,7);
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const fingerprint=await paymentFingerprint([paymentKind,b.obligation_id,b.category_id,b.account_id,date,amount]);
 const old=await q("SELECT id,request_fingerprint FROM t_transaction WHERE user_id=? AND idempotency_key=?",uid,token).first();
 if(old)return old.request_fingerprint===fingerprint?json({id:old.id,period,already_saved:true}):json({error:"Token pembayaran sudah digunakan."},409);
 const o=await q("SELECT o.id,o.kind,o.status,o.start_date,o.account_id,o.principal,o.installment_amount,o.opening_paid_installments,COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=o.user_id AND t.obligation_id=o.id AND t.kind='"+paymentKind+"'),0) AS paid,COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=o.user_id AND t.obligation_id=o.id AND t.kind='"+paymentKind+"' AND substr(t.transaction_date,1,7)=?),0) AS month_paid FROM t_obligation o WHERE o.user_id=? AND o.id=? AND o.kind='"+obligationKind+"'",period,uid,b.obligation_id).first();
 if(!o||o.status!=="ACTIVE"||o.start_date&&date<o.start_date)return json({error:"Hutang tidak aktif atau tanggal tidak valid."},409);
 const left=o.principal-(o.installment_amount||0)*o.opening_paid_installments-o.paid;
 if(amount>left)return json({error:"Nominal melebihi sisa hutang."},409);
 const [cat,bank,asset,plan]=await Promise.all([
  q("SELECT c.id,c.kind,c.name FROM m_category c JOIN m_category p ON p.user_id=c.user_id AND p.id=c.parent_id WHERE c.user_id=? AND c.id=? AND c.active=1 AND p.active=1 AND NOT EXISTS(SELECT 1 FROM m_category z WHERE z.user_id=c.user_id AND z.parent_id=c.id AND z.active=1)",uid,b.category_id).first(),
  q("SELECT id FROM m_account WHERE user_id=? AND id=? AND active=1 AND kind IN ('BANK','CASH','SAVING','INVESTMENT')",uid,b.account_id).first(),
  o.account_id?q("SELECT id,portfolio_category_id FROM m_account WHERE user_id=? AND id=? AND kind='INVESTMENT' AND active=1 AND portfolio_type IS NOT NULL",uid,o.account_id).first():Promise.resolve(null),
  q("SELECT id,status FROM t_monthly_plan WHERE user_id=? AND year=? AND month=?",uid,year,month).first()
 ]);
 if(!bank)return json({error:"Bank tujuan tidak aktif atau tidak ditemukan."},409);
 if(!cat||!paymentCategoryAllowed(cat.name,obligationKind)||o.account_id&&(!asset||asset.portfolio_category_id!==cat.id||!["SAVING","INVESTMENT"].includes(cat.kind))||!o.account_id&&cat.kind!=="OBLIGATION")return json({error:"Pilih subkategori kewajiban aktif. Cicilan investasi wajib mengikuti subkategori portofolionya."},409);
 if(plan?.status==="CLOSED")return json({error:"Rencana Bulanan periode pembayaran sudah ditutup."},409);
 const candidates=plan?(await q("SELECT id,category_id,obligation_id,planned_amount,portfolio_allocation_json FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND (obligation_id=? OR (obligation_id IS NULL AND category_id=?)) ORDER BY CASE WHEN obligation_id=? THEN 0 ELSE 1 END,id",uid,plan.id,o.id,cat.id,o.id).all()).results:[];
 const linked=candidates.filter(d=>d.obligation_id===o.id),generic=candidates.filter(d=>d.obligation_id===null);
 if(linked.length>1||generic.length>1||linked.some(d=>d.category_id!==cat.id)||asset&&linked.length)return json({error:"Pos anggaran tidak konsisten. Periksa Rencana Bulanan terlebih dahulu."},409);
 if(card&&!linked.length&&generic.length&&(await q("SELECT 1 FROM t_transaction WHERE user_id=? AND plan_detail_id=? LIMIT 1",uid,generic[0].id).first()))return json({error:"Pos lama sudah memiliki transaksi. Periksa relasinya sebelum membayar."},409);
 const detail=card?linked[0]||generic[0]:asset?generic[0]:linked[0]||generic[0],planId=plan?.id||crypto.randomUUID(),detailId=detail?.id||crypto.randomUUID(),detailObligation=card?o.id:detail?detail.obligation_id:asset?null:o.id;
 const [actualRow,distributionRows]=detail?await Promise.all([
  q("SELECT COALESCE(SUM(amount),0) AS n FROM t_transaction WHERE user_id=? AND plan_detail_id=?",uid,detailId).first(),
  q("SELECT account_id,SUM(amount) AS n FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=? GROUP BY account_id",uid,detailId).all()
 ]):[{n:0},{results:[]}];
 const actual=Number(actualRow.n),distributed=distributionRows.results.reduce((n,d)=>n+d.n,0),atBank=distributionRows.results.find(d=>d.account_id===bank.id)?.n||0;
 if(detailObligation&&distributionRows.results.some(d=>d.account_id!==bank.id))return json({error:"Pos hutang ini sudah didistribusikan ke rekening berbeda. Periksa Distribusi Dana."},409);
 const budget=paymentBudget({left,monthly:card?(o.installment_amount||left+o.month_paid):o.installment_amount,monthPaid:o.month_paid,amount,planned:detail?.planned_amount||0,actual,distributed,atBank});
 if(!budget.valid)return json({error:"Alokasi bank melebihi sisa anggaran. Periksa Distribusi Dana."},409);
 if(detail?.portfolio_allocation_json&&budget.target>detail.planned_amount)return json({error:"Anggaran portofolio belum cukup. Sesuaikan kalkulator alokasi sebelum membayar."},409);
 const transactionId=crypto.randomUUID(),writes=[];
 if(!plan)writes.push(q("INSERT INTO t_monthly_plan(id,user_id,year,month,created_by,changed_by) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,year,month) DO NOTHING",planId,uid,year,month,uid,uid));
 if(!detail)writes.push(q("INSERT INTO t_monthly_plan_detail(id,user_id,plan_id,category_id,obligation_id,original_amount,planned_amount,notes,created_by,changed_by) SELECT CASE WHEN EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND id=? AND year=? AND month=? AND status!='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND (obligation_id=? OR (category_id=? AND obligation_id IS NULL))) THEN ? ELSE NULL END,?,?,?,?,?,?,?,?,?",uid,planId,year,month,uid,planId,o.id,cat.id,detailId,uid,planId,cat.id,detailObligation,budget.target,budget.target,"Otomatis dari pembayaran hutang",uid,uid));
 else if(card&&detail.obligation_id===null)writes.push(q("UPDATE t_monthly_plan_detail SET obligation_id=?,planned_amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND obligation_id IS NULL AND planned_amount=? AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=t_monthly_plan_detail.user_id AND t.plan_detail_id=t_monthly_plan_detail.id)",o.id,budget.target,uid,uid,detailId,detail.planned_amount));
 else if(budget.target!==detail.planned_amount)writes.push(q("UPDATE t_monthly_plan_detail SET planned_amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND planned_amount=? AND portfolio_allocation_json IS ? AND EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t_monthly_plan_detail.user_id AND p.id=t_monthly_plan_detail.plan_id AND p.status!='CLOSED')",budget.target,uid,uid,detailId,detail.planned_amount,detail.portfolio_allocation_json??null));
 const guard="EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=? AND o.id=? AND o.kind='"+obligationKind+"' AND o.status='ACTIVE' AND (o.start_date IS NULL OR o.start_date<=?) AND o.account_id IS ? AND o.principal=? AND o.installment_amount IS ? AND o.opening_paid_installments=? AND ?=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=o.user_id AND t.obligation_id=o.id AND t.kind='"+paymentKind+"'),0) AND ?=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=o.user_id AND t.obligation_id=o.id AND t.kind='"+paymentKind+"' AND substr(t.transaction_date,1,7)=?),0)) AND EXISTS(SELECT 1 FROM m_category c JOIN m_category p ON p.user_id=c.user_id AND p.id=c.parent_id WHERE c.user_id=? AND c.id=? AND c.kind=? AND c.active=1 AND p.active=1 AND NOT EXISTS(SELECT 1 FROM m_category z WHERE z.user_id=c.user_id AND z.parent_id=c.id AND z.active=1)) AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=? AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND (? IS NULL OR EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=? AND a.active=1 AND a.kind='INVESTMENT' AND a.portfolio_type IS NOT NULL AND a.portfolio_category_id=?)) AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND d.id=? AND d.category_id=? AND d.obligation_id IS ? AND d.planned_amount=? AND d.portfolio_allocation_json IS ? AND p.year=? AND p.month=? AND p.status!='CLOSED' AND ?=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id),0) AND ?=COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id),0) AND ?=COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id AND f.account_id=?),0) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail z WHERE z.user_id=d.user_id AND z.plan_id=d.plan_id AND z.obligation_id=? AND z.id<>d.id)) AND NOT EXISTS(SELECT 1 FROM t_transaction WHERE user_id=? AND idempotency_key=?)";
 const args=[uid,o.id,date,o.account_id??null,o.principal,o.installment_amount??null,o.opening_paid_installments,o.paid,o.month_paid,period,uid,cat.id,cat.kind,uid,bank.id,asset?.id??null,uid,asset?.id??null,cat.id,uid,detailId,cat.id,detailObligation,budget.target,detail?.portfolio_allocation_json??null,year,month,actual,distributed,atBank,bank.id,o.id,uid,token];
 writes.push(q("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,category_id,plan_detail_id,obligation_id,to_account_id,idempotency_key,notes,created_by,changed_by,request_fingerprint) SELECT CASE WHEN "+guard+" THEN ? ELSE NULL END,?,?,'"+paymentKind+"',?,?,?,?,?,?,'Pembayaran hutang terintegrasi',?,?,?",...args,transactionId,uid,date,amount,cat.id,detailId,o.id,asset?.id??null,token,uid,uid,fingerprint));
 if(budget.extra>0)writes.push(q("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL DO UPDATE SET amount=t_fund_distribution.amount+excluded.amount,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP",crypto.randomUUID(),uid,detailId,bank.id,budget.extra,uid,uid));
 try{await db.batch(writes)}catch(e){return json({error:isCarryProtected(e)?carryProtectedMessage:"Pembayaran tidak tersimpan. Periksa perubahan anggaran, saldo hutang, dan distribusi, lalu muat ulang. Tidak ada data parsial."},409)}
 return json({id:transactionId,period,plan_id:planId,plan_detail_id:detailId,account_id:bank.id},201);
}
