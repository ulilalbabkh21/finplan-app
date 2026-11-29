import { allocationPanel, exportAnnual } from "./planning-tools.js";
import { default as auth, mount as authMount } from "/modules/auth/index.js";
import { esc, field, select } from "./demo-store.js";
const root = document.querySelector("#app"),
  routes = [
    ["dashboard", "Beranda"],
    ["planning", "Rencana Bulanan"],
    ["mortgage", "KPR"],
    ["allocation", "Alokasi"],
    ["realization", "Realisasi"],
    ["debts", "Hutang & Piutang"],
    ["savings", "Tabungan & Investasi"],
    ["reports", "Rekap Tahunan"],
    ["master", "Master Data"],
    ["settings", "Pengaturan"],
  ];
let period = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).format(new Date()),
  seq = 0;
const rp = (n) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n || 0);
async function api(path, method = "GET", body) {
  const r = await fetch("/api/" + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  let j;
  try {
    j = await r.json();
  } catch {
    throw Error("Respons server tidak valid.");
  }
  if (!r.ok) {
    const e = Error(j.error || "Permintaan gagal");
    e.status = r.status;
    throw e;
  }
  return j.data ?? j;
}
const get = (p) => api(p + "?period=" + encodeURIComponent(period));
const panel = (title, body) =>
  '<section class="panel"><h2>' + esc(title) + "</h2>" + body + "</section>";
const btn = (id, label) =>
  '<button data-action="' + esc(id) + '">' + esc(label) + "</button>";
const rows = (items, render) =>
  items.length
    ? items
        .map(
          (x) =>
            '<div class="split" style="padding:12px 0;border-bottom:1px solid #ddd;flex-wrap:wrap">' +
            render(x) +
            "</div>",
        )
        .join("")
    : "<p>Belum ada data.</p>";
const opt = (arr) => arr.map((x) => ({ id: x.id, name: x.name }));
const kinds = (arr) => arr.map((x) => ({ id: x, name: x }));
const num = (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw Error("Nominal tidak valid");
  return n;
};
function dialog(title, fields, submit) {
  const d = document.createElement("dialog");
  d.className = "fin-dialog";
  d.dataset.requestId = crypto.randomUUID();
  d.innerHTML =
    "<form><h2>" +
    esc(title) +
    "</h2>" +
    fields +
    '<p role="alert"></p><div class="actions"><button type="button" data-cancel>Batal</button><button>Simpan</button></div></form>';
  document.body.append(d);
  d.onclose = () => d.remove();
  d.querySelector("[data-cancel]").onclick = () => d.close();
  d.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button:not([type])");
    if (b.disabled) return;
    b.disabled = true;
    try {
      await submit(Object.fromEntries(new FormData(e.target)));
      d.close();
      await show();
    } catch (err) {
      d.querySelector("[role=alert]").textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
  d.showModal();
  return d;
}
function login() {
  root.innerHTML = auth();
  authMount();
  root.querySelector("#demo")?.remove();
  root.querySelector("#logout")?.remove();
  const note = root.querySelector(".login > small");
  if (note) note.textContent = "DEV · Data tersimpan di database akun Anda.";
}
async function show() {
  const ticket = ++seq;
  const id = routes.some((r) => r[0] === location.hash.slice(1))
    ? location.hash.slice(1)
    : "dashboard";
  try {
    const cats = await get("categories");
    if (ticket !== seq) return;
    const actions = {};
    const action = (key, label, fn) => {
      actions[key] = fn;
      return btn(key, label);
    };
    const edit = (resource, x, fields, convert) =>
      dialog(x ? "Edit" : "Tambah", fields, async (v) =>
        api(resource + (x ? "/" + x.id : ""), x ? "PATCH" : "POST", convert(v)),
      );
    const del = (resource, x) =>
      dialog("Hapus / nonaktifkan", "<p>" + esc(x.name || x.id) + "</p>", () =>
        api(resource + "/" + x.id, "DELETE"),
      );
    let content = "";
    const catName = (id) => cats.find((c) => c.id === id)?.name || "—";
    if (id === "master") {
      const accounts = await get("accounts");
      const labels = {
        INCOME: "Pendapatan",
        EXPENSE: "Pengeluaran",
        SAVING: "Tabungan",
        INVESTMENT: "Investasi",
        OBLIGATION: "Kewajiban",
        CASH: "Tunai",
        BANK: "Bank",
        CREDIT_CARD: "Kartu kredit",
      };
      const choices = (ks) => ks.map((k) => ({ id: k, name: labels[k] }));
      const catEdit = (x) => {
        dialog(
          x ? "Edit kategori" : "Tambah kategori",
          field("name", "Nama kategori", "text", x?.name || "") +
            (x
              ? "<p>Jenis: " +
                esc(labels[x.kind]) +
                " · Induk: " +
                esc(catName(x.parent_id)) +
                "</p>"
              : select(
                  "kind",
                  "Jenis",
                  choices([
                    "INCOME",
                    "EXPENSE",
                    "SAVING",
                    "INVESTMENT",
                    "OBLIGATION",
                  ]),
                ) +
                select("parent_id", "Induk", [
                  { id: "", name: "Kategori utama" },
                ])),
          async (v) =>
            api("categories" + (x ? "/" + x.id : ""), x ? "PATCH" : "POST", {
              name: v.name.trim(),
              kind: x?.kind || v.kind,
              parent_id: x ? x.parent_id : v.parent_id || null,
            }),
        );
        if (!x) {
          const d = document.querySelector("dialog:last-of-type"),
            k = d.querySelector("[name=kind]"),
            p = d.querySelector("[name=parent_id]");
          const refresh = () => {
            p.innerHTML =
              '<option value="">Kategori utama</option>' +
              cats
                .filter((c) => c.active && !c.parent_id && c.kind === k.value)
                .map(
                  (c) =>
                    '<option value="' +
                    esc(c.id) +
                    '">' +
                    esc(c.name) +
                    "</option>",
                )
                .join("");
          };
          k.onchange = refresh;
          refresh();
        }
      };
      const accEdit = (x) =>
        edit(
          "accounts",
          x,
          field("name", "Nama akun", "text", x?.name || "") +
            (x
              ? "<p>Jenis: " +
                esc(labels[x.kind]) +
                " · Saldo awal: " +
                rp(x.opening_balance) +
                "</p>"
              : select(
                  "kind",
                  "Jenis",
                  choices([
                    "CASH",
                    "BANK",
                    "SAVING",
                    "INVESTMENT",
                    "CREDIT_CARD",
                  ]),
                ) +
                '<label>Saldo awal (Rp)<input required name="opening_balance" type="number" step="1" value="0"></label>') +
            '<label>Target (opsional)<input name="target_amount" type="number" min="0" step="1" value="' +
            esc(x?.target_amount ?? "") +
            '"></label>',
          (v) => {
            const opening = x ? x.opening_balance : Number(v.opening_balance);
            if (!Number.isSafeInteger(opening))
              throw Error("Saldo awal tidak valid");
            return {
              name: v.name.trim(),
              kind: x?.kind || v.kind,
              opening_balance: opening,
              target_amount:
                v.target_amount === "" ? null : num(v.target_amount),
            };
          },
        );
      content =
        panel(
          "Kategori",
          action("cat", "Tambah kategori", () => catEdit()) +
            rows(
              cats.filter((x) => x.active),
              (x) =>
                esc(x.name) +
                " · " +
                esc(labels[x.kind]) +
                (x.parent_id ? " · " + esc(catName(x.parent_id)) : "") +
                action("c" + x.id, "Edit", () => catEdit(x)) +
                action("dc" + x.id, "Nonaktifkan", () => del("categories", x)),
            ),
        ) +
        panel(
          "Akun",
          action("acc", "Tambah akun", () => accEdit()) +
            rows(
              accounts.filter((x) => x.active),
              (x) =>
                esc(x.name) +
                " · " +
                esc(labels[x.kind]) +
                " · " +
                rp(x.opening_balance) +
                action("a" + x.id, "Edit", () => accEdit(x)) +
                action("da" + x.id, "Nonaktifkan", () => del("accounts", x)),
            ),
        );
    } else if (
      ["planning", "allocation", "realization", "dashboard"].includes(id)
    ) {
      const [plans, details, tx, moves] = await Promise.all(
        ["plans", "plan-details", "transactions", "reallocations"].map(get),
      );
      const p = plans[0];
      const sum = (arr) => arr.reduce((s, x) => s + x.amount, 0);
      const planned = (k) =>
        details
          .filter((x) => cats.find((c) => c.id === x.category_id)?.kind === k)
          .reduce((s, x) => s + x.planned_amount, 0);
      const actual = (x) => sum(tx.filter((t) => t.plan_detail_id === x.id));
      const detailOpts = [
        { id: "", name: "Tanpa alokasi" },
        ...details.map((d) => ({ id: d.id, name: catName(d.category_id) })),
      ];
      const txEdit = (x) => {
        const form = edit(
          "transactions",
          x,
          select("kind", "Jenis", kinds(["INCOME", "EXPENSE"]), x?.kind) +
            select(
              "category_id",
              "Kategori",
              opt(
                cats.filter(
                  (c) => c.active && ["INCOME", "EXPENSE"].includes(c.kind),
                ),
              ),
              x?.category_id,
            ) +
            select(
              "plan_detail_id",
              "Pos",
              detailOpts,
              x?.plan_detail_id || "",
            ) +
            field("amount", "Nominal", "number", x?.amount ?? "") +
            field(
              "transaction_date",
              "Tanggal",
              "date",
              x?.transaction_date || period + "-01",
            ) +
            '<label>Keterangan<input name="notes" value="' +
            esc(x?.notes || "") +
            '"></label>',
          (v) => ({
            ...v,
            amount: num(v.amount),
            plan_detail_id: v.plan_detail_id || null,
            notes: v.notes || null,
            idempotency_key: document.querySelector("dialog").dataset.requestId,
          }),
        );
        const kind = form.querySelector("[name=kind]"),
          category = form.querySelector("[name=category_id]"),
          detail = form.querySelector("[name=plan_detail_id]");
        const setOptions = (node, items, value) => {
          node.replaceChildren(...items.map((i) => new Option(i.name, i.id)));
          if (items.some((i) => i.id === value)) node.value = value;
        };
        const updatePos = () =>
          setOptions(
            detail,
            [
              { id: "", name: "Tanpa alokasi" },
              ...details
                .filter(
                  (d) => d.category_id === category.value && !d.obligation_id,
                )
                .map((d) => ({ id: d.id, name: catName(d.category_id) })),
            ],
            detail.value,
          );
        const updateCategory = () => {
          setOptions(
            category,
            opt(cats.filter((c) => c.active && c.kind === kind.value)),
            category.value,
          );
          updatePos();
        };
        kind.onchange = updateCategory;
        category.onchange = updatePos;
        updateCategory();
      };
      const obligations = id === "planning" ? await get("obligations") : [];
      const detailEdit = (x) =>
        edit(
          "plan-details",
          x,
          (x
            ? ""
            : select(
                "category_id",
                "Kategori",
                opt(cats.filter((c) => c.active)),
              ) +
              select("obligation_id", "Kewajiban terkait (opsional)", [
                { id: "", name: "Tanpa kewajiban" },
                ...obligations.filter(
                  (o) => o.kind !== "RECEIVABLE" && o.status === "ACTIVE",
                ),
              ])) +
            field(
              "planned_amount",
              "Anggaran",
              "number",
              x?.planned_amount ?? "",
            ),
          (v) => ({
            ...v,
            plan_id: p.id,
            obligation_id: v.obligation_id || null,
            planned_amount: num(v.planned_amount),
          }),
        );
      if (id === "dashboard")
        content = panel(
          "Ringkasan",
          rows(
            [
              { name: "Rencana pendapatan", amount: planned("INCOME") },
              {
                name: "Pendapatan aktual",
                amount: sum(tx.filter((t) => t.kind === "INCOME")),
              },
              {
                name: "Pengeluaran aktual",
                amount: sum(
                  tx.filter((t) =>
                    [
                      "EXPENSE",
                      "KPR_PAYMENT",
                      "DEBT_PAYMENT",
                      "CREDIT_CARD_PAYMENT",
                    ].includes(t.kind),
                  ),
                ),
              },
              {
                name: "Rencana alokasi",
                amount:
                  details.reduce((s, d) => s + d.planned_amount, 0) -
                  planned("INCOME"),
              },
            ],
            (x) => esc(x.name) + " <strong>" + rp(x.amount) + "</strong>",
          ),
        );
      if (id === "planning")
        content = panel(
          "Rencana bulanan",
          p
            ? action("detail", "Tambah pos", () => detailEdit()) +
                rows(
                  details,
                  (x) =>
                    esc(catName(x.category_id)) +
                    " · " +
                    rp(x.planned_amount) +
                    " / " +
                    rp(actual(x)) +
                    action("d" + x.id, "Edit", () => detailEdit(x)) +
                    action("dd" + x.id, "Hapus", () => del("plan-details", x)),
                )
            : action("plan", "Buat periode", () =>
                dialog("Buat periode", "<p>" + period + "</p>", () =>
                  api("plans", "POST", {
                    year: Number(period.slice(0, 4)),
                    month: Number(period.slice(5)),
                  }),
                ),
              ),
        );
      if (id === "allocation") {
        content = panel(
          "Realokasi anggaran",
          (details.length > 1
            ? action("move", "Realokasi", () =>
                dialog(
                  "Realokasi",
                  select("from_detail_id", "Asal", detailOpts.slice(1)) +
                    select("to_detail_id", "Tujuan", detailOpts.slice(1)) +
                    field("amount", "Nominal", "number") +
                    field("reason", "Alasan"),
                  (v) =>
                    api("reallocations", "POST", {
                      ...v,
                      amount: num(v.amount),
                      id: document.querySelector("dialog").dataset.requestId,
                    }),
                ),
              )
            : "<p>Minimal dua pos.</p>") +
            rows(moves, (x) => rp(x.amount) + " · " + esc(x.reason)),
        );
        content += await allocationPanel({
          period,
          cats,
          action,
          dialog,
          api,
          panel,
          rows,
          rp,
        });
      }
      if (id === "realization")
        content = panel(
          "Transaksi",
          action("tx", "Tambah transaksi", () => txEdit()) +
            rows(
              tx,
              (x) =>
                esc(x.transaction_date) +
                " · " +
                esc(x.kind) +
                " · " +
                rp(x.amount) +
                (["INCOME", "EXPENSE"].includes(x.kind)
                  ? action("t" + x.id, "Edit", () => txEdit(x)) +
                    action("dt" + x.id, "Hapus", () => del("transactions", x))
                  : ""),
            ),
        );
    } else if (["mortgage", "debts"].includes(id)) {
      const obs = (await get("obligations")).filter((x) =>
        id === "mortgage" ? x.kind === "KPR" : x.kind !== "KPR",
      );
      const positions = await get("plan-details");
      const form = (x) =>
        edit(
          "obligations",
          x,
          field("name", "Nama", "text", x?.name || "") +
            select(
              "kind",
              "Jenis",
              kinds(
                id === "mortgage"
                  ? ["KPR"]
                  : ["DEBT", "RECEIVABLE", "CREDIT_CARD"],
              ),
              x?.kind,
            ) +
            field(
              "principal",
              id === "mortgage" ? "Pokok" : "Nominal / bagian sendiri",
              "number",
              x?.principal ?? "",
            ) +
            (!x && id === "debts"
              ? field(
                  "other_amount",
                  "Bagian pihak lain (khusus kartu kredit)",
                  "number",
                  0,
                )
              : "") +
            '<label>Tanggal mulai<input type="date" name="start_date" value="' +
            esc(x?.start_date || "") +
            '"></label><label>Jatuh tempo<input type="date" name="due_date" value="' +
            esc(x?.due_date || "") +
            '"></label>' +
            (id === "mortgage"
              ? field(
                  "installment_amount",
                  "Cicilan",
                  "number",
                  x?.installment_amount ?? "",
                ) +
                field("tenor", "Tenor", "number", x?.tenor ?? "") +
                field(
                  "opening_paid_installments",
                  "Cicilan awal terbayar",
                  "number",
                  x?.opening_paid_installments ?? 0,
                )
              : ""),
          (v) => ({
            ...v,
            principal: num(v.principal),
            other_amount: num(v.other_amount || 0),
            start_date: v.start_date || null,
            due_date: v.due_date || null,
            ...(id === "mortgage"
              ? {
                  installment_amount: num(v.installment_amount),
                  tenor: num(v.tenor),
                  opening_paid_installments: num(v.opening_paid_installments),
                }
              : {}),
          }),
        );
      content = panel(
        "Daftar kewajiban",
        action("ob", "Tambah", () => form()) +
          rows(
            obs,
            (x) =>
              esc(x.name) +
              " · " +
              rp(x.principal) +
              " · Dibayar " +
              rp(x.paid_amount) +
              action("o" + x.id, "Edit", () => form(x)) +
              action("do" + x.id, "Hapus", () => del("obligations", x)) +
              (x.kind === "CREDIT_CARD"
                ? " · Bagian pihak lain " +
                  rp(x.other_amount) +
                  " · Total tagihan " +
                  rp(x.other_amount + x.principal)
                : "") +
              action("pay" + x.id, "Bayar", () =>
                dialog(
                  "Pembayaran",
                  (x.kind === "RECEIVABLE"
                    ? ""
                    : select("plan_detail_id", "Pos anggaran", [
                        { id: "", name: "Tanpa alokasi" },
                        ...positions
                          .filter((d) => d.obligation_id === x.id)
                          .map((d) => ({
                            id: d.id,
                            name: catName(d.category_id),
                          })),
                      ])) +
                    field("amount", "Nominal", "number") +
                    field(
                      "transaction_date",
                      "Tanggal",
                      "date",
                      period + "-01",
                    ) +
                    (x.kind === "KPR"
                      ? field("installment_no", "Cicilan ke", "number")
                      : ""),
                  (v) =>
                    api("obligation-payments", "POST", {
                      ...v,
                      amount: num(v.amount),
                      obligation_id: x.id,
                      plan_detail_id: v.plan_detail_id || null,
                      idempotency_key:
                        document.querySelector("dialog").dataset.requestId,
                      ...(x.kind === "KPR"
                        ? { installment_no: num(v.installment_no) }
                        : {}),
                    }),
                ),
              ),
          ),
      );
    } else if (id === "savings") {
      const positions = await get("plan-details");
      const accounts = (await get("accounts")).filter(
        (x) => x.active && ["SAVING", "INVESTMENT"].includes(x.kind),
      );
      content = panel(
        "Aset",
        rows(
          accounts,
          (x) =>
            esc(x.name) +
            " · Saldo akhir periode " +
            rp(x.balance) +
            action("asset" + x.id, "Mutasi", () =>
              dialog(
                "Mutasi aset",
                select(
                  "kind",
                  "Jenis",
                  kinds(
                    x.kind === "SAVING"
                      ? ["SAVING_DEPOSIT", "SAVING_WITHDRAWAL"]
                      : ["INVESTMENT_BUY", "INVESTMENT_SELL"],
                  ),
                ) +
                  field("amount", "Nominal", "number") +
                  select("plan_detail_id", "Pos untuk setoran / pembelian", [
                    { id: "", name: "Tanpa alokasi" },
                    ...positions
                      .filter(
                        (d) =>
                          !d.obligation_id &&
                          cats.find((c) => c.id === d.category_id)?.kind ===
                            x.kind,
                      )
                      .map((d) => ({ id: d.id, name: catName(d.category_id) })),
                  ]) +
                  field(
                    "cost_basis",
                    "Modal (khusus jual investasi)",
                    "number",
                    0,
                  ) +
                  field("transaction_date", "Tanggal", "date", period + "-01"),
                (v) =>
                  api("asset-transactions", "POST", {
                    ...v,
                    amount: num(v.amount),
                    cost_basis: num(v.cost_basis),
                    account_id: x.id,
                    plan_detail_id: [
                      "SAVING_DEPOSIT",
                      "INVESTMENT_BUY",
                    ].includes(v.kind)
                      ? v.plan_detail_id || null
                      : null,
                    idempotency_key:
                      document.querySelector("dialog").dataset.requestId,
                  }),
              ),
            ),
        ),
      );
    } else if (id === "reports") {
      const [annual, plans] = await Promise.all([
        get("annual"),
        get("annual-plans"),
      ]);
      content =
        panel(
          "Realisasi tahunan",
          action("csv", "Ekspor CSV", () =>
            exportAnnual(period, annual, plans),
          ) +
            rows(
              annual,
              (x) => esc(x.period) + " · " + esc(x.kind) + " · " + rp(x.amount),
            ),
        ) +
        panel(
          "Rencana tahunan",
          rows(
            plans,
            (x) =>
              esc(x.month) + " · " + esc(x.kind) + " · " + rp(x.planned_amount),
          ),
        );
    } else {
      const profile = await api("profile");
      content =
        panel(
          "Profil",
          esc(profile.name) +
            " · " +
            esc(profile.timezone) +
            action("profile", "Edit profil", () =>
              dialog(
                "Edit profil",
                field("name", "Nama", "text", profile.name) +
                  select(
                    "timezone",
                    "Zona waktu",
                    kinds(["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"]),
                    profile.timezone,
                  ),
                (v) => api("profile", "PATCH", v),
              ),
            ),
        ) +
        panel(
          "Pengaturan",
          action("password", "Ganti password", () =>
            dialog(
              "Ganti password",
              field("current_password", "Password saat ini", "password") +
                field(
                  "password",
                  "Password baru (minimal 12 karakter)",
                  "password",
                ) +
                field("confirm", "Konfirmasi password", "password"),
              async (v) => {
                if (v.password !== v.confirm)
                  throw Error("Konfirmasi password tidak sesuai");
                await api("auth/change-password", "POST", {
                  current_password: v.current_password,
                  password: v.password,
                });
              },
            ),
          ) +
            action("logout", "Logout", async () => {
              await api("auth/logout", "POST", {});
              login();
            }),
        );
    }
    if (ticket !== seq) return;
    const nav = routes
      .map(
        ([k, n]) =>
          '<a href="#' +
          k +
          '" ' +
          (k === id ? 'aria-current="page"' : "") +
          ">" +
          n +
          "</a>",
      )
      .join("");
    root.innerHTML =
      '<div class="shell"><nav><div class="brand">finplan.<small>FINANCIAL PLANNING</small></div>' +
      nav +
      '</nav><main class="content"><div class="dash"><header><h1>' +
      routes.find((x) => x[0] === id)[1] +
      '</h1><input aria-label="Periode" type="month" id="period" value="' +
      period +
      '"></header>' +
      content +
      '</div></main><div class="menu-sheet" id="menu-sheet" hidden>' +
      nav +
      '</div><div class="mobile-nav"><a href="#dashboard">Beranda</a><a href="#planning">Rencana</a><a href="#realization">Realisasi</a><a href="#reports">Rekap</a><button id="menu-toggle">Menu</button></div></div>';
    root.querySelector("#period").onchange = (e) => {
      if (e.target.value) {
        period = e.target.value;
        show();
      } else e.target.value = period;
    };
    root.querySelector("#menu-toggle").onclick = () => {
      const m = root.querySelector("#menu-sheet");
      m.hidden = !m.hidden;
    };
    root
      .querySelectorAll("[data-action]")
      .forEach((b) => (b.onclick = () => actions[b.dataset.action]()));
  } catch (e) {
    if (ticket !== seq) return;
    if (e.status === 401) {
      login();
      return;
    }
    root.textContent = "Gagal memuat data: " + e.message;
    const b = document.createElement("button");
    b.textContent = "Coba lagi";
    b.onclick = show;
    root.append(b);
  }
}
window.addEventListener("hashchange", show);
window.addEventListener("finplan-refresh", show);
show();
