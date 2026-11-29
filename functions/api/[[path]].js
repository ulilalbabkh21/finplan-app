const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function onRequest({request,env,params}){
 if(!env.DB)return json({error:'Unavailable'},503);
 const cookie=request.headers.get('Cookie')||'',token=cookie.match(/(?:^|;\s*)finplan_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];
 if(!token)return json({error:'Authentication required'},401);
 try{
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 const session=await env.DB.prepare("SELECT t.user_id FROM s_auth_token t JOIN m_user u ON u.id=t.user_id WHERE t.token_hash=? AND t.kind='SESSION' AND t.revoked_on IS NULL AND datetime(t.expires_on)>CURRENT_TIMESTAMP AND u.status='ACTIVE'").bind(hash).first();
 if(!session)return json({error:'Authentication required'},401);

 const uid=session.user_id,route=(params.path||[]).join('/'),url=new URL(request.url);
 if(request.method!=='GET'){
 if(request.headers.get('Origin')!==url.origin)return json({error:'Invalid origin'},403);
 if(!['POST','PATCH','DELETE'].includes(request.method))return json({error:'Method not allowed'},405);
 const [resource,id,...rest]=route.split('/');
 if(rest.length||!['categories','accounts'].includes(resource))return json({error:'Not found'},404);
 const table=resource==='categories'?'m_category':'m_account';
 if(request.method==='DELETE'){
 if(!id)return json({error:'ID required'},400);
 const r=await env.DB.prepare('UPDATE '+table+' SET active=0,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=?').bind(uid,uid,id).run();
 return r.meta.changes?json({ok:true}):json({error:'Not found'},404);
 }
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{const raw=await request.text();if(raw.length>16000)return json({error:'Too large'},413);b=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.length>120)return json({error:'Invalid name'},400);
 const kinds=resource==='categories'?['INCOME','EXPENSE','SAVING','INVESTMENT','OBLIGATION']:['CASH','BANK','SAVING','INVESTMENT','CREDIT_CARD'];
 if(!kinds.includes(b.kind))return json({error:'Invalid kind'},400);
 if(request.method==='POST'&&id||request.method==='PATCH'&&!id)return json({error:'Invalid route'},400);
 const key=id||crypto.randomUUID();
 if(resource==='categories'){
 const parent=b.parent_id||null;
 if(parent){const p=await env.DB.prepare('SELECT id,parent_id,kind FROM m_category WHERE user_id=? AND id=? AND active=1').bind(uid,parent).first();if(!p||p.parent_id||p.kind!==b.kind||parent===key)return json({error:'Invalid parent'},400);}
 if(request.method==='POST')await env.DB.prepare('INSERT INTO m_category(id,user_id,name,kind,parent_id,created_by,changed_by) VALUES(?,?,?,?,?,?,?)').bind(key,uid,b.name.trim(),b.kind,parent,uid,uid).run();
 else {const r=await env.DB.prepare('UPDATE m_category SET name=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND kind=? AND parent_id IS ?').bind(b.name.trim(),uid,uid,key,b.kind,parent).run();if(!r.meta.changes)return json({error:'Not found or structural change prohibited'},409);}
 }else{
 const opening=b.opening_balance??0,target=b.target_amount??null;
 if(!Number.isSafeInteger(opening)||target!==null&&(!Number.isSafeInteger(target)||target<0))return json({error:'Invalid amount'},400);
 if(request.method==='POST')await env.DB.prepare('INSERT INTO m_account(id,user_id,name,kind,opening_balance,target_amount,created_by,changed_by) VALUES(?,?,?,?,?,?,?,?)').bind(key,uid,b.name.trim(),b.kind,opening,target,uid,uid).run();
 else {const r=await env.DB.prepare('UPDATE m_account SET name=?,target_amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND kind=? AND opening_balance=?').bind(b.name.trim(),target,uid,uid,key,b.kind,opening).run();if(!r.meta.changes)return json({error:'Not found or structural change prohibited'},409);}
 }
 return json({id:key},request.method==='POST'?201:200);
 }
 const period=url.searchParams.get('period')||new Date().toISOString().slice(0,7);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return json({error:'Invalid period'},400);
 const [year,month]=period.split('-').map(Number);
 const end=year+'-'+String(month).padStart(2,'0')+'-31';
 const queries={plans:["SELECT id,year,month,status,carry_amount,notes FROM t_monthly_plan WHERE user_id=? AND year=? AND month=?",[uid,year,month]],categories:["SELECT id,parent_id,name,kind,active FROM m_category WHERE user_id=? ORDER BY name LIMIT 500",[uid]],accounts:["SELECT id,name,kind,opening_balance,target_amount,active FROM m_account WHERE user_id=? ORDER BY name LIMIT 500",[uid]],transactions:["SELECT id,transaction_date,kind,amount,category_id,plan_detail_id,obligation_id,from_account_id,to_account_id,notes FROM t_transaction WHERE user_id=? AND transaction_date BETWEEN ? AND ? ORDER BY transaction_date DESC,id LIMIT 500",[uid,period+'-01',end]],obligations:["SELECT id,kind,name,principal,due_date,status FROM t_obligation WHERE user_id=? ORDER BY due_date LIMIT 500",[uid]]};
 const q=Object.hasOwn(queries,route)?queries[route]:null;if(!q)return json({error:'Not found'},404);
 const result=await env.DB.prepare(q[0]).bind(...q[1]).all();return json({data:result.results});
 }catch{return json({error:'Request failed'},500)}
}
