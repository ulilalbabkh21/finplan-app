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
    if (!env.RESEND_API_KEY || !env.RESET_EMAIL_FROM)
      return json({ error: "Email pemulihan belum diaktifkan." }, 503);
    if (
      typeof b?.email !== "string" ||
      b.email.length > 254 ||
      !/^\S+@\S+\.\S+$/.test(b.email)
    )
      return json({ error: "Email tidak valid." }, 400);
    const email = b.email.trim().toLowerCase();
    const send = async () => {
      const token = hex(crypto.getRandomValues(new Uint8Array(32))),
        hash = await digest(token);
      const result = await db
        .prepare(
          `INSERT INTO s_auth_token(id,user_id,token_hash,kind,expires_on,created_by,changed_by)
       SELECT ?,id,?,'RESET_PASSWORD',datetime('now','+15 minutes'),id,id FROM m_user u WHERE email=? AND status='ACTIVE'
       AND NOT EXISTS(SELECT 1 FROM s_auth_token t WHERE t.user_id=u.id AND t.kind='RESET_PASSWORD' AND t.created_on>=datetime('now','-5 minutes'))`,
        )
        .bind(crypto.randomUUID(), hash, email)
        .run();
      if (!result.meta.changes) return;
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + env.RESEND_API_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: env.RESET_EMAIL_FROM,
            to: [email],
            subject: "Atur ulang password FinPlan",
            text:
              "Gunakan tautan ini dalam 15 menit untuk membuat password baru.\n" +
              origin +
              "/#reset=" +
              token +
              "\nJika Anda tidak meminta perubahan ini, abaikan email ini.",
          }),
        });
        if (!response.ok) throw Error("Email delivery failed");
      } catch {
        await db
          .prepare(
            "UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP,changed_on=CURRENT_TIMESTAMP WHERE token_hash=?",
          )
          .bind(hash)
          .run();
        console.error("FinPlan reset email delivery failed");
      }
    };
    waitUntil(send());
    return json({ ok: true }, 202);
  }
  if (
    typeof b?.token !== "string" ||
    !/^\w{64}$/.test(b.token) ||
    typeof b.password !== "string" ||
    b.password.length < 12 ||
    b.password.length > 128
  )
    return json({ error: "Tautan atau password tidak valid." }, 400);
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
  return updated.meta.changes
    ? json({ ok: true }, 200, {
        "Set-Cookie":
          "finplan_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      })
    : json({ error: "Tautan tidak berlaku." }, 400);
}
