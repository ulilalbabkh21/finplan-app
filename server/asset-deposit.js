import {isCarryProtected,carryProtectedMessage} from './carry-protection.js';
import {editAssetDeposit} from './asset-deposit-edit.js';
import {paymentFingerprint} from './payment-fingerprint.js';
// Deposits create or reuse the mapped monthly budget and a planned bank distribution atomically.
export async function assetDeposit({request,env,uid,json}){
 if(request.method==="PATCH")return await editAssetDeposit({request,env,uid,json});
 if(request.method!=="POST")return json({error:"Metode tidak tersedia"},405);
 const b=await request.json().catch(()=>null),date=b?.transaction_date,amount=b?.amount,token=b?.idempotency_key;
 if(typeof b?.account_id!=="string"||typeof b.bank_id!=="string"||b.bank_id===b.account_id||b.category_id!=null&&typeof b.category_id!=="string"||!Number.isSafeInteger(amount)||amount<=0||typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||Number(date.slice(0,4))<1900||typeof token!=="string"||!/^[A-Za-z0-9_-]{16,128}$/.test(token)||typeof(b.notes??"")!=="string"||(b.notes??"").length>1000)return json({error:"Data penambahan dana tidak valid"},400);
 const db=env.DB,[year,month]=date.split("-").map(Number),period=date.slice(0,7),q=(sql,...args)=>db.prepare(sql).bind(...args);
 const fingerprint=await paymentFingerprint(['ASSET_DEPOSIT',b.account_id,b.bank_id,date,amount,b.notes??null,...(b.category_id?[b.category_id]:[])]);
 const old=await q("SELECT id,request_fingerprint FROM t_transaction WHERE user_id=? AND idempotency_key=?",uid,token).first();
 if(old)return old.request_fingerprint===fingerprint?json({id:old.id,period,already_saved:true}):json({error:"Token sudah digunakan"},409);
 const [asset,bank,plan]=await Promise.all([
 q("SELECT a.id,a.kind,c.id AS portfolio_category_id FROM m_account a JOIN m_category c ON c.user_id=a.user_id AND c.id=COALESCE(?,a.portfolio_category_id) WHERE a.user_id=? AND a.id=? AND a.active=1 AND a.portfolio_type IS NOT NULL AND a.kind IN ('SAVING','INVESTMENT') AND c.active=1 AND c.kind=a.kind AND NOT EXISTS(SELECT 1 FROM m_category z WHERE z.user_id=c.user_id AND z.parent_id=c.id AND z.active=1)",b.category_id??null,uid,b.account_id).first(),
 q("SELECT id FROM m_account WHERE user_id=? AND id=? AND active=1 AND kind IN ('BANK','CASH','SAVING','INVESTMENT')",uid,b.bank_id).first(),
 q("SELECT id,status FROM t_monthly_plan WHERE user_id=? AND year=? AND month=?",uid,year,month).first()]);
 if(!asset||!bank)return json({error:"Portofolio belum dipetakan atau bank tidak aktif"},409);
 if(plan?.status==="CLOSED")return json({error:"Periode Rencana Bulanan terkunci"},409);
 const category=asset.portfolio_category_id,kind=asset.kind==="SAVING"?"SAVING_DEPOSIT":"INVESTMENT_BUY";
 const details=plan?(await q("SELECT id,planned_amount,portfolio_allocation_json FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND category_id=? AND obligation_id IS NULL",uid,plan.id,category).all()).results:[];
 if(details.length>1)return json({error:"Pos anggaran ganda; periksa Rencana Bulanan"},409);
 const d=details[0],pid=plan?.id??crypto.randomUUID(),did=d?.id??crypto.randomUUID(),tid=crypto.randomUUID();
 const [actual,dist]=d?await Promise.all([q("SELECT COALESCE(SUM(amount),0) AS n,COALESCE(SUM(CASE WHEN to_account_id=? THEN amount ELSE 0 END),0) AS own FROM t_transaction WHERE user_id=? AND plan_detail_id=?",asset.id,uid,did).first(),q("SELECT COALESCE(SUM(amount),0) AS n,COALESCE(SUM(CASE WHEN account_id=? THEN amount ELSE 0 END),0) AS own FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=?",bank.id,uid,did).first()]):[{n:0,own:0},{n:0,own:0}];
 let parts=[];try{parts=JSON.parse(d?.portfolio_allocation_json||"[]")}catch{return json({error:"Alokasi portofolio tidak valid"},409)}
 if(!Array.isArray(parts))return json({error:"Alokasi portofolio tidak valid"},409);
 if(parts.length&&actual.own+amount>(parts.find(x=>x.portfolio_id===asset.id)?.amount??0))return json({error:"Realisasi melebihi alokasi portofolio. Ubah alokasi melalui kalkulator terlebih dahulu."},409);
 // Existing bank distributions are earmarked plans, not confirmed bank transfers.
 const extra=Math.max(0,amount-dist.own,actual.n+amount-dist.n);
 const target=Math.max(d?.planned_amount||0,actual.n+amount,dist.n+extra);
 if(!Number.isSafeInteger(target)||!Number.isSafeInteger(extra)||parts.length&&target>d.planned_amount)return json({error:"Alokasi bank atau anggaran belum cukup. Sesuaikan Rencana Bulanan."},409);
 const writes=[];
 if(!plan)writes.push(q("INSERT INTO t_monthly_plan(id,user_id,year,month,created_by,changed_by) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,year,month) DO NOTHING",pid,uid,year,month,uid,uid));
 if(!d)writes.push(q("INSERT INTO t_monthly_plan_detail(id,user_id,plan_id,category_id,original_amount,planned_amount,notes,created_by,changed_by) SELECT CASE WHEN EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND id=? AND status!='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND category_id=? AND obligation_id IS NULL) THEN ? ELSE NULL END,?,?,?,?,?,?,?,?",uid,pid,uid,pid,category,did,uid,pid,category,target,target,"Otomatis dari penambahan aset",uid,uid));
 else if(target!==d.planned_amount)writes.push(q("UPDATE t_monthly_plan_detail SET planned_amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND planned_amount=? AND portfolio_allocation_json IS ?",target,uid,uid,did,d.planned_amount,d.portfolio_allocation_json??null));
 const guard="EXISTS(SELECT 1 FROM m_account a JOIN m_category c ON c.user_id=a.user_id WHERE a.user_id=? AND a.id=? AND a.kind=? AND a.active=1 AND a.portfolio_type IS NOT NULL AND c.id=? AND c.kind=a.kind AND c.active=1 AND NOT EXISTS(SELECT 1 FROM m_category z WHERE z.user_id=c.user_id AND z.parent_id=c.id AND z.active=1)) AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=? AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND d.id=? AND d.category_id=? AND d.obligation_id IS NULL AND d.planned_amount=? AND d.portfolio_allocation_json IS ? AND p.year=? AND p.month=? AND p.status!='CLOSED' AND ?=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id),0) AND ?=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id AND t.to_account_id=?),0) AND ?=COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id),0) AND ?=COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id AND f.account_id=?),0)) AND NOT EXISTS(SELECT 1 FROM t_transaction WHERE user_id=? AND idempotency_key=?)";
 writes.push(q("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,category_id,plan_detail_id,to_account_id,cost_basis,idempotency_key,notes,created_by,changed_by,request_fingerprint) SELECT CASE WHEN "+guard+" THEN ? ELSE NULL END,?,?,?,?,?,?,?,?,?,?,?,?,?",uid,asset.id,asset.kind,category,uid,bank.id,uid,did,category,target,d?.portfolio_allocation_json??null,year,month,actual.n,actual.own,asset.id,dist.n,dist.own,bank.id,uid,token,tid,uid,date,kind,amount,category,did,asset.id,amount,token,b.notes??null,uid,uid,fingerprint));
 if(extra>0)writes.push(q("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL DO UPDATE SET amount=t_fund_distribution.amount+excluded.amount,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP",crypto.randomUUID(),uid,did,bank.id,extra,uid,uid));
 writes.push(q("INSERT INTO t_asset_deposit_bank(user_id,transaction_id,account_id) VALUES(?,?,?)",uid,tid,bank.id));
 try{await db.batch(writes)}catch(e){return json({error:isCarryProtected(e)?carryProtectedMessage:"Data anggaran, portofolio atau distribusi berubah; tidak ada transaksi parsial. Muat ulang."},409)}
 return json({id:tid,period,plan_detail_id:did,account_id:bank.id},201);
}

