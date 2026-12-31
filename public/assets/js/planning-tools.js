import { esc, field, select } from "./demo-store.js";

export async function allocationPanel({
  period,
  cats,
  action,
  dialog,
  api,
  panel,
  rows,
  rp,
}) {
  const endpoint = "allocation-preview?period=" + encodeURIComponent(period);
  const { rows: rules, available, issue } = await api(endpoint);
  const categories = cats.filter((c) => c.active && c.kind === "EXPENSE");
  const add = () =>
    dialog(
      "Tambah aturan",
      select("category_id", "Kategori", categories) +
        select("mode", "Jenis", [
          { id: "FIXED", name: "Nominal tetap" },
          { id: "PERCENT", name: "Persen dari sisa dana" },
        ]) +
        field("value", "Nominal atau persentase (sesuai jenis)", "number"),
      (v) => api("allocation-rules", "POST", { ...v, value: Number(v.value) }),
    );
  const total = rules.reduce((n,r)=>n+Number(r.amount||0),0);
  const summary = '<div class="allocation-results"><small>Hasil alokasi otomatis</small><strong class="amount">'+rp(total)+'</strong><div class="split"><span>Dana belum dialokasikan</span><strong>'+rp(available)+'</strong></div><div class="split"><span>Sisa setelah alokasi</span><strong>'+rp(available-total)+'</strong></div></div>';
  const list = rows(
    rules,
    (r) =>
      esc(r.name) +
      " · " +
      (r.mode === "PERCENT" ? r.value / 100 + "%" : rp(r.value)) +
      " · Hasil " +
      rp(r.amount) +
      action("rule-" + r.id, "Hapus aturan", () =>
        dialog("Hapus aturan", "<p>" + esc(r.name) + "</p>", () =>
          api("allocation-rules/" + r.id, "DELETE"),
        ),
      ),
  );
  return panel(
    "Alokasi otomatis",
    summary +
      (categories.length
        ? action("rule-add", "Tambah aturan", add)
        : '<a href="#master">Buka Master Kategori</a>') +
      list +
      (issue
        ? "<p>" + esc(issue) + "</p>"
        : action("apply", "Terapkan alokasi", () =>
            dialog(
              "Terapkan alokasi",
              "<p>Tambahkan hasil alokasi ke anggaran periode " +
                esc(period) +
                "?</p>",
              () => api(endpoint, "POST", {}),
            ),
          )),
  );
}

export function exportAnnual(period, annual, plans, assetSummary, distributions=[]) {
  const lines = [
    ["Periode", "Jenis", "Rencana awal", "Rencana akhir", "Realisasi"],
  ];
  const year = period.slice(0, 4);
  const amounts = new Map();
  for (const p of plans)
    amounts.set(year + "-" + String(p.month).padStart(2, "0") + "," + p.kind, [
      p.original_amount,
      p.planned_amount,
      0,
    ]);
  for (const a of annual) {
    const group = ({KPR_PAYMENT:"OBLIGATION",DEBT_PAYMENT:"OBLIGATION",CREDIT_CARD_PAYMENT:"OBLIGATION",SAVING_DEPOSIT:"SAVING",INVESTMENT_BUY:"INVESTMENT"})[a.kind] || a.kind;
    const key = a.period + "," + group;
    const row = amounts.get(key) || [0, 0, 0];
    row[2] += a.amount;
    amounts.set(key, row);
  }
  for (const key of [...amounts.keys()].sort())
    lines.push([...key.split(","), ...amounts.get(key)]);
  lines.push(
    [],
    ["Ringkasan aset", "Nominal"],
    ...assetSummary.map((x) => [x.name, x.amount]),
    [],["Distribusi periode","Dialokasikan","Sudah transfer"],...distributions.map(d=>[year+"-"+String(d.month).padStart(2,"0"),d.allocated,d.transferred]),
  );
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + lines.map(row=>row.map(value=>'"'+String(value??"").replaceAll('"','""')+'"').join(",")).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "finplan-" + year + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
