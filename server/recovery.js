import {sendAuthMail,mailConfigured} from "./auth-mail.js";
export async function recover({
  action,
  b,
  env,
  origin,
  waitUntil,
  hex,
  digest,
  derive,
  json,
}) {
  const db = env.DB;
  if (action === "forgot-password") {
    if (!mailConfigured(env))
      return json({ error: "Email pemulihan belum diaktifkan." }, 503);
    if (
      typeof b?.email !== "string" ||
      b.email.length > 254 ||
      !/^\S+@\S+\.\S+$/.test(b.email)
    )
      return json({ error: "Email tidak valid." }, 400);
    const email = b.email.trim().toLowerCase();
    const account=await db.prepare("SELECT name,email_verified_on FROM m_user WHERE email=? AND status='ACTIVE'").bind(email).first();
    if(!account)return json({code:"EMAIL_NOT_REGISTERED",error:"Email tidak terdaftar. Pastikan email kamu sudah benar."},404);
    if(env.REQUIRE_EMAIL_VERIFICATION==='true'&&!account.email_verified_on)return json({code:'EMAIL_NOT_VERIFIED',error:'Akun belum aktif. Silakan kirim ulang email aktivasi.'},403);
    const send = async () => {
      const token = hex(crypto.getRandomValues(new Uint8Array(32))),
        hash = await digest(token);
      const result = await db
        .prepare(
          `INSERT INTO s_auth_token(id,user_id,token_hash,kind,expires_on,created_by,changed_by)
       SELECT ?,id,?,'RESET_PASSWORD',datetime('now','+15 minutes'),id,id FROM m_user u WHERE email=? AND status='ACTIVE'
       AND NOT EXISTS(SELECT 1 FROM s_auth_token t WHERE t.user_id=u.id AND t.kind='RESET_PASSWORD' AND t.revoked_on IS NULL AND t.created_on>=datetime('now','-5 minutes'))`,
        )
        .bind(crypto.randomUUID(), hash, email)
        .run();
      if (!result.meta.changes) return json({code:'EMAIL_COOLDOWN',error:'Tautan baru saja diminta. Cek kotak masuk atau folder spam, atau coba lagi dalam 5 menit.'},429);
      try {
        await sendAuthMail(env,email,"reset",account.name,origin+"/#reset="+token);
        return json({ok:true,email_sent:true},202);
      } catch {
        await db
          .prepare(
            "UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP WHERE token_hash=?",
          )
          .bind(hash)
          .run();
        console.error("FinPlan reset email delivery failed");
        return json({code:"EMAIL_DELIVERY_FAILED",error:"Email belum terkirim. Silakan coba lagi."},502);
      }
    };
    return await send();
  }
  if (
    typeof b?.token !== "string" ||
    !/^\w{64}$/.test(b.token) ||
    typeof b.password !== "string" ||
    b.password.length < 6 ||
    b.password.length > 128
  )
    return json({ error: "Tautan tidak valid atau kata sandi baru kurang dari 6 karakter." }, 400);
  const hash = await digest(b.token);
  const valid =
    "SELECT user_id FROM s_auth_token WHERE token_hash=? AND kind='RESET_PASSWORD' AND revoked_on IS NULL AND expires_on>CURRENT_TIMESTAMP";
  const u = await db.prepare(valid).bind(hash).first();
  if (!u)
    return json({ error: "Tautan sudah digunakan atau kedaluwarsa." }, 400);
  const salt = hex(crypto.getRandomValues(new Uint8Array(16))),
    password = salt + ":" + (await derive(b.password, salt));
  const [updated] = await db.batch([
    db
      .prepare(
        "UPDATE m_user SET password_hash=?,failed_attempts=0,locked_until=0,changed_on=CURRENT_TIMESTAMP,changed_by=id WHERE status='ACTIVE' AND id=(" +
          valid +
          ")",
      )
      .bind(password, hash),
    db
      .prepare(
        "UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP,changed_by=user_id WHERE user_id=? AND kind IN ('RESET_PASSWORD','SESSION') AND revoked_on IS NULL AND changes()=1",
      )
      .bind(u.user_id),
  ]);
  if(updated.meta.changes)try{const account=await db.prepare("SELECT email,name FROM m_user WHERE id=?").bind(u.user_id).first();if(account)await sendAuthMail(env,account.email,"changed",account.name);}catch{console.error("FinPlan password update email failed");}
  return updated.meta.changes
    ? json({ ok: true }, 200, {
        "Set-Cookie":
          "finplan_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      })
    : json({ error: "Tautan tidak berlaku." }, 400);
}
