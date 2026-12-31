import {defaultMasterRoute} from './default-master.js';
const defaults={theme:'LIGHT',start_day:1,previous_amount:true,carry_suggestion:false,remind_planning:true,remind_mortgage:true,remind_debt:true,remind_card:true,avatar:''};
const themeValues=['LIGHT','DARK','SYSTEM'];
const boolKeys=['previous_amount','carry_suggestion','remind_planning','remind_mortgage','remind_debt','remind_card'];
const validAvatar=v=>typeof v==='string'&&(v===''||(v.length<=80000&&/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(v)));
export function normalizePreferences(raw){
 let v={};try{v=typeof raw==='string'?JSON.parse(raw):raw||{}}catch{}
 const p={...defaults};
 if(themeValues.includes(v?.theme))p.theme=v.theme;
 if(Number.isInteger(v?.start_day)&&v.start_day>=1&&v.start_day<=31)p.start_day=v.start_day;
 for(const key of boolKeys)if(typeof v?.[key]==='boolean')p[key]=v[key];
 if(validAvatar(v?.avatar))p.avatar=v.avatar;
 return p;
}
export async function readSystem(db){
 const s=await db.prepare('SELECT maintenance_enabled,maintenance_message,changed_on FROM s_system_setting WHERE id=1').bind().first();
 if(!s)throw Error('System setting missing');return s;
}
export const maintenanceResponse=(json,s)=>json({code:'MAINTENANCE',error:s.maintenance_message||'FinPlan sedang berbenah.'},503);
const exportTables=['m_master_reference','m_category','m_account','m_allocation_rule','m_distribution_default','t_monthly_plan','t_monthly_plan_detail','t_plan_allocation','t_obligation','t_obligation_split','t_mortgage_rate','t_transaction','t_budget_reallocation','t_fund_distribution','t_fund_transfer_audit'];
const blockSQL="(t.kind NOT IN ('INCOME','EXPENSE') OR t.plan_detail_id IS NOT NULL OR t.obligation_id IS NOT NULL OR t.split_id IS NOT NULL OR t.from_account_id IS NOT NULL OR t.to_account_id IS NOT NULL OR t.related_transaction_id IS NOT NULL OR EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t.user_id AND p.year=CAST(substr(t.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(t.transaction_date,6,2) AS INTEGER) AND p.status='CLOSED'))";
const snapshotSQL="SELECT COALESCE(json_group_array(json(row_value)),'[]') AS snapshot FROM (SELECT json_array(id,transaction_date,kind,amount,category_id,plan_detail_id,obligation_id,split_id,from_account_id,to_account_id,related_transaction_id,installment_no,cost_basis,idempotency_key,notes,payment_method_id,payment_method_name,created_on,created_by,changed_on,changed_by,request_fingerprint) AS row_value FROM t_transaction WHERE user_id=? ORDER BY id)";
async function resetSnapshot(db,uid){const r=await db.prepare(snapshotSQL).bind(uid).first();const raw=r.snapshot;if(new TextEncoder().encode(raw).length>80000)return null;return {raw,hash:hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw)))};}
async function resetPreview(db,uid){
 const row=await db.prepare("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN "+blockSQL+" THEN 1 ELSE 0 END),0) AS linked,(SELECT COUNT(*) FROM t_monthly_plan WHERE user_id=? AND carry_amount>0) AS carry FROM t_transaction t WHERE t.user_id=?").bind(uid,uid).first();
 const eligible=row.total>0&&row.total<=1000&&row.linked===0&&row.carry===0,snapshot=eligible?await resetSnapshot(db,uid):null;
 return {...row,allowed:!!snapshot,snapshot:snapshot?.hash??null};
}
const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
async function matchesPassword(password,stored){
 if(typeof password!=='string'||password.length>128||typeof stored!=='string')return false;
 const [salt,expected]=stored.split(':');
 if(!/^[a-f0-9]{32}$/i.test(salt||'')||! /^[a-f0-9]{64}$/i.test(expected||''))return false;
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const actual=hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:Uint8Array.from(salt.match(/../g),x=>parseInt(x,16)),iterations:100000},key,256));
 let diff=0;for(let i=0;i<actual.length;i++)diff|=actual.charCodeAt(i)^expected.charCodeAt(i);
 return diff===0;
}
const audit=(db,uid,event,target,detail)=>db.prepare("INSERT INTO s_settings_audit(id,actor_id,event,target_id,detail,created_by,changed_by) SELECT ?,?,?,?,?,?,? WHERE changes()>0").bind(crypto.randomUUID(),uid,event,target,detail,uid,uid);
async function readBody(request){
 const raw=await request.text();if(raw.length>100000)return null;
 try{const b=JSON.parse(raw);return b&&typeof b==='object'&&!Array.isArray(b)?b:null}catch{return null}
}
export async function settingsRoute({request,db,uid,role,hash,route,json,system}){
 const method=request.method,url=new URL(request.url),admin=role==='ADMIN';
 if(route.startsWith('settings/admin/')&&!admin)return json({error:'Akses khusus admin.'},403);
 if(/^settings\/(?:admin\/default-master|master-reference)(?:\/[^/]+)?$/.test(route))return defaultMasterRoute({request,db,uid,role,route,json});
 if(route==='settings'){
  if(method!=='GET')return json({error:'Metode tidak tersedia'},405);
  const row=await db.prepare("SELECT u.id,u.name,u.email,u.role,u.status,s.timezone,s.currency,s.preferences_json FROM m_user u JOIN m_user_setting s ON s.user_id=u.id WHERE u.id=?").bind(uid).first();
  if(!row)return json({error:'Profil tidak tersedia'},404);
  const {preferences_json,...profile}=row;
  return json({data:{profile,preferences:normalizePreferences(preferences_json),...(admin?{system}:{})}});
 }
 if(route==='settings/preferences'&&method==='PATCH'){
  const b=await readBody(request);if(!b)return json({error:'Pengaturan tidak valid'},400);
  const keys=Object.keys(b);
  if(!keys.length||keys.some(k=>!Object.hasOwn(defaults,k)))return json({error:'Pengaturan tidak dikenal'},400);
  if(('theme' in b&&!themeValues.includes(b.theme))||('start_day'in b&&(!Number.isInteger(b.start_day)||b.start_day<1||b.start_day>31))||boolKeys.some(k=>k in b&&typeof b[k]!=='boolean')||('avatar'in b&&!validAvatar(b.avatar)))return json({error:'Nilai pengaturan tidak valid'},400);
  await db.prepare("UPDATE m_user_setting SET preferences_json=json_patch(CASE WHEN json_valid(preferences_json) THEN preferences_json ELSE '{}' END,?),changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE user_id=?").bind(JSON.stringify(b),uid,uid).run();
  return json({ok:true});
 }
 if(route==='settings/sessions'&&method==='GET'){
  const rows=await db.prepare("SELECT id,created_on,expires_on,CASE WHEN token_hash=? THEN 1 ELSE 0 END AS current FROM s_auth_token WHERE user_id=? AND kind='SESSION' AND revoked_on IS NULL AND expires_on>CURRENT_TIMESTAMP ORDER BY created_on DESC LIMIT 100").bind(hash,uid).all();
  return json({data:rows.results});
 }
 if(route==='settings/logout-all'&&method==='POST'){
  await db.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE user_id=? AND kind='SESSION' AND revoked_on IS NULL").bind(uid,uid).run();
  return new Response(JSON.stringify({ok:true}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store','Set-Cookie':'finplan_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'}});
 }
 if(route==='settings/export-page'&&method==='GET'){
  const table=url.searchParams.get('table'),cursor=Number(url.searchParams.get('cursor')||0);
  if(!exportTables.includes(table)||!Number.isSafeInteger(cursor)||cursor<0)return json({error:'Halaman backup tidak valid'},400);
  const rows=(await db.prepare('SELECT rowid AS _cursor,* FROM '+table+' WHERE user_id=? AND rowid>? ORDER BY rowid LIMIT 251').bind(uid,cursor).all()).results;
  const page=rows.slice(0,250),next=rows.length>250?page.at(-1)._cursor:null;
  return json({data:{table,rows:page.map(({_cursor,...r})=>r),next}});
 }
 if(route==='settings/export'&&method==='GET'){
  const profile=await db.prepare("SELECT u.name,u.email,u.created_on,s.currency,s.timezone,s.preferences_json,s.asset_allocation_json FROM m_user u JOIN m_user_setting s ON s.user_id=u.id WHERE u.id=?").bind(uid).first();
  if(url.searchParams.get('manifest')==='1')return json({data:{format:'finplan-backup-v1',exported_on:new Date().toISOString(),profile,tables:exportTables}});
  const result=await db.batch(exportTables.map(t=>db.prepare('SELECT * FROM '+t+' WHERE user_id=? LIMIT 1001').bind(uid)));
  if(result.some(r=>r.results.length>1000)||result.reduce((n,r)=>n+r.results.length,0)>4000)return json({error:'Data besar. Gunakan backup bertahap.'},413);
  return json({data:{format:'finplan-backup-v1',exported_on:new Date().toISOString(),profile,tables:Object.fromEntries(exportTables.map((t,i)=>[t,result[i].results]))}});
 }
 if(route==='settings/reset-preview'&&method==='GET')return json({data:await resetPreview(db,uid)});
 if(route==='settings/reset-transactions'&&method==='POST'){
  const b=await readBody(request);
  if(!b||b.confirmation!=='RESET TRANSAKSI'||b.backup!==true||!Number.isSafeInteger(b.expected_count)||b.expected_count<1)return json({error:'Konfirmasi reset tidak lengkap'},400);
  const u=await db.prepare('SELECT password_hash FROM m_user WHERE id=?').bind(uid).first();
  if(!await matchesPassword(b.password,u?.password_hash))return json({error:'Password tidak sesuai'},403);
  const preview=await resetPreview(db,uid),snapshot=preview.allowed?await resetSnapshot(db,uid):null;
  if(!preview.allowed||preview.total!==b.expected_count||typeof b.expected_snapshot!=='string'||b.expected_snapshot!==preview.snapshot||snapshot?.hash!==b.expected_snapshot)return json({error:'Reset dibatalkan: data berubah atau memiliki relasi. Tidak ada data yang dihapus.'},409);
  const deletion="WITH targets AS MATERIALIZED (SELECT t.id FROM t_transaction t WHERE t.user_id=? AND (SELECT COUNT(*) FROM t_transaction WHERE user_id=?)=? AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=? AND "+blockSQL+") AND NOT EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND carry_amount>0) AND EXISTS(SELECT 1 FROM m_user WHERE id=? AND password_hash=?) AND ("+snapshotSQL+")=?) DELETE FROM t_transaction WHERE user_id=? AND id IN (SELECT id FROM targets)";
  const [removed]=await db.batch([db.prepare(deletion).bind(uid,uid,b.expected_count,uid,uid,uid,u.password_hash,uid,snapshot.raw,uid),audit(db,uid,'RESET_TRANSACTIONS',uid,'Reset '+b.expected_count+' transaksi mandiri')]);
  return Number(removed.meta.changes)===b.expected_count?json({ok:true,deleted:b.expected_count}):json({error:'Reset dibatalkan karena data berubah.'},409);
 }
 if(route==='settings/admin/maintenance'&&method==='PATCH'){
  const b=await readBody(request);
  if(!b||typeof b.enabled!=='boolean'||typeof b.expected!=='boolean'||b.enabled===b.expected||typeof b.message!=='string'||!b.message.trim()||b.message.trim().length>500)return json({error:'Konfigurasi maintenance tidak valid'},400);
  const [updated]=await db.batch([db.prepare("UPDATE s_system_setting SET maintenance_enabled=?,maintenance_message=?,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE id=1 AND maintenance_enabled=? AND EXISTS(SELECT 1 FROM m_user WHERE id=? AND role='ADMIN' AND status='ACTIVE')").bind(Number(b.enabled),b.message.trim(),uid,Number(b.expected),uid),audit(db,uid,b.enabled?'MAINTENANCE_ON':'MAINTENANCE_OFF',null,b.message.trim())]);
  return updated.meta.changes?json({ok:true}):json({error:'Status berubah. Muat ulang pengaturan.'},409);
 }
 if(route==='settings/admin/users'&&method==='GET'){
  const offset=Number(url.searchParams.get('offset')||0);
  if(!Number.isSafeInteger(offset)||offset<0)return json({error:'Halaman tidak valid'},400);
  const [list,count]=await db.batch([db.prepare("SELECT id,name,email,role,status,created_on FROM m_user ORDER BY CASE WHEN role='ADMIN' THEN 0 ELSE 1 END,created_on,id LIMIT 50 OFFSET ?").bind(offset),db.prepare('SELECT COUNT(*) AS total FROM m_user').bind()]);
  return json({data:{users:list.results,total:count.results[0].total,offset}});
 }
 if(/^settings\/admin\/users\/[^/]+$/.test(route)&&method==='PATCH'){
  const id=route.split('/').at(-1),b=await readBody(request);
  if(id===uid||!b||!['ACTIVE','INACTIVE'].includes(b.status)||!['ACTIVE','INACTIVE'].includes(b.expected)||b.status===b.expected)return json({error:'Perubahan akun tidak diizinkan'},400);
  const [changed]=await db.batch([db.prepare("UPDATE m_user SET status=?,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE id=? AND role='USER' AND status=? AND EXISTS(SELECT 1 FROM m_user WHERE id=? AND role='ADMIN' AND status='ACTIVE')").bind(b.status,uid,id,b.expected,uid),audit(db,uid,b.status==='ACTIVE'?'USER_ACTIVATED':'USER_DEACTIVATED',id,'Status akun: '+b.status),db.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE user_id=? AND kind='SESSION' AND revoked_on IS NULL AND ?='INACTIVE' AND EXISTS(SELECT 1 FROM m_user WHERE id=? AND role='USER' AND status='INACTIVE')").bind(uid,id,b.status,id)]);
  return changed.meta.changes?json({ok:true}):json({error:'Akun berubah atau tidak dapat dikelola'},409);
 }
 if(route==='settings/admin/audit'&&method==='GET'){
  const rows=await db.prepare("SELECT a.event,a.target_id,a.detail,a.created_on,u.name AS actor,target.name AS target_name FROM s_settings_audit a JOIN m_user u ON u.id=a.actor_id LEFT JOIN m_user target ON target.id=a.target_id WHERE a.event!='RESET_TRANSACTIONS' ORDER BY a.created_on DESC,a.id DESC LIMIT 50").bind().all();
  return json({data:rows.results});
 }
 return json({error:'Pengaturan tidak ditemukan'},404);
}

