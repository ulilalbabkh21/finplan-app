const enc = new TextEncoder();
const hex = b => Array.from(new Uint8Array(b), x=>x.toString(16).padStart(2,'0')).join('');
const random = ()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async x=>hex(await crypto.subtle.digest('SHA-256',enc.encode(x)));
const now = ()=>Math.floor(Date.now()/1000);
async function hash(p,s){
 const k=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(s),iterations:600000,hash:'SHA-256'},k,256));
}
const equal=(a,b)=>{if(a.length!==b.length)return false;let v=0;for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i);return v===0;};
const valid=p=>typeof p==='string'&&p.length>=8&&p.length<=128;
const json=(body,status=200,cookie)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})}});
const cookie=(v,age)=>'__Host-finplan='+v+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
const token=r=>r.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-finplan=([a-f0-9]{64})(?:;|$)/)?.[1];
async function current(db,r){
 const t=token(r);if(!t)return null;
 return db.prepare('SELECT u.id,u.email,u.name,u.role FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.verified_at IS NOT NULL').bind(await digest(t),now()).first();
}
async function mail(env,email,purpose,t){
 if(!env.MAIL_API_KEY||!env.MAIL_FROM||!env.APP_ORIGIN)throw Error('mail configuration');
 const url=new URL(env.APP_ORIGIN);url.hash=purpose+'?token='+t;
 const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.MAIL_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to:[email],subject:purpose==='verify'?'FinPlan | Verifikasi email':'FinPlan | Reset password',text:'ALBAB APPS — FinPlan\n\nBuka tautan berikut untuk melanjutkan: '+url.href+'\nAbaikan email ini jika Anda tidak meminta tindakan tersebut.'})});
 if(!res.ok)throw Error('mail delivery');
}
async function issue(db,env,u,purpose){
 const t=random();await db.batch([db.prepare('DELETE FROM auth_tokens WHERE user_id=? AND purpose=?').bind(u.id,purpose),db.prepare('INSERT INTO auth_tokens VALUES (?,?,?,?)').bind(await digest(t),u.id,purpose,now()+(purpose==='reset'?900:86400))]);await mail(env,u.email,purpose,t);
}
export async function onRequest({request:r,env,params}){
 const db=env.DB,action=Array.isArray(params.action)?params.action.join('/'):params.action;
 try{
 if(!db)return json({error:'Layanan belum dikonfigurasi.'},503);
 if(r.method==='GET'&&action==='me'){const u=await current(db,r);return u?json({user:u}):json({error:'Silakan login.'},401);}
 if(r.method!=='POST')return json({error:'Metode tidak diizinkan.'},405);
 if(r.headers.get('Origin')!==new URL(r.url).origin)return json({error:'Permintaan tidak valid.'},403);
 if(!r.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Format tidak valid.'},415);
 const raw=await r.text();if(raw.length>8192)return json({error:'Data terlalu besar.'},413);
 let b;try{b=JSON.parse(raw);}catch{return json({error:'Data tidak valid.'},400);}
 if(!b||typeof b!=='object')return json({error:'Data tidak valid.'},400);
 const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
 if(['register','login','forgot','resend'].includes(action)&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))return json({error:'Email tidak valid.'},400);
 if(action==='register'){
 const name=typeof b.name==='string'?b.name.trim():'';
 if(!name||name.length>100||!valid(b.password)||b.password!==b.confirm)return json({error:'Periksa nama dan konfirmasi password.'},400);
 const owner=await db.prepare("SELECT id FROM auth_users WHERE role='owner'").first();
 if(!owner&&(!env.OWNER_SETUP_TOKEN||typeof b.ownerToken!=='string'||!equal(b.ownerToken,env.OWNER_SETUP_TOKEN)))return json({error:'Registrasi owner belum diaktifkan.'},403);
 if(await db.prepare('SELECT id FROM auth_users WHERE email=?').bind(email).first())return json({message:'Jika akun belum diverifikasi, gunakan kirim ulang verifikasi.'});
 const u={id:crypto.randomUUID(),email};const salt=random();
 await db.prepare('INSERT INTO auth_users(id,email,name,password_hash,salt,role) VALUES (?,?,?,?,?,?)').bind(u.id,email,name,await hash(b.password,salt),salt,owner?'user':'owner').run();
 await issue(db,env,u,'verify');return json({message:'Registrasi berhasil. Silakan cek email.'},201);
 }
 if(action==='login'){
 if(!valid(b.password))return json({error:'Email atau password salah.'},401);
 const u=await db.prepare('SELECT * FROM auth_users WHERE email=?').bind(email).first();
 if(u&&u.locked_until>now())return json({error:'Akun terkunci sementara. Coba lagi nanti.'},429);
 const h=await hash(b.password,u?.salt||'dummy-salt');
 if(!u||!equal(h,u.password_hash)){
 if(u)await db.prepare('UPDATE auth_users SET failed_attempts=CASE WHEN locked_until>0 AND locked_until<=? THEN 1 ELSE failed_attempts+1 END, locked_until=CASE WHEN locked_until>0 AND locked_until<=? THEN 0 WHEN failed_attempts+1>=5 THEN ? ELSE locked_until END WHERE id=?').bind(now(),now(),now()+900,u.id).run();
 return json({error:'Email atau password salah.'},401);
 }
 if(!u.verified_at)return json({error:'Silakan verifikasi email terlebih dahulu.'},403);
 const t=random();await db.batch([db.prepare('UPDATE auth_users SET failed_attempts=0,locked_until=0 WHERE id=?').bind(u.id),db.prepare('INSERT INTO auth_sessions VALUES (?,?,?)').bind(await digest(t),u.id,now()+86400)]);
 return json({user:{id:u.id,name:u.name,email:u.email,role:u.role}},200,cookie(t,86400));
 }
 if(action==='logout'){const t=token(r);if(t)await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await digest(t)).run();return json({message:'Berhasil keluar.'},200,cookie('',0));}
 if(action==='forgot'||action==='resend'){
 const u=await db.prepare('SELECT id,email,verified_at FROM auth_users WHERE email=?').bind(email).first();
 const purpose=action==='forgot'?'reset':'verify';
 if(u&&(purpose==='reset'?u.verified_at:!u.verified_at)){
 const recent=await db.prepare('SELECT token_hash FROM auth_tokens WHERE user_id=? AND purpose=? AND expires_at>?').bind(u.id,purpose,now()+(purpose==='reset'?840:86340)).first();
 if(!recent)await issue(db,env,u,purpose);
 }
 return json({message:'Jika akun memenuhi syarat, tautan akan dikirim ke email.'});
 }
 if(action==='verify'||action==='reset'){
 if(typeof b.token!=='string'||!/^[a-f0-9]{64}$/.test(b.token))return json({error:'Tautan tidak valid.'},400);
 if(action==='reset'&&(!valid(b.password)||b.password!==b.confirm))return json({error:'Password tidak valid.'},400);
 const h=await digest(b.token), t=now();
 const row=await db.prepare('SELECT user_id FROM auth_tokens WHERE token_hash=? AND purpose=? AND expires_at>?').bind(h,action,t).first();
 if(!row)return json({error:'Tautan kedaluwarsa atau tidak valid.'},400);
 const guard='EXISTS (SELECT 1 FROM auth_tokens WHERE token_hash=? AND purpose=? AND expires_at>?)';
 const args=[h,action,t];
 const ops=[];
 if(action==='verify')ops.push(db.prepare('UPDATE auth_users SET verified_at=? WHERE id=? AND '+guard).bind(t,row.user_id,...args));
 else {const salt=random();ops.push(db.prepare('UPDATE auth_users SET password_hash=?,salt=?,failed_attempts=0,locked_until=0 WHERE id=? AND '+guard).bind(await hash(b.password,salt),salt,row.user_id,...args),db.prepare('DELETE FROM auth_sessions WHERE user_id=? AND '+guard).bind(row.user_id,...args));}
 ops.push(db.prepare('DELETE FROM auth_tokens WHERE token_hash=? AND purpose=?').bind(h,action));
 const results=await db.batch(ops);if(!results[0].meta.changes)return json({error:'Tautan tidak valid.'},400);
 return json({message:action==='verify'?'Email terverifikasi. Silakan login.':'Password berhasil direset.'});
 }
 if(action==='change'){
 const u=await current(db,r);if(!u)return json({error:'Silakan login.'},401);
 if(!valid(b.oldPassword)||!valid(b.password)||b.password!==b.confirm)return json({error:'Password tidak valid.'},400);
 const row=await db.prepare('SELECT password_hash,salt FROM auth_users WHERE id=?').bind(u.id).first();
 if(!equal(await hash(b.oldPassword,row.salt),row.password_hash))return json({error:'Password lama salah.'},400);
 const salt=random();await db.batch([db.prepare('UPDATE auth_users SET password_hash=?,salt=? WHERE id=?').bind(await hash(b.password,salt),salt,u.id),db.prepare('DELETE FROM auth_sessions WHERE user_id=?').bind(u.id),db.prepare('DELETE FROM auth_tokens WHERE user_id=?').bind(u.id)]);return json({message:'Password diubah. Silakan login kembali.'},200,cookie('',0));
 }
 return json({error:'Endpoint tidak ditemukan.'},404);
 }catch{return json({error:'Layanan sedang mengalami kendala. Silakan coba lagi.'},503);}
}
