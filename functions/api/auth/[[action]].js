import {verification} from "../../../server/verification.js";
import {sendAuthMail} from "../../../server/auth-mail.js";
import {readSystem,maintenanceResponse} from '../../../server/settings.js';
import {recover} from '../../../server/recovery.js';
const json=(b,s=200,h={})=>Response.json(b,{status:s,headers:{'Cache-Control':'no-store',...h}});
const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
async function derive(p,s){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes(s),iterations:100000},k,256))}
async function digest(t){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)))}
export async function onRequest({request,env,params,waitUntil}){
 if(!env.DB)return json({error:'Unavailable'},503);
 const actionName=Array.isArray(params.action)?params.action.join('/'):params.action;
 const expectedUser=request.headers.get('X-FinPlan-User');
 if(request.method==='GET'&&actionName==='me'){
 try{const t=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)finplan_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];
 if(!t)return json({error:'Silakan login.'},401);
 const u=await env.DB.prepare("SELECT u.id,u.name,u.email,u.role,u.email_verified_on,s.maintenance_enabled,s.maintenance_message,s.changed_on FROM m_user u JOIN s_auth_token t ON t.user_id=u.id CROSS JOIN s_system_setting s WHERE s.id=1 AND t.token_hash=? AND t.kind='SESSION' AND t.revoked_on IS NULL AND t.expires_on>CURRENT_TIMESTAMP AND u.status='ACTIVE' AND (?=0 OR u.email_verified_on IS NOT NULL)").bind(await digest(t),env.REQUIRE_EMAIL_VERIFICATION==='true'?1:0).first();
 const s=u||await readSystem(env.DB);if(s.maintenance_enabled&&u?.role!=='ADMIN')return maintenanceResponse(json,s);
 if(!u)return json({error:'Silakan login.'},401);if(expectedUser&&expectedUser!==u.id)return json({code:'SESSION_CHANGED',error:'Akun pada browser telah berganti. Silakan masuk kembali.'},409);const {maintenance_enabled,maintenance_message,changed_on,...user}=u;return json({user});}catch{return json({error:'Layanan tidak tersedia.'},503);}
 }
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Invalid origin'},403);
 const action=Array.isArray(params.action)?params.action.join('/'):params.action,db=env.DB;
 try{
 if(action==='logout'){const t=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)finplan_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];if(t&&expectedUser){const owner=await db.prepare("SELECT user_id FROM s_auth_token WHERE token_hash=? AND kind='SESSION'").bind(await digest(t)).first();if(owner&&owner.user_id!==expectedUser)return json({code:'SESSION_CHANGED',error:'Akun pada browser telah berganti. Silakan masuk kembali.'},409);}if(t)await db.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=user_id WHERE token_hash=? AND kind='SESSION'").bind(await digest(t)).run();return json({ok:true},200,{'Set-Cookie':'finplan_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'});}
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 const raw=await request.text();if(raw.length>8000)return json({error:'Too large'},413);
 let b;try{b=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 const system=await readSystem(db);
 if(system.maintenance_enabled&&['register','forgot-password','reset-password','verify-email','resend-verification'].includes(action))return maintenanceResponse(json,system);
 if(['verify-email','resend-verification'].includes(action))return await verification({action,b,env,origin:new URL(request.url).origin,hex,digest,json});
 if(['forgot-password','reset-password'].includes(action))return await recover({action,b,env,origin:new URL(request.url).origin,waitUntil,hex,digest,derive,json});
 if(action==='change-password'){
 const t=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)finplan_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];
 if(!t)return json({error:'Authentication required'},401);
 if(!b||typeof b.current_password!=='string'||b.current_password.length>128||typeof b.password!=='string'||b.password.length < 6||b.password.length>128)return json({error:'Kata sandi baru minimal 6 karakter dan maksimal 128 karakter.'},400);
 const u=await db.prepare("SELECT u.id,u.password_hash,u.role,u.email,u.name FROM m_user u JOIN s_auth_token t ON t.user_id=u.id WHERE t.token_hash=? AND t.kind='SESSION' AND t.revoked_on IS NULL AND t.expires_on>CURRENT_TIMESTAMP AND u.status='ACTIVE' AND (?=0 OR u.email_verified_on IS NOT NULL)").bind(await digest(t),env.REQUIRE_EMAIL_VERIFICATION==='true'?1:0).first();
 if(!u)return json({error:'Authentication required'},401);
 if(expectedUser&&expectedUser!==u.id)return json({code:'SESSION_CHANGED',error:'Akun pada browser telah berganti. Silakan masuk kembali.'},409);
 if(system.maintenance_enabled&&u.role!=='ADMIN')return maintenanceResponse(json,system);
 const [salt,expected]=u.password_hash.split(':');const actual=await derive(b.current_password,salt);let diff=actual.length^expected.length;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^(expected.charCodeAt(i)||0);
 if(diff)return json({error:'Invalid current password'},400);
 const next=hex(crypto.getRandomValues(new Uint8Array(16))),hash=next+':'+await derive(b.password,next);
 const result=await db.batch([db.prepare("UPDATE m_user SET password_hash=?,changed_on=CURRENT_TIMESTAMP,changed_by=id WHERE id=? AND password_hash=? AND status='ACTIVE' AND EXISTS(SELECT 1 FROM s_auth_token t WHERE t.user_id=m_user.id AND t.token_hash=? AND t.kind='SESSION' AND t.revoked_on IS NULL AND t.expires_on>CURRENT_TIMESTAMP) AND (role='ADMIN' OR EXISTS(SELECT 1 FROM s_system_setting WHERE id=1 AND maintenance_enabled=0))").bind(hash,u.id,u.password_hash,await digest(t)),db.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=user_id WHERE user_id=? AND revoked_on IS NULL AND changes()=1").bind(u.id)]);
 if(!result[0].meta.changes)return json({error:'Password changed concurrently'},409);
 try{await sendAuthMail(env,u.email,'changed',u.name);}catch{console.error('FinPlan password update email failed');}
 return json({ok:true},200,{'Set-Cookie':'finplan_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'});
 }
 if(!b||typeof b.email!=='string'||b.email.length>254||!/^\S+@\S+\.\S+$/.test(b.email)||typeof b.password!=='string'||b.password.length < 6||b.password.length>128)return json({error:'Invalid credentials'},400);
 const email=b.email.trim().toLowerCase();
 if(action==='register'){
 if(env.ALLOW_DEV_REGISTRATION!=='true'&&env.ALLOW_REGISTRATION!=='true')return json({error:'Registration unavailable'},403);
 if(typeof b.name!=='string'||!b.name.trim()||b.name.length>120)return json({error:'Invalid name'},400);
 if(b.confirm!==b.password)return json({error:'Konfirmasi password tidak sesuai.'},400);
 const adminRequested=typeof b.owner_token==='string'&&b.owner_token.length>0;
 if(adminRequested){
 if(!env.OWNER_SETUP_TOKEN||b.owner_token.length>128)return json({error:'Token admin tidak valid.'},403);
 const actual=await digest(b.owner_token),expected=await digest(env.OWNER_SETUP_TOKEN);
 let diff=0;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^expected.charCodeAt(i);
 if(diff)return json({error:'Token admin tidak valid.'},403);
 }
 const existing=await db.prepare("SELECT id,email_verified_on FROM m_user WHERE email=?").bind(email).first();if(existing)return existing.email_verified_on||env.REQUIRE_EMAIL_VERIFICATION!=='true'?json({code:'EMAIL_ALREADY_REGISTERED',error:'Email sudah terdaftar. Silakan reset password.'},409):json({code:'EMAIL_NOT_VERIFIED',error:'Akun belum aktif. Silakan kirim ulang email aktivasi.'},409);
 const id=crypto.randomUUID(),salt=hex(crypto.getRandomValues(new Uint8Array(16))),hash=salt+':'+await derive(b.password,salt);
 const [created]=await db.batch([
 db.prepare("INSERT INTO m_user(id,email,password_hash,name,role,created_by,changed_by) SELECT ?,?,?,?,?,?,? WHERE (?=0 OR NOT EXISTS(SELECT 1 FROM m_user WHERE role='ADMIN'))").bind(id,email,hash,b.name.trim(),adminRequested?'ADMIN':'USER',id,id,adminRequested?1:0),
 db.prepare("INSERT INTO m_user_setting(user_id,created_by,changed_by) SELECT id,id,id FROM m_user WHERE id=?").bind(id)]);
 if(!created.meta.changes)return json({error:'Setup admin sudah pernah digunakan.'},409);
 if(env.REQUIRE_EMAIL_VERIFICATION==='true'){const v=await verification({action:'resend-verification',b:{email},env,origin:new URL(request.url).origin,hex,digest,json});return json({ok:true,verification_required:true,email_sent:v.ok},201);}
 return json({ok:true,verification_required:false},201);
 }
 if(action!=='login')return json({error:'Not found'},404);
 const u=await db.prepare("SELECT id,password_hash,name,role,failed_attempts,locked_until,email_verified_on FROM m_user WHERE email=? AND status='ACTIVE'").bind(email).first();
 const now=Math.floor(Date.now()/1000);
 if(u&&u.locked_until>now)return json({error:'Akun terkunci sementara. Coba lagi dalam 15 menit.'},429);
 const [salt,expected]=(u?.password_hash||'00000000000000000000000000000000:').split(':');const actual=await derive(b.password,salt);let diff=actual.length^expected.length;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^(expected.charCodeAt(i)||0);
 if(!u||diff){
 if(u)await db.prepare("UPDATE m_user SET failed_attempts=CASE WHEN locked_until>0 AND locked_until<=? THEN 1 ELSE failed_attempts+1 END,locked_until=CASE WHEN locked_until>0 AND locked_until<=? THEN 0 WHEN failed_attempts+1>=5 THEN ? ELSE locked_until END WHERE id=? AND locked_until<=?").bind(now,now,now+900,u.id,now).run();
 return json({error:'Email atau password salah.'},401);
 }
 if(env.REQUIRE_EMAIL_VERIFICATION==='true'&&!u.email_verified_on)return json({code:'EMAIL_NOT_VERIFIED',error:'Akun belum aktif. Silakan kirim ulang email aktivasi.'},403);
 if(system.maintenance_enabled&&u.role!=='ADMIN')return maintenanceResponse(json,system);
 await db.prepare("UPDATE m_user SET failed_attempts=0,locked_until=0 WHERE id=? AND locked_until<=?").bind(u.id,now).run();
 const fresh=await db.prepare("SELECT locked_until,password_hash FROM m_user WHERE id=? AND status='ACTIVE'").bind(u.id).first();
 if(!fresh||fresh.password_hash!==u.password_hash||fresh.locked_until>now)return json({error:'Silakan coba login kembali.'},429);
 const token=hex(crypto.getRandomValues(new Uint8Array(32)));
 const inserted=await db.prepare("INSERT INTO s_auth_token(id,user_id,token_hash,kind,expires_on,created_by,changed_by) SELECT ?,id,?,'SESSION',datetime('now','+1 day'),id,id FROM m_user WHERE id=? AND status='ACTIVE' AND password_hash=? AND locked_until<=? AND (?=0 OR email_verified_on IS NOT NULL) AND (role='ADMIN' OR EXISTS(SELECT 1 FROM s_system_setting WHERE id=1 AND maintenance_enabled=0))").bind(crypto.randomUUID(),await digest(token),u.id,u.password_hash,now,env.REQUIRE_EMAIL_VERIFICATION==='true'?1:0).run();
 if(!inserted.meta.changes){const live=await readSystem(db);if(live.maintenance_enabled&&u.role!=='ADMIN')return maintenanceResponse(json,live);return json({error:'Silakan coba login kembali.'},409);}
 try{await db.prepare("DELETE FROM s_auth_token WHERE user_id=? AND id IN (SELECT id FROM s_auth_token WHERE user_id=? AND expires_on<datetime('now','-7 days') ORDER BY expires_on LIMIT 50)").bind(u.id,u.id).run()}catch{/* Cleanup never blocks successful login. */}
 return json({ok:true,name:u.name},200,{'Set-Cookie':'finplan_session='+token+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400'});
 }catch{return json({error:'Request failed'},500)}
}