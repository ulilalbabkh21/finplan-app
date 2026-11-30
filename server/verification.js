export async function verification({action,b,env,origin,hex,digest,json}){
 const db=env.DB;
 if(action==='verify-email'){
 if(typeof b?.token!=='string'||!/^[a-f0-9]{64}$/.test(b.token))return json({error:'Tautan tidak valid.'},400);
 const h=await digest(b.token);
 const [updated]=await db.batch([
 db.prepare("UPDATE m_user SET email_verified_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=id WHERE status='ACTIVE' AND email_verified_on IS NULL AND id=(SELECT user_id FROM s_auth_token WHERE token_hash=? AND kind='VERIFY_EMAIL' AND revoked_on IS NULL AND expires_on>CURRENT_TIMESTAMP)").bind(h),
 db.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=user_id WHERE kind='VERIFY_EMAIL' AND user_id=(SELECT user_id FROM s_auth_token WHERE token_hash=?) AND revoked_on IS NULL AND changes()=1").bind(h)]);
 return updated.meta.changes?json({ok:true}):json({error:'Tautan kedaluwarsa atau telah digunakan.'},400);
 }
 if(!env.RESEND_API_KEY||!env.RESET_EMAIL_FROM)return json({error:'Email verifikasi belum diaktifkan.'},503);
 if(typeof b?.email!=='string'||b.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim()))return json({error:'Email tidak valid.'},400);
 const email=b.email.trim().toLowerCase(),token=hex(crypto.getRandomValues(new Uint8Array(32))),h=await digest(token);
 const result=await db.prepare("INSERT INTO s_auth_token(id,user_id,token_hash,kind,expires_on,created_by,changed_by) SELECT ?,id,?,'VERIFY_EMAIL',datetime('now','+1 day'),id,id FROM m_user u WHERE email=? AND status='ACTIVE' AND email_verified_on IS NULL AND NOT EXISTS(SELECT 1 FROM s_auth_token t WHERE t.user_id=u.id AND t.kind='VERIFY_EMAIL' AND t.revoked_on IS NULL AND t.created_on>=datetime('now','-5 minutes'))").bind(crypto.randomUUID(),h,email).run();
 if(result.meta.changes){
 try{
 const link=origin+'/#verify='+token;
 const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.RESET_EMAIL_FROM,to:[email],subject:'FinPlan | Verifikasi email',text:'ALBAB APPS — FinPlan\n\nVerifikasi akun Anda melalui tautan berikut dalam 24 jam:\n'+link+'\n\nJika Anda tidak mendaftar, abaikan email ini.\nAlbab Apps | Digital Innovation & Solutions'})});
 if(!r.ok)throw Error('delivery');
 }catch{await db.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=user_id WHERE token_hash=?").bind(h).run();console.error('FinPlan verification email delivery failed');}
 }
 return json({ok:true},202);
}
