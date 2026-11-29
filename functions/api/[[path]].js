const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function onRequest({request,env,params}){
 if(!env.DB)return json({error:'Unavailable'},503);
 const cookie=request.headers.get('Cookie')||'',token=cookie.match(/(?:^|;\s*)finplan_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];
 if(!token)return json({error:'Authentication required'},401);
 try{
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 const session=await env.DB.prepare("SELECT t.user_id FROM s_auth_token t JOIN m_user u ON u.id=t.user_id WHERE t.token_hash=? AND t.kind='SESSION' AND t.revoked_on IS NULL AND datetime(t.expires_on)>CURRENT_TIMESTAMP AND u.status='ACTIVE'").bind(hash).first();
 if(!session)return json({error:'Authentication required'},401);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const uid=session.user_id,route=(params.path||[]).join('/'),url=new URL(request.url);
 const period=url.searchParams.get('period')||new Date().toISOString().slice(0,7);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return json({error:'Invalid period'},400);
 const [year,month]=period.split('-').map(Number);
 const end=year+'-'+String(month).padStart(2,'0')+'-31';
 const queries={plans:["SELECT id,year,month,status,carry_amount,notes FROM t_monthly_plan WHERE user_id=? AND year=? AND month=?",[uid,year,month]],categories:["SELECT id,parent_id,name,kind,active FROM m_category WHERE user_id=? ORDER BY name LIMIT 500",[uid]],accounts:["SELECT id,name,kind,opening_balance,target_amount,active FROM m_account WHERE user_id=? ORDER BY name LIMIT 500",[uid]],transactions:["SELECT id,transaction_date,kind,amount,category_id,plan_detail_id,obligation_id,from_account_id,to_account_id,notes FROM t_transaction WHERE user_id=? AND transaction_date BETWEEN ? AND ? ORDER BY transaction_date DESC,id LIMIT 500",[uid,period+'-01',end]],obligations:["SELECT id,kind,name,principal,due_date,status FROM t_obligation WHERE user_id=? ORDER BY due_date LIMIT 500",[uid]]};
 const q=queries[route];if(!q)return json({error:'Not found'},404);
 const result=await env.DB.prepare(q[0]).bind(...q[1]).all();return json({data:result.results});
 }catch{return json({error:'Request failed'},500)}
}
