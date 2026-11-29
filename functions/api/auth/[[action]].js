const json=(b,s=200,h={})=>Response.json(b,{status:s,headers:{'Cache-Control':'no-store',...h}});
const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
async function derive(p,s){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(s),iterations:100000},k,256))}
async function digest(t){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)))}
export async function onRequest({request,env,params}){
 if(!env.DB)return json({error:'Unavailable'},503);
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Invalid origin'},403);
 const action=Array.isArray(params.action)?params.action.join('/'):params.action,db=env.DB;
 try{
 if(action==='logout'){const t=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)finplan_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];if(t)await db.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=user_id WHERE token_hash=? AND kind='SESSION'").bind(await digest(t)).run();return json({ok:true},200,{'Set-Cookie':'finplan_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'});}
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 const raw=await request.text();if(raw.length>8000)return json({error:'Too large'},413);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b.email!=='string'||b.email.length>254||!/^\S+@\S+\.\S+$/.test(b.email)||typeof b.password!=='string'||b.password.length<12||b.password.length>128)return json({error:'Invalid credentials'},400);
 const email=b.email.trim().toLowerCase();
 if(action==='register'){
 if(env.ALLOW_DEV_REGISTRATION!=='true')return json({error:'Registration unavailable'},403);
 if(typeof b.name!=='string'||!b.name.trim()||b.name.length>120)return json({error:'Invalid name'},400);
 const id=crypto.randomUUID(),salt=hex(crypto.getRandomValues(new Uint8Array(16))),hash=salt+':'+await derive(b.password,salt);
 await db.batch([db.prepare("INSERT INTO m_user(id,email,password_hash,name,created_by,changed_by) VALUES(?,?,?,?,?,?)").bind(id,email,hash,b.name.trim(),id,id),db.prepare("INSERT INTO m_user_setting(user_id,created_by,changed_by) VALUES(?,?,?)").bind(id,id,id)]);
 return json({ok:true},201);
 }
 if(action!=='login')return json({error:'Not found'},404);
 const u=await db.prepare("SELECT id,password_hash,name FROM m_user WHERE email=? AND status='ACTIVE'").bind(email).first();
 const [salt,expected]=(u?.password_hash||'00000000000000000000000000000000:').split(':');const actual=await derive(b.password,salt);let diff=actual.length^expected.length;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^(expected.charCodeAt(i)||0);
 if(!u||diff)return json({error:'Invalid credentials'},401);
 const token=hex(crypto.getRandomValues(new Uint8Array(32)));
 await db.prepare("INSERT INTO s_auth_token(id,user_id,token_hash,kind,expires_on,created_by,changed_by) VALUES(?,?,?,'SESSION',datetime('now','+1 day'),?,?)").bind(crypto.randomUUID(),u.id,await digest(token),u.id,u.id).run();
 return json({ok:true,name:u.name},200,{'Set-Cookie':'finplan_session='+token+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400'});
 }catch{return json({error:'Request failed'},500)}
}