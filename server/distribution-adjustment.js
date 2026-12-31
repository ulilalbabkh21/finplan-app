// Released funds are earmarked by period and physical source account.
// Reuse creates a funded allocation without fabricating a bank transfer.
export async function distributionAdjustment({db,uid,request,year,month,json}){
 const scoped="p.user_id=? AND p.year=? AND p.month=?";
 if(request.method==='GET'){
   const result=await db.prepare("SELECT * FROM (SELECT j.id,j.user_id,j.plan_id,j.plan_detail_id,j.distribution_id,j.account_id,j.target_account_id,j.amount,j.kind,j.created_on,a.name AS account_name,dest.name AS target_account_name,c.name AS category_name,NULL AS notes FROM t_distribution_adjustment j JOIN t_monthly_plan p ON p.id=j.plan_id AND p.user_id=j.user_id LEFT JOIN m_account a ON a.id=j.account_id AND a.user_id=j.user_id LEFT JOIN m_account dest ON dest.id=j.target_account_id AND dest.user_id=j.user_id LEFT JOIN t_monthly_plan_detail d ON d.id=j.plan_detail_id AND d.user_id=j.user_id LEFT JOIN m_category c ON c.id=d.category_id AND c.user_id=d.user_id WHERE "+scoped+" UNION ALL SELECT j.id,j.user_id,j.plan_id,NULL,NULL,j.source_account_id,j.target_account_id,j.amount,'POOL_TRANSFER',j.created_on,a.name,dest.name,NULL,j.notes FROM t_distribution_pool_transfer j JOIN t_monthly_plan p ON p.id=j.plan_id AND p.user_id=j.user_id LEFT JOIN m_account a ON a.id=j.source_account_id AND a.user_id=j.user_id LEFT JOIN m_account dest ON dest.id=j.target_account_id AND dest.user_id=j.user_id WHERE "+scoped+") ORDER BY created_on,id").bind(uid,year,month,uid,year,month).all();
   const instructions=await db.prepare("SELECT i.id,i.user_id,i.plan_id,NULL AS plan_detail_id,NULL AS distribution_id,i.source_account_id AS account_id,i.target_account_id,i.amount,'POOL_INSTRUCTION' AS kind,i.created_on,i.notes,a.name AS account_name,z.name AS target_account_name,CASE WHEN t.id IS NOT NULL THEN 'CONFIRMED' WHEN i.cancelled_on IS NOT NULL THEN 'CANCELLED' ELSE 'PENDING' END AS status FROM t_distribution_pool_instruction i JOIN t_monthly_plan p ON p.id=i.plan_id AND p.user_id=i.user_id LEFT JOIN m_account a ON a.user_id=i.user_id AND a.id=i.source_account_id LEFT JOIN m_account z ON z.user_id=i.user_id AND z.id=i.target_account_id LEFT JOIN t_distribution_pool_transfer t ON t.user_id=i.user_id AND t.id=i.id WHERE "+scoped+" ORDER BY i.created_on,i.id").bind(uid,year,month).all();
   return json({data:[...result.results,...instructions.results]});
 }
 if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
 let b;try{const raw=await request.text();if(raw.length>4000)return json({error:'Payload terlalu besar'},413);b=JSON.parse(raw)}catch{return json({error:'JSON tidak valid'},400)}
 if(b?.operation==='RESTORE_CANCELLED_TRANSFER')return restoreCancelled({db,uid,year,month,b,json});
 if(b?.operation==='APPLY_NET')return applyNet({db,uid,year,month,b,json});
 if(b?.operation==='CONFIRM_POOL_GROUP'){
   const ids=b.ids;
   if(b.confirmed_move!==true||!Array.isArray(ids)||!ids.length||ids.length>50||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!/^[-a-f0-9]{36}$/i.test(id)))return json({error:'Instruksi tidak valid'},400);
   const marks=ids.map(()=>'?').join(',');
   const rows=(await db.prepare("SELECT i.*,p.status AS period_status,t.id AS transfer_id FROM t_distribution_pool_instruction i JOIN t_monthly_plan p ON p.id=i.plan_id AND p.user_id=i.user_id LEFT JOIN t_distribution_pool_transfer t ON t.id=i.id AND t.user_id=i.user_id WHERE i.user_id=? AND p.year=? AND p.month=? AND i.id IN ("+marks+")").bind(uid,year,month,...ids).all()).results;
   const first=rows[0];
   if(rows.length!==ids.length||rows.some(i=>i.cancelled_on||i.source_account_id!==first.source_account_id||i.target_account_id!==first.target_account_id||i.plan_id!==first.plan_id))return json({error:'Instruksi berbeda atau berubah. Muat ulang.'},409);
   if(rows.every(i=>i.transfer_id))return json({ok:true});
   if(rows.some(i=>i.transfer_id||i.period_status==='CLOSED'))return json({error:'Instruksi berubah atau periode terkunci. Muat ulang.'},409);
   const statements=rows.map(i=>db.prepare("INSERT INTO t_distribution_pool_transfer(id,user_id,plan_id,source_account_id,target_account_id,amount,notes) SELECT ?,?,q.plan_id,?,?,?,? FROM (SELECT 1) LEFT JOIN (SELECT p.id AS plan_id FROM t_monthly_plan p JOIN t_distribution_pool_instruction i ON i.plan_id=p.id AND i.user_id=p.user_id WHERE p.id=? AND p.user_id=? AND p.status!='CLOSED' AND i.id=? AND i.cancelled_on IS NULL AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=p.user_id AND a.id=i.target_account_id AND a.active=1) AND EXISTS(SELECT 1 FROM v_distribution_pool_reserved r WHERE r.user_id=p.user_id AND r.plan_id=p.id AND r.id=i.id AND r.amount=i.amount) AND COALESCE((SELECT SUM(delta) FROM v_distribution_pool_delta d WHERE d.user_id=p.user_id AND d.plan_id=p.id AND d.account_id=i.source_account_id),0)>=COALESCE((SELECT SUM(amount) FROM v_distribution_pool_reserved r WHERE r.user_id=p.user_id AND r.plan_id=p.id AND r.account_id=i.source_account_id),0)) q ON 1=1").bind(i.id,uid,i.source_account_id,i.target_account_id,i.amount,i.notes,i.plan_id,uid,i.id));
   try{await db.batch(statements);return json({ok:true});}catch{return json({error:'Dana atau instruksi berubah. Tidak ada transfer grup yang disimpan.'},409);}
 }
 if(['PLAN_POOL_TRANSFER','CONFIRM_POOL_INSTRUCTION','CANCEL_POOL_INSTRUCTION'].includes(b?.operation))return await poolInstruction({db,uid,year,month,b,json});
 if(b?.operation==='TRANSFER_POOL')return await transferPool({db,uid,year,month,b,json});
 if(typeof b?.distribution_id!=='string'||typeof b.source_account_id!=='string'||typeof b.target_account_id!=='string'||!Number.isSafeInteger(b.amount)||b.amount<=0||!Number.isSafeInteger(b.expected_amount)||b.expected_amount<b.amount||b.source_account_id!==b.target_account_id&&b.confirmed_move!==true)return json({error:'Data pemakaian dana tidak valid atau transfer antar rekening belum dikonfirmasi.'},400);
 const {distribution_id:id,source_account_id:source,target_account_id:target,amount,expected_amount:expected}=b;
 const newId=crypto.randomUUID(),eventId=crypto.randomUUID(),kind=source===target?'REUSE':'MOVE',time=new Date().toISOString().replace('T',' ').replace('Z','');
 const guard="f.user_id=? AND f.id=? AND f.account_id=? AND f.amount=? AND f.transferred_on IS NULL AND "+scoped+" AND p.status!='CLOSED' AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=f.user_id AND a.id=f.account_id AND a.active=1) AND COALESCE((SELECT SUM(j.delta) FROM v_distribution_pool_delta j WHERE j.user_id=f.user_id AND j.plan_id=p.id AND j.account_id=?),0)-COALESCE((SELECT SUM(r.amount) FROM v_distribution_pool_reserved r WHERE r.user_id=f.user_id AND r.plan_id=p.id AND r.account_id=?),0)>=? AND NOT EXISTS(SELECT 1 FROM t_fund_transfer_audit a WHERE a.user_id=f.user_id AND a.distribution_id=f.id)";
 const lookup="SELECT f.plan_detail_id,p.id AS plan_id FROM t_fund_distribution f JOIN t_monthly_plan_detail d ON d.id=f.plan_detail_id AND d.user_id=f.user_id JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=f.user_id WHERE "+guard;
 const args=[uid,id,target,expected,uid,year,month,source,source,amount];
 // Scalar subqueries yield NULL on stale data, rolling the entire batch back via NOT NULL.
 const debit=db.prepare("INSERT INTO t_distribution_adjustment(id,user_id,plan_id,plan_detail_id,distribution_id,account_id,target_account_id,amount,kind) SELECT ?,?,q.plan_id,q.plan_detail_id,?,?,?,?,? FROM (SELECT 1) LEFT JOIN ("+lookup+") q ON 1=1").bind(eventId,uid,newId,source,target,amount,kind,...args);
 const insert=db.prepare("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,transferred_on,created_by,changed_by) SELECT ?,user_id,plan_detail_id,?, ?,?,?,? FROM t_fund_distribution WHERE user_id=? AND id=?").bind(newId,target,amount,time,uid,uid,uid,id);
 const reduce=db.prepare("UPDATE t_fund_distribution SET amount=amount-?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND amount>?").bind(amount,uid,uid,id,amount);
 const remove=db.prepare("DELETE FROM t_fund_distribution WHERE user_id=? AND id=? AND amount=? AND transferred_on IS NULL AND ?=?").bind(uid,id,expected,expected,amount);
 try{await db.batch([debit,insert,reduce,remove]);return json({ok:true});}catch{return json({error:'Dana sisa tidak cukup, periode terkunci, atau distribusi berubah. Muat ulang.'},409);}
}

async function transferPool({db,uid,year,month,b,json,instruction=false}){
 const {source_account_id:source,target_account_id:target,amount,expected_source_amount:expected,idempotency_key:id}=b;
 const notes=typeof b.notes==='string'?b.notes.trim():null;
 if(typeof source!=='string'||!source||typeof target!=='string'||!target||source===target||!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(expected)||expected<amount||typeof id!=='string'||!/^[-a-f0-9]{36}$/i.test(id)||b.confirmed_move!==true||b.notes!=null&&typeof b.notes!=='string'||notes?.length>500)return json({error:'Periksa nominal, rekening tujuan, dan konfirmasi transfer.'},400);
 const replay=async()=>{const old=await db.prepare("SELECT j.source_account_id,j.target_account_id,j.amount,j.notes FROM t_distribution_pool_transfer j JOIN t_monthly_plan p ON p.id=j.plan_id AND p.user_id=j.user_id WHERE j.id=? AND j.user_id=? AND p.year=? AND p.month=?").bind(id,uid,year,month).first();return old&&old.source_account_id===source&&old.target_account_id===target&&old.amount===amount&&old.notes===(notes||null);};
 try{
 if(await replay())return json({ok:true,id});
 const result=await db.prepare("INSERT INTO t_distribution_pool_transfer(id,user_id,plan_id,source_account_id,target_account_id,amount,notes) SELECT ?,p.user_id,p.id,?,?,?,? FROM t_monthly_plan p WHERE p.user_id=? AND p.year=? AND p.month=? AND p.status!='CLOSED' AND EXISTS(SELECT 1 FROM m_account a WHERE a.id=? AND a.user_id=p.user_id) AND EXISTS(SELECT 1 FROM m_account a WHERE a.id=? AND a.user_id=p.user_id AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND ?=COALESCE((SELECT SUM(j.delta) FROM v_distribution_pool_delta j WHERE j.user_id=p.user_id AND j.plan_id=p.id AND j.account_id=?),0) AND ?>= ?+COALESCE((SELECT SUM(r.amount) FROM v_distribution_pool_reserved r WHERE r.user_id=p.user_id AND r.plan_id=p.id AND r.account_id=? AND r.id<>?),0) AND (?=0 AND NOT EXISTS(SELECT 1 FROM t_distribution_pool_instruction i WHERE i.user_id=p.user_id AND i.id=?) OR ?=1 AND EXISTS(SELECT 1 FROM v_distribution_pool_reserved i WHERE i.user_id=p.user_id AND i.plan_id=p.id AND i.id=? AND i.account_id=? AND i.amount=?)) ON CONFLICT(id) DO NOTHING").bind(id,source,target,amount,notes||null,uid,year,month,source,target,expected,source,expected,amount,source,id,instruction?1:0,id,instruction?1:0,id,source,amount).run();
 if(result.meta.changes||await replay())return json({ok:true,id});
 return json({error:'Sisa dana berubah, rekening tujuan tidak aktif, atau periode terkunci. Muat ulang.'},409);
 }catch{return json({error:'Pemindahan dana tidak tersimpan.'},409);}
}

async function poolInstruction({db,uid,year,month,b,json}){
 const fail=message=>json({error:message},409),q=(sql,...args)=>db.prepare(sql).bind(...args);
 const id=b.idempotency_key;
 if(typeof id!=='string'||!/^[-a-f0-9]{36}$/i.test(id))return json({error:'Instruksi tidak valid'},400);
 const existing=()=>q("SELECT i.*,p.status AS period_status,t.id AS transfer_id FROM t_distribution_pool_instruction i JOIN t_monthly_plan p ON p.user_id=i.user_id AND p.id=i.plan_id LEFT JOIN t_distribution_pool_transfer t ON t.id=i.id AND t.user_id=i.user_id WHERE i.user_id=? AND i.id=? AND p.year=? AND p.month=?",uid,id,year,month).first();
 if(b.operation==='PLAN_POOL_TRANSFER'){
  const {source_account_id:source,target_account_id:target,amount}=b,notes=typeof b.notes==='string'?b.notes.trim()||null:null;
  if(typeof source!=='string'||typeof target!=='string'||!source||!target||source===target||!Number.isSafeInteger(amount)||amount<=0||b.notes!=null&&typeof b.notes!=='string'||notes?.length>500)return json({error:'Pilih rekening dan nominal yang valid'},400);
  const matches=i=>i&&i.source_account_id===source&&i.target_account_id===target&&i.amount===amount&&i.notes===notes;
  try{
   if(matches(await existing()))return json({ok:true,id});
   const r=await q("INSERT INTO t_distribution_pool_instruction(id,user_id,plan_id,source_account_id,target_account_id,amount,notes) SELECT ?,p.user_id,p.id,?,?,?,? FROM t_monthly_plan p WHERE p.user_id=? AND p.year=? AND p.month=? AND p.status!='CLOSED' AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=p.user_id AND a.id=?) AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=p.user_id AND a.id=? AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND COALESCE((SELECT SUM(delta) FROM v_distribution_pool_delta d WHERE d.user_id=p.user_id AND d.plan_id=p.id AND d.account_id=?),0)-COALESCE((SELECT SUM(amount) FROM v_distribution_pool_reserved r WHERE r.user_id=p.user_id AND r.plan_id=p.id AND r.account_id=?),0)>=? ON CONFLICT(id) DO NOTHING",id,source,target,amount,notes,uid,year,month,source,target,source,source,amount).run();
   return r.meta.changes||matches(await existing())?json({ok:true,id}):fail('Dana bebas tidak cukup atau periode terkunci.');
  }catch{return fail('Instruksi tidak tersimpan.');}
 }
 const i=await existing();if(!i)return fail('Instruksi tidak ditemukan.');
 if(b.operation==='CANCEL_POOL_INSTRUCTION'){
  if(i.cancelled_on&&!i.transfer_id)return json({ok:true,id});
  if(i.period_status==='CLOSED'||i.transfer_id)return fail('Instruksi sudah dikonfirmasi atau periode terkunci.');
  const r=await q("UPDATE t_distribution_pool_instruction SET cancelled_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND cancelled_on IS NULL AND NOT EXISTS(SELECT 1 FROM t_distribution_pool_transfer t WHERE t.user_id=? AND t.id=?) AND EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.id=t_distribution_pool_instruction.plan_id AND p.user_id=t_distribution_pool_instruction.user_id AND p.status!='CLOSED')",uid,id,uid,id).run();
  return r.meta.changes?json({ok:true,id}):fail('Instruksi berubah. Muat ulang.');
 }
 if(i.cancelled_on||b.confirmed_move!==true)return fail('Instruksi dibatalkan atau transfer belum dikonfirmasi.');
 const available=await q("SELECT COALESCE(SUM(delta),0) AS n FROM v_distribution_pool_delta WHERE user_id=? AND plan_id=? AND account_id=?",uid,i.plan_id,i.source_account_id).first();
 return await transferPool({db,uid,year,month,json,instruction:true,b:{idempotency_key:id,source_account_id:i.source_account_id,target_account_id:i.target_account_id,amount:i.amount,expected_source_amount:i.transfer_id?i.amount:available.n,notes:i.notes,confirmed_move:true}});
}


// A single confirmed route may fund multiple components. All rows and source
// availability are checked in the same database transaction before any debit.
async function applyNet({db,uid,year,month,b,json}){
 const {source_account_id:source,target_account_id:target,amount,expected_pending:expected,idempotency_key:id}=b;
 if(typeof source!=='string'||!source||typeof target!=='string'||!target||!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(expected)||expected<amount||typeof id!=='string'||!/^[-a-f0-9]{36}$/i.test(id)||source!==target&&b.confirmed_move!==true)return json({error:'Data penyesuaian tidak valid.'},400);
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const scope="f.user_id=? AND p.year=? AND p.month=? AND p.status!='CLOSED'";
 const joined="t_fund_distribution f JOIN t_monthly_plan_detail d ON d.id=f.plan_detail_id AND d.user_id=f.user_id JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=f.user_id";
 const old=await q("SELECT j.id,j.account_id,j.target_account_id,j.amount FROM t_distribution_adjustment j JOIN t_monthly_plan p ON p.id=j.plan_id AND p.user_id=j.user_id WHERE j.user_id=? AND p.year=? AND p.month=? AND (j.id=? OR substr(j.id,1,37)=?)",uid,year,month,id,id+":").all();
 if(old.results.length)return old.results.every(r=>r.account_id===source&&r.target_account_id===target)&&old.results.reduce((n,r)=>n+r.amount,0)===amount?json({ok:true}):json({error:'Instruksi sudah digunakan.'},409);
 const pending=(await q("SELECT f.id,f.amount,f.plan_detail_id,p.id plan_id FROM "+joined+" WHERE "+scope+" AND f.account_id=? AND f.transferred_on IS NULL ORDER BY f.id",uid,year,month,target).all()).results;
 if(pending.reduce((n,r)=>n+r.amount,0)!==expected||pending.length>100)return json({error:'Kebutuhan rekening berubah. Muat ulang.'},409);
 let left=amount;const items=[];for(const r of pending){if(!left)break;const use=Math.min(left,r.amount);items.push({...r,use,newId:use===r.amount?r.id:crypto.randomUUID()});left-=use;}
 if(left||!items.length)return json({error:'Kebutuhan dana berubah.'},409);
 const plan=items[0].plan_id,time=new Date().toISOString().replace('T',' ').replace('Z',''),kind=source===target?'REUSE':'MOVE';
 const pool="COALESCE((SELECT SUM(delta) FROM v_distribution_pool_delta WHERE user_id=p.user_id AND plan_id=p.id AND account_id=?),0)-COALESCE((SELECT SUM(amount) FROM v_distribution_pool_reserved WHERE user_id=p.user_id AND plan_id=p.id AND account_id=?),0)";
 const sumPending="COALESCE((SELECT SUM(g.amount) FROM t_fund_distribution g JOIN t_monthly_plan_detail gd ON gd.id=g.plan_detail_id AND gd.user_id=g.user_id WHERE g.user_id=p.user_id AND gd.plan_id=p.id AND g.account_id=? AND g.transferred_on IS NULL),0)";
 const incoming="COALESCE((SELECT SUM(i.amount) FROM t_distribution_pool_instruction i JOIN v_distribution_pool_reserved r ON r.id=i.id AND r.user_id=i.user_id WHERE i.user_id=p.user_id AND i.plan_id=p.id AND i.target_account_id=?),0)";
 const snapshot=JSON.stringify(pending.map(({id,amount})=>({id,amount})));
 const guard="p.id=? AND p.user_id=? AND p.year=? AND p.month=? AND p.status!='CLOSED' AND EXISTS(SELECT 1 FROM m_account WHERE user_id=p.user_id AND id=? AND active=1 AND kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND "+sumPending+"=? AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM t_fund_distribution g WHERE g.user_id=p.user_id AND g.id=json_extract(j.value,'$.id') AND g.account_id=? AND g.amount=json_extract(j.value,'$.amount') AND g.transferred_on IS NULL)) AND ("+pool+")>=?"+(source===target?"":"+"+sumPending+" AND "+sumPending+"-MAX(0,"+pool+")-"+incoming+">=?");
 const args=[plan,uid,year,month,target,target,expected,snapshot,target,source,source,amount,...(source===target?[]:[source,target,target,target,target,amount])];
 const stmts=[];
 for(let i=0;i<items.length;i++){
  const r=items[i],event=i===0?id:id+":"+i;
  if(i===0)stmts.push(q("INSERT INTO t_distribution_adjustment(id,user_id,plan_id,plan_detail_id,distribution_id,account_id,target_account_id,amount,kind) VALUES(?,?,(SELECT p.id FROM t_monthly_plan p WHERE "+guard+"),?,?,?,?,?,?)",event,uid,...args,r.plan_detail_id,r.newId,source,target,r.use,kind));
  else stmts.push(q("INSERT INTO t_distribution_adjustment(id,user_id,plan_id,plan_detail_id,distribution_id,account_id,target_account_id,amount,kind) VALUES(?,?,?,?,?,?,?,?,?)",event,uid,plan,r.plan_detail_id,r.newId,source,target,r.use,kind));
  if(r.use===r.amount)stmts.push(q("UPDATE t_fund_distribution SET transferred_on=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=?",time,uid,uid,r.id));
  else{
   stmts.push(q("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,transferred_on,created_by,changed_by) VALUES(?,?,?,?,?,?,?,?)",r.newId,uid,r.plan_detail_id,target,r.use,time,uid,uid));
   stmts.push(q("UPDATE t_fund_distribution SET amount=amount-?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=?",r.use,uid,uid,r.id));
  }
 }
 try{await db.batch(stmts);return json({ok:true});}catch{return json({error:'Dana atau rencana berubah. Muat ulang sebelum mengonfirmasi.'},409);}
}

// Undo a bookkeeping cancellation only after the user confirms the original
// money was never returned. Restore precisely the cancelled nominal, not the
// current increased allocation. The existing audit trigger records the restore.
async function restoreCancelled({db,uid,year,month,b,json}){
 const {distribution_id:id,audit_id:auditId,expected_amount:expected,amount}=b;
 if(typeof id!=='string'||typeof auditId!=='string'||!Number.isSafeInteger(expected)||!Number.isSafeInteger(amount)||amount<=0||amount>expected||b.confirmed_still_held!==true)return json({error:'Konfirmasi dana awal tidak valid.'},400);
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const row=await q("SELECT f.account_id,f.plan_detail_id,a.previous_transferred_on FROM t_fund_distribution f JOIN t_monthly_plan_detail d ON d.user_id=f.user_id AND d.id=f.plan_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id JOIN t_fund_transfer_audit a ON a.user_id=f.user_id AND a.distribution_id=f.id AND a.account_id=f.account_id WHERE f.user_id=? AND f.id=? AND f.amount=? AND f.transferred_on IS NULL AND p.year=? AND p.month=? AND p.status!='CLOSED' AND a.id=? AND a.event='CANCELLED' AND a.amount=? AND a.previous_transferred_on IS NOT NULL AND NOT EXISTS(SELECT 1 FROM t_fund_transfer_audit n WHERE n.user_id=a.user_id AND n.distribution_id=a.distribution_id AND (n.created_on>a.created_on OR (n.created_on=a.created_on AND n.id>a.id)))",uid,id,expected,year,month,auditId,amount).first();
 if(!row)return json({error:'Riwayat berubah atau telah dipulihkan.'},409);
 const check="amount=? AND transferred_on IS NULL AND account_id=? AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.id=t_fund_distribution.plan_detail_id AND d.user_id=t_fund_distribution.user_id AND p.year=? AND p.month=? AND p.status!='CLOSED') AND EXISTS(SELECT 1 FROM t_fund_transfer_audit a WHERE a.user_id=t_fund_distribution.user_id AND a.distribution_id=t_fund_distribution.id AND a.id=? AND a.event='CANCELLED' AND NOT EXISTS(SELECT 1 FROM t_fund_transfer_audit n WHERE n.user_id=a.user_id AND n.distribution_id=a.distribution_id AND (n.created_on>a.created_on OR (n.created_on=a.created_on AND n.id>a.id))))";
 const stmts=[q("UPDATE t_fund_distribution SET amount=CASE WHEN "+check+" THEN ? ELSE NULL END,transferred_on=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=?",expected,row.account_id,year,month,auditId,amount,row.previous_transferred_on,uid,uid,id)];
 if(expected>amount)stmts.push(q("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) SELECT ?,f.user_id,f.plan_detail_id,f.account_id,?,?,? FROM t_fund_distribution f WHERE f.user_id=? AND f.id=? AND f.transferred_on=? AND f.amount=?",crypto.randomUUID(),expected-amount,uid,uid,uid,id,row.previous_transferred_on,amount));
 try{const r=await db.batch(stmts);return r[0].meta.changes===1?json({ok:true}):json({error:'Data berubah.'},409);}catch{return json({error:'Konfirmasi awal tidak dapat dipulihkan. Muat ulang.'},409);}
}
