export function calculateAllocation(total,rows){
 if(!Number.isSafeInteger(total)||total<=0||!Array.isArray(rows)||!rows.length||rows.length>60||new Set(rows.map(x=>x?.category_id)).size!==rows.length||rows.some(x=>!x||typeof x.category_id!=='string'||!['MANUAL','PERCENT'].includes(x.mode)||!Number.isSafeInteger(x.value)||x.value<0||x.mode==='PERCENT'&&x.value>10000))throw Error('Alokasi tidak valid.');
 const fixed=rows.filter(x=>x.mode==='MANUAL').reduce((n,x)=>n+BigInt(x.value),0n),rest=BigInt(total)-fixed;
 const weight=rows.filter(x=>x.mode==='PERCENT').reduce((n,x)=>n+x.value,0);
 if(rest<0n||weight>10000||rest>0n&&weight!==10000)throw Error('Nominal manual melebihi dana atau total persentase bukan 100%.');
 let cum=0n,prev=0n;
 return rows.map(x=>{if(x.mode==='MANUAL')return {...x,amount:x.value};cum+=BigInt(x.value);const next=rest*cum/10000n,amount=Number(next-prev);prev=next;return {...x,amount};});
}
export async function assetAllocation({request,env,uid,json}){
 const db=env.DB;
 if(request.method==='GET'){
 const row=await db.prepare('SELECT asset_allocation_json FROM m_user_setting WHERE user_id=?').bind(uid).first();
 let data=[];try{data=JSON.parse(row?.asset_allocation_json||'[]')}catch{}
 return json({data});
 }
 if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
 const b=await request.json().catch(()=>null);
 if(!b||!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.period||'')||Number(b.period.slice(0,4))<1900)return json({error:'Periode tidak valid'},400);
 let rows,parts;
 try{parts=calculateAllocation(b.total,b.rows.map(x=>({...x,category_id:x.portfolio_id})));}catch(e){return json({error:e.message},400)}
 const master=(await db.prepare("SELECT a.id,a.name,a.portfolio_type,a.portfolio_category_id FROM m_account a JOIN m_category c ON c.user_id=a.user_id AND c.id=a.portfolio_category_id AND c.kind IN ('SAVING','INVESTMENT') WHERE a.user_id=? AND a.active=1 AND a.kind IN ('SAVING','INVESTMENT') AND a.portfolio_type IS NOT NULL AND c.active=1").bind(uid).all()).results;
 const groups=new Map();
 for(const part of parts){const a=master.find(a=>a.id===part.category_id);if(!a)return json({error:'Portofolio tidak aktif atau belum dipetakan'},409);const r=groups.get(a.portfolio_category_id)||{category_id:a.portfolio_category_id,amount:0,parts:[]};r.amount+=part.amount;r.parts.push({portfolio_id:a.id,name:a.name,portfolio_type:a.portfolio_type,amount:part.amount,mode:part.mode,value:part.value});groups.set(r.category_id,r);}
 rows=[...groups.values()];
 const [year,month]=b.period.split('-').map(Number);
 const snapshot=b.expected;
 if(!Array.isArray(snapshot)||snapshot.length!==rows.length||new Set(snapshot.map(x=>x?.category_id)).size!==rows.length||rows.some(x=>!snapshot.some(y=>y?.category_id===x.category_id&&(y.amount===null||Number.isSafeInteger(y.amount)&&y.amount>=0))))return json({error:'Muat ulang rencana terlebih dahulu.'},400);
 // A NOT NULL constraint aborts the entire D1 batch if any guard fails.
 const guard="CASE WHEN EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND year=? AND month=? AND status='CLOSED') THEN NULL ELSE ? END";
 const statements=[db.prepare("INSERT INTO t_monthly_plan(id,user_id,year,month,created_by,changed_by) VALUES("+guard+",?,?,?,?,?) ON CONFLICT(user_id,year,month) DO NOTHING").bind(uid,year,month,crypto.randomUUID(),uid,year,month,uid,uid)];
 for(const row of rows){
 const expected=snapshot.find(x=>x.category_id===row.category_id).amount;
 const detailJSON=JSON.stringify(row.parts);
 // Never shrink a portfolio allocation below its already-recorded realization.
 const realized=(await db.prepare("SELECT t.to_account_id AS portfolio_id,SUM(t.amount) AS amount FROM t_transaction t JOIN t_monthly_plan_detail d ON d.user_id=t.user_id AND d.id=t.plan_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND p.year=? AND p.month=? AND d.category_id=? AND d.obligation_id IS NULL AND t.to_account_id IS NOT NULL GROUP BY t.to_account_id").bind(uid,year,month,row.category_id).all()).results;
 if(realized.some(x=>x.amount>(row.parts.find(p=>p.portfolio_id===x.portfolio_id)?.amount??0)))return json({error:"Alokasi portofolio tidak boleh di bawah realisasi yang sudah tercatat"},409);

 for(const p of row.parts)statements.push(db.prepare("UPDATE t_monthly_plan SET changed_by=CASE WHEN EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=? AND a.active=1 AND a.portfolio_category_id=? AND a.portfolio_type=?) THEN changed_by ELSE NULL END WHERE user_id=? AND year=? AND month=?").bind(uid,p.portfolio_id,row.category_id,p.portfolio_type,uid,year,month));
 // The sentinel guard is evaluated before the upsert, including no-op retries.
 const check="EXISTS(SELECT 1 FROM m_category c WHERE c.user_id=? AND c.id=? AND c.active=1 AND c.kind IN ('SAVING','INVESTMENT') AND NOT EXISTS(SELECT 1 FROM m_category child WHERE child.user_id=c.user_id AND child.parent_id=c.id AND child.active=1)) AND EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=? AND p.year=? AND p.month=? AND p.status!='CLOSED') AND (SELECT d.planned_amount FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND p.year=? AND p.month=? AND d.category_id=? AND d.obligation_id IS NULL) IS ? AND ? >= COALESCE((SELECT SUM(t.amount) FROM t_transaction t JOIN t_monthly_plan_detail d ON d.user_id=t.user_id AND d.id=t.plan_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND p.year=? AND p.month=? AND d.category_id=? AND d.obligation_id IS NULL),0) AND ? >= COALESCE((SELECT SUM(t.amount) FROM t_fund_distribution t JOIN t_monthly_plan_detail d ON d.user_id=t.user_id AND d.id=t.plan_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND p.year=? AND p.month=? AND d.category_id=? AND d.obligation_id IS NULL),0)";
 const args=[uid,row.category_id,uid,year,month,uid,year,month,row.category_id,expected,row.amount,uid,year,month,row.category_id,row.amount,uid,year,month,row.category_id];
 // Guard via UPDATE of non-null audit field; batch rollback on stale amount/invalid category.
 statements.push(db.prepare("UPDATE t_monthly_plan SET changed_by=CASE WHEN "+check+" THEN changed_by ELSE NULL END WHERE user_id=? AND year=? AND month=?").bind(...args,uid,year,month));
 statements.push(db.prepare("UPDATE t_monthly_plan_detail SET planned_amount=?,portfolio_allocation_json=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND category_id=? AND obligation_id IS NULL AND plan_id=(SELECT id FROM t_monthly_plan WHERE user_id=? AND year=? AND month=?)").bind(row.amount,detailJSON,uid,uid,row.category_id,uid,year,month));
 statements.push(db.prepare("INSERT INTO t_monthly_plan_detail(id,user_id,plan_id,category_id,original_amount,planned_amount,portfolio_allocation_json,created_by,changed_by) SELECT ?,?,p.id,?,?,?,?,?,? FROM t_monthly_plan p WHERE p.user_id=? AND p.year=? AND p.month=? AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE d.user_id=p.user_id AND d.plan_id=p.id AND d.category_id=? AND d.obligation_id IS NULL)").bind(crypto.randomUUID(),uid,row.category_id,row.amount,row.amount,detailJSON,uid,uid,uid,year,month,row.category_id));
 }
 if(b.remember===true)statements.push(db.prepare("UPDATE m_user_setting SET asset_allocation_json=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=?").bind(JSON.stringify(parts.map(({category_id,mode,value})=>({portfolio_id:category_id,mode,value}))),uid,uid));
 try{await db.batch(statements)}catch(e){return json({error:'Rencana terkunci, kategori berubah, anggaran telah berubah, atau nominal di bawah realisasi/distribusi. Muat ulang data.'},409)}
 return json({ok:true,period:b.period,rows});
}
