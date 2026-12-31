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
