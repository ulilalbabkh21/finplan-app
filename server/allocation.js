const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Snapshot the inputs in one read. Recheck them in the write batch before applying.
const inputs = `SELECT p.id AS plan_id,p.status,p.carry_amount,d.id AS detail_id,d.category_id,d.planned_amount,c.kind
  FROM t_monthly_plan p LEFT JOIN t_monthly_plan_detail d ON d.user_id=p.user_id AND d.plan_id=p.id
  LEFT JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id
  WHERE p.user_id=? AND p.year=? AND p.month=? ORDER BY d.id`;
const rules = `SELECT r.id,r.category_id,r.mode,r.value,c.name,c.active FROM m_allocation_rule r
  JOIN m_category c ON c.user_id=r.user_id AND c.id=r.category_id
  WHERE r.user_id=? AND r.active=1 AND c.kind='EXPENSE' ORDER BY r.id`;
const snapshot = (sql) =>
  "SELECT json_group_array(json_object(" +
  (sql === inputs
    ? [
        "plan_id",
        "carry_amount",
        "status",
        "detail_id",
        "category_id",
        "planned_amount",
        "kind",
      ]
    : ["id", "category_id", "mode", "value", "name", "active"]
  )
    .map((k) => "'" + k + "'," + k)
    .join(",") +
  ")) AS value FROM (" +
  sql +
  ")";

export async function allocation(request, db, uid, route) {
  const [resource, id, extra] = route.split("/");
  const method = request.method;
  if (extra || (id && resource !== "allocation-rules"))
    return reply({ error: "Rute tidak valid" }, 404);
  if (resource === "allocation-rules") {
    if (method === "DELETE" && id) {
      const r = await db
        .prepare(
          "UPDATE m_allocation_rule SET active=0,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND active=1",
        )
        .bind(uid, uid, id)
        .run();
      return r.meta.changes
        ? reply({ ok: true })
        : reply({ error: "Aturan tidak ditemukan" }, 404);
    }
    if (method !== "POST" || id)
      return reply({ error: "Metode tidak tersedia" }, 405);
    const b = await request.json().catch(() => null);
    if (
      !b ||
      !["PERCENT", "FIXED"].includes(b.mode) ||
      !Number.isSafeInteger(b.value) ||
      b.value <= 0 ||
      (b.mode === "PERCENT" && b.value > 100)
    )
      return reply({ error: "Nilai aturan tidak valid" }, 400);
    const key = crypto.randomUUID();
    const result = await db
      .prepare(
        `INSERT INTO m_allocation_rule(id,user_id,category_id,mode,value,created_by,changed_by)
      SELECT ?,?,?,?,?,?,? FROM m_category c WHERE c.id=? AND c.user_id=? AND c.active=1 AND c.kind='EXPENSE'
      AND NOT EXISTS(SELECT 1 FROM m_allocation_rule WHERE user_id=c.user_id AND category_id=c.id AND active=1)`,
      )
      .bind(
        key,
        uid,
        b.category_id,
        b.mode,
        b.mode === "PERCENT" ? b.value * 100 : b.value,
        uid,
        uid,
        b.category_id,
        uid,
      )
      .run();
    return result.meta.changes
      ? reply({ id: key }, 201)
      : reply(
          { error: "Kategori tidak tersedia atau sudah memiliki aturan" },
          409,
        );
  }
  if (!["POST", "GET"].includes(method))
    return reply({ error: "Metode tidak tersedia" }, 405);
  const period = new URL(request.url).searchParams.get("period");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period || ""))
    return reply({ error: "Periode tidak valid" }, 400);
  const args = [uid, ...period.split("-").map(Number)];
  const marker = `SELECT 1 FROM t_plan_allocation a JOIN t_monthly_plan p ON p.id=a.plan_id AND p.user_id=a.user_id WHERE p.user_id=? AND p.year=? AND p.month=?`;
  const [details, settings, marked] = await db.batch([
    db.prepare(snapshot(inputs)).bind(...args),
    db.prepare(snapshot(rules)).bind(uid),
    db.prepare(marker).bind(...args),
  ]);
  const d = details.results[0].value,
    r = settings.results[0].value;
  const items = JSON.parse(d),
    activeRules = JSON.parse(r);
  const available = items.reduce(
    (sum, x) => sum + (x.kind === "INCOME" ? 1 : -1) * (x.planned_amount || 0),
    items[0]?.carry_amount || 0,
  );
  const fixed = activeRules.reduce(
    (sum, x) => sum + (x.mode === "FIXED" ? x.value : 0),
    0,
  );
  const base = Math.max(0, available - fixed);
  const rows = activeRules.map((x) => {
    const matches = items.filter((item) => item.category_id === x.category_id);
    return {
      ...x,
      detail: matches.length === 1 && x.active ? matches[0].detail_id : null,
      amount:
        x.mode === "FIXED"
          ? x.value
          : Number((BigInt(base) * BigInt(x.value)) / 10000n),
    };
  });
  const applied = marked.results.length > 0;
  const issue = applied
    ? "Alokasi periode sudah diterapkan"
    : !items.length
      ? "Buat rencana periode terlebih dahulu"
      : items[0].status === "CLOSED"
        ? "Periode sudah ditutup"
        : !rows.length
          ? "Tambahkan aturan alokasi"
          : rows.some((x) => !x.detail)
            ? "Setiap kategori aturan memerlukan satu pos aktif di rencana"
            : rows.reduce((s, x) => s + x.amount, 0) > available
              ? "Alokasi melebihi dana tersedia"
              : !rows.some((x) => x.amount > 0)
                ? "Belum ada dana untuk dialokasikan"
                : null;
  if (method === "GET")
    return reply({ data: { rows, available, applied, issue } });
  if (issue) return reply({ error: issue }, 409);
  const plan = items[0].plan_id;
  // A failed guard violates the NOT NULL constraint and rolls the whole D1 batch back.
  const guard = db
    .prepare(
      `INSERT INTO t_plan_allocation(user_id,plan_id) VALUES(?,CASE WHEN ( ${snapshot(inputs)} )=? AND ( ${snapshot(rules)} )=? THEN ? END)`,
    )
    .bind(uid, ...args, d, uid, r, plan);
  const update = db
    .prepare(
      `UPDATE t_monthly_plan_detail AS d SET planned_amount=planned_amount+j.value,changed_by=?,changed_on=CURRENT_TIMESTAMP
    FROM json_each(?) j WHERE d.user_id=? AND d.plan_id=? AND d.id=j.key`,
    )
    .bind(
      uid,
      JSON.stringify(Object.fromEntries(rows.map((x) => [x.detail, x.amount]))),
      uid,
      plan,
    );
  try {
    await db.batch([guard, update]);
    return reply({ ok: true });
  } catch (e) {
    if (/constraint/i.test(String(e)))
      return reply(
        { error: "Rencana atau aturan berubah. Muat ulang periode." },
        409,
      );
    throw e;
  }
}
