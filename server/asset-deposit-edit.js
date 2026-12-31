import {isCarryProtected,carryProtectedMessage} from './carry-protection.js';
// Change the existing deposit, not a second deposit. Active allocations are corrected
// atomically; confirmed transfers are released and, on the same bank, reused.
export async function editAssetDeposit({request,env,uid,json}){
 const b=await request.json().catch(()=>null),db=env.DB,q=(sql,...args)=>db.prepare(sql).bind(...args),bad=message=>json({error:message},409);
 if(!b||typeof b.id!=='string'||typeof b.category_id!=='string'||typeof b.bank_id!=='string'||!Number.isSafeInteger(b.amount)||b.amount<=0||typeof b.transaction_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.transaction_date)||!Number.isFinite(Date.parse(b.transaction_date))||new Date(b.transaction_date).toISOString().slice(0,10)!==b.transaction_date||b.notes!=null&&(typeof b.notes!=='string'||b.notes.length>1000))return json({error:'Data perubahan tidak valid'},400);
 const old=await q("SELECT t.*,d.plan_id,d.planned_amount,d.portfolio_allocation_json,d.notes AS plan_notes,d.category_id AS plan_category,p.status,p.year,p.month,a.kind AS asset_kind,a.name AS asset_name,(SELECT bank.account_id FROM t_asset_deposit_bank bank WHERE bank.user_id=t.user_id AND bank.transaction_id=t.id) AS recorded_bank FROM t_transaction t JOIN t_monthly_plan_detail d ON d.id=t.plan_detail_id AND d.user_id=t.user_id JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=t.user_id JOIN m_account a ON a.id=t.to_account_id AND a.user_id=t.user_id WHERE t.user_id=? AND t.id=? AND t.kind IN ('SAVING_DEPOSIT','INVESTMENT_BUY') AND t.obligation_id IS NULL AND t.split_id IS NULL AND t.related_transaction_id IS NULL AND t.from_account_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t.user_id AND z.related_transaction_id=t.id)",uid,b.id).first();
 if(!old||old.status==='CLOSED')return bad('Setoran tidak ditemukan atau periode terkunci.');
 if(old.amount!==b.expected_amount||old.plan_detail_id!==b.expected_detail_id||old.transaction_date!==b.expected_date)return bad('Setoran berubah. Muat ulang.');
 if(b.transaction_date.slice(0,7)!==old.transaction_date.slice(0,7))return bad('Perubahan tanggal hanya dalam periode yang sama. Koreksi lintas bulan belum tersedia.');
 const [category,bank]=await Promise.all([
 q("SELECT id FROM m_category c WHERE c.user_id=? AND c.id=? AND c.kind=? AND c.active=1 AND NOT EXISTS(SELECT 1 FROM m_category z WHERE z.user_id=c.user_id AND z.parent_id=c.id AND z.active=1)",uid,b.category_id,old.asset_kind).first(),
 q("SELECT id FROM m_account WHERE user_id=? AND id=? AND id<>? AND active=1 AND kind IN ('BANK','CASH','SAVING','INVESTMENT')",uid,b.bank_id,old.to_account_id).first()]);
 if(!category||!bank)return bad('Pilih subkategori aktif dan rekening tujuan yang valid.');
 const sameDetail=old.plan_category===b.category_id;
 const destinations=sameDetail?[]:(await q("SELECT id,planned_amount,portfolio_allocation_json FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND category_id=? AND obligation_id IS NULL",uid,old.plan_id,b.category_id).all()).results;
 if(destinations.length>1)return bad('Pos anggaran tujuan ganda.');
 const target=destinations[0],destId=sameDetail?old.plan_detail_id:target?.id||crypto.randomUUID();
 function parts(value){try{const p=JSON.parse(value||'[]');return Array.isArray(p)?p:null}catch{return null}}
 const oldParts=parts(old.portfolio_allocation_json),newParts=parts(target?.portfolio_allocation_json);
 if(!oldParts||!newParts)return bad('Alokasi portofolio tidak valid.');
 if((oldParts.length||newParts.length)&&(!sameDetail||b.amount!==old.amount))return bad('Pos berasal dari kalkulator alokasi. Sesuaikan alokasi kalkulator terlebih dahulu.');
 const allDist=async id=>(await q("SELECT id,account_id,amount,transferred_on FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=? ORDER BY id",uid,id).all()).results;
 const [sourceRows,targetRows,otherActual,destActual]=await Promise.all([allDist(old.plan_detail_id),target?allDist(target.id):[],q("SELECT COALESCE(SUM(amount),0) AS n FROM t_transaction WHERE user_id=? AND plan_detail_id=? AND id<>?",uid,old.plan_detail_id,old.id).first(),target?q("SELECT COALESCE(SUM(amount),0) AS n FROM t_transaction WHERE user_id=? AND plan_detail_id=?",uid,target.id).first():{n:0}]);
 const sourceBank=old.recorded_bank||b.previous_bank_id||(new Set(sourceRows.map(r=>r.account_id)).size===1?sourceRows[0]?.account_id:null);
 if(sourceRows.length&&!sourceBank)return bad('Pilih rekening distribusi lama untuk koreksi.');
 if(old.recorded_bank&&b.previous_bank_id&&old.recorded_bank!==b.previous_bank_id)return bad('Rekening lama berubah. Muat ulang.');
 if(sourceBank&&sourceRows.length&&!sourceRows.some(r=>r.account_id===sourceBank))return bad('Rekening distribusi lama tidak ditemukan.');
 const sameBank=sourceBank===b.bank_id;
 const sum=rs=>rs.reduce((n,r)=>n+r.amount,0);
 const needRemove=sameDetail&&sameBank?Math.max(0,old.amount-b.amount):old.amount;
 const selected=sourceRows.filter(r=>r.account_id===sourceBank).sort((a,z)=>Number(!!a.transferred_on)-Number(!!z.transferred_on));
 if(needRemove>sum(selected)&&sourceRows.some(r=>r.account_id!==sourceBank))return bad('Nominal pada rekening lama tidak cukup untuk koreksi. Periksa pembagian rekening lama.');
 let remaining=Math.min(needRemove,sum(selected)),released=0;
 const reductions=[];
 for(const r of selected){const take=Math.min(remaining,r.amount);if(take){reductions.push({...r,take});if(r.transferred_on)released+=take;remaining-=take;}}
 const removed=reductions.reduce((n,r)=>n+r.take,0);
 const newAllocated=sameDetail&&sameBank?Math.max(0,b.amount-old.amount):b.amount;
 const reuse=sameBank?Math.min(released,newAllocated):0;
 const pending=newAllocated-reuse;
 const sourceFunding=sum(sourceRows)-removed+(sameDetail?newAllocated:0);
 const destFunding=sum(targetRows)+newAllocated;
 const oldPlanAmount=Math.max(0,old.planned_amount-old.amount+(sameDetail?b.amount:0),otherActual.n+(sameDetail?b.amount:0),sourceFunding);
 const destPlanAmount=sameDetail?oldPlanAmount:Math.max(target?.planned_amount||0,destActual.n+b.amount,destFunding);
 if(!Number.isSafeInteger(oldPlanAmount)||!Number.isSafeInteger(destPlanAmount))return bad('Nominal anggaran tidak valid.');
 const rowSnapshot=rs=>JSON.stringify(rs);
 const rowGuard="(SELECT COUNT(*) FROM t_fund_distribution f WHERE f.user_id=? AND f.plan_detail_id=?)=json_array_length(?) AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM t_fund_distribution f WHERE f.user_id=? AND f.plan_detail_id=? AND f.id=json_extract(j.value,'$.id') AND f.account_id=json_extract(j.value,'$.account_id') AND f.amount=json_extract(j.value,'$.amount') AND f.transferred_on IS json_extract(j.value,'$.transferred_on')))";
 const rowArgs=(id,rs)=>[uid,id,rowSnapshot(rs),rowSnapshot(rs),uid,id];
 // The first write must fail on stale state, guaranteeing no partial changes.
 const guard="EXISTS(SELECT 1 FROM t_transaction t JOIN t_monthly_plan_detail d ON d.id=t.plan_detail_id AND d.user_id=t.user_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE t.user_id=? AND t.id=? AND t.amount=? AND t.transaction_date=? AND t.plan_detail_id=? AND t.to_account_id=? AND t.kind=? AND t.obligation_id IS NULL AND t.split_id IS NULL AND t.related_transaction_id IS NULL AND t.from_account_id IS NULL AND p.status!='CLOSED' AND d.planned_amount=? AND d.portfolio_allocation_json IS ? AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t.user_id AND z.related_transaction_id=t.id) AND (SELECT COALESCE(SUM(z.amount),0) FROM t_transaction z WHERE z.user_id=t.user_id AND z.plan_detail_id=d.id AND z.id<>t.id)=?) AND EXISTS(SELECT 1 FROM m_category c WHERE c.user_id=? AND c.id=? AND c.kind=? AND c.active=1 AND NOT EXISTS(SELECT 1 FROM m_category x WHERE x.user_id=c.user_id AND x.parent_id=c.id AND x.active=1)) AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=? AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND (SELECT account_id FROM t_asset_deposit_bank WHERE user_id=? AND transaction_id=?) IS ? AND "+rowGuard;
 const args=[uid,old.id,old.amount,old.transaction_date,old.plan_detail_id,old.to_account_id,old.kind,old.planned_amount,old.portfolio_allocation_json??null,otherActual.n,uid,b.category_id,old.asset_kind,uid,b.bank_id,uid,old.id,old.recorded_bank??null,...rowArgs(old.plan_detail_id,sourceRows)];
 let checks=guard;
 if(!sameDetail){
  if(target){checks+=" AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE d.user_id=? AND d.id=? AND d.plan_id=? AND d.category_id=? AND d.planned_amount=? AND d.portfolio_allocation_json IS ? AND (SELECT COALESCE(SUM(t.amount),0) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id)=?) AND "+rowGuard;args.push(uid,target.id,old.plan_id,b.category_id,target.planned_amount,target.portfolio_allocation_json??null,destActual.n,...rowArgs(target.id,targetRows));}
  else{checks+=" AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND category_id=? AND obligation_id IS NULL)";args.push(uid,old.plan_id,b.category_id);}
 }
 if(b.amount!==old.amount||b.transaction_date!==old.transaction_date){checks+=" AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=? AND t.id<>? AND (t.from_account_id=? OR t.to_account_id=?) AND t.transaction_date>=MIN(?,?))";args.push(uid,old.id,old.to_account_id,old.to_account_id,old.transaction_date,b.transaction_date);}
 // Avoid silently changing a canceled transfer's historical linkage.
 const deleting=reductions.filter(r=>r.take===r.amount&&!r.transferred_on).map(r=>r.id);
 checks+=" AND NOT EXISTS(SELECT 1 FROM t_fund_transfer_audit a JOIN json_each(?) j ON a.distribution_id=j.value WHERE a.user_id=?)";args.push(JSON.stringify(deleting),uid);
 const writes=[q("INSERT INTO t_asset_deposit_revision(id,user_id,transaction_id,old_detail_id,new_detail_id,old_bank_id,new_bank_id,old_amount,new_amount,old_date,new_date) VALUES(CASE WHEN "+checks+" THEN ? ELSE NULL END,?,?,?,?,?,?,?,?,?,?)",...args,crypto.randomUUID(),uid,old.id,old.plan_detail_id,destId,sourceBank,b.bank_id,old.amount,b.amount,old.transaction_date,b.transaction_date)];
 writes.push(q("UPDATE t_monthly_plan_detail SET planned_amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=?",oldPlanAmount,uid,uid,old.plan_detail_id));
 if(!sameDetail){if(target)writes.push(q("UPDATE t_monthly_plan_detail SET planned_amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=?",destPlanAmount,uid,uid,destId));else writes.push(q("INSERT INTO t_monthly_plan_detail(id,user_id,plan_id,category_id,original_amount,planned_amount,notes,created_by,changed_by) VALUES(?,?,?,?,?,?,?,?,?)",destId,uid,old.plan_id,b.category_id,destPlanAmount,destPlanAmount,"Otomatis dari penambahan aset",uid,uid));}
 const record=(detail,id,source,dest,amount,kind)=>q("INSERT INTO t_distribution_adjustment(id,user_id,plan_id,plan_detail_id,distribution_id,account_id,target_account_id,amount,kind) VALUES(?,?,?,?,?,?,?,?,?)",crypto.randomUUID(),uid,old.plan_id,detail,id,source,dest,amount,kind);
 for(const r of reductions){if(r.transferred_on)writes.push(record(old.plan_detail_id,r.id,r.account_id,null,r.take,'RELEASE'));writes.push(r.take===r.amount?q("DELETE FROM t_fund_distribution WHERE user_id=? AND id=?",uid,r.id):q("UPDATE t_fund_distribution SET amount=amount-?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=?",r.take,uid,uid,r.id));}
 if(reuse){const id=crypto.randomUUID();writes.push(record(destId,id,b.bank_id,b.bank_id,reuse,'REUSE'),q("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,transferred_on,created_by,changed_by) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP,?,?)",id,uid,destId,b.bank_id,reuse,uid,uid));}
 if(pending)writes.push(q("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL DO UPDATE SET amount=t_fund_distribution.amount+excluded.amount,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP",crypto.randomUUID(),uid,destId,b.bank_id,pending,uid,uid));
 writes.push(q("UPDATE t_transaction SET category_id=?,plan_detail_id=?,amount=?,cost_basis=?,transaction_date=?,notes=?,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE user_id=? AND id=?",b.category_id,destId,b.amount,b.amount,b.transaction_date,b.notes??null,uid,uid,old.id),q("INSERT INTO t_asset_deposit_bank(user_id,transaction_id,account_id) VALUES(?,?,?) ON CONFLICT(user_id,transaction_id) DO UPDATE SET account_id=excluded.account_id",uid,old.id,b.bank_id));
 try{await db.batch(writes);return json({id:old.id,plan_detail_id:destId,account_id:b.bank_id});}catch(e){return bad(isCarryProtected(e)?carryProtectedMessage:'Setoran tidak dapat diubah. Periksa realisasi, distribusi, periode, atau mutasi berikutnya.');}
}
