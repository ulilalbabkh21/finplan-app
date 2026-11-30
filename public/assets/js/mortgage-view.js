// Shared schedule and one-page UI. Actual payments are recorded only from monthly planning.
const pad=n=>String(n).padStart(2,"0");
const money=v=>Number(String(v).replace(/\./g,"").replace(",","."));
export function monthFor(startDate,index){
 if(!startDate||!Number.isInteger(index)||index<1)return null;
 const [year,month]=startDate.slice(0,7).split("-").map(Number);
 if(!year||month<1||month>12)return null;
 const total=year*12+(month-1)+(index-1);
 return Math.floor(total/12)+"-"+pad(total%12+1);
}
export function installmentAt(startDate,period){
 if(!startDate||!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return null;
 const [sy,sm]=startDate.slice(0,7).split("-").map(Number);
 const [py,pm]=period.split("-").map(Number);
 return (py-sy)*12+pm-sm+1;
}
export function mortgageModel(schedule, mortgage,period){
 const rates=(schedule.rates||[]).filter(x=>x.obligation_id===mortgage.id).sort((a,b)=>a.start_installment-b.start_installment);
 const paidBy=new Map((schedule.payments||[]).filter(x=>x.obligation_id===mortgage.id).map(x=>[x.installment_no,Number(x.paid_amount||0)]));
 const rows=[];let amount=Number(mortgage.installment_amount||0),k=0;
 for(let i=1;i<=mortgage.tenor;i++){
  while(k<rates.length&&rates[k].start_installment<=i){amount=Number(rates[k].monthly_amount);k++;}
  const historical=i<=Number(mortgage.opening_paid_installments||0);
  const paid=historical?amount:Number(paidBy.get(i)||0);
  rows.push({installment_no:i,period:monthFor(mortgage.start_date,i),amount,paid,remaining:Math.max(0,amount-paid),historical,status:paid>=amount?"PAID":paid>0?"PARTIAL":"UNPAID"});
 }
 const total=rows.reduce((n,x)=>n+x.amount,0),paid=rows.reduce((n,x)=>n+Math.min(x.paid,x.amount),0);
 return {rows,total,paid,remaining:Math.max(0,total-paid),percentage:total?paid/total*100:0,current:rows.find(x=>x.period===period)||null};
}

export function mortgageYearRanges(model){
 const list=[];
 for(let y=1;y<=Math.ceil(model.rows.length/12);y++){
  const group=model.rows.slice((y-1)*12,y*12);
  const distinct=[...new Set(group.map(x=>x.amount))];
  const amount=distinct.length===1?distinct[0]:null;
  if(amount!==null&&list.length&&list[list.length-1].monthly_amount===amount&&list[list.length-1].end_year===y-1)list[list.length-1].end_year=y;
  else list.push({start_year:y,end_year:y,monthly_amount:amount});
 }
 return list;
}
function yearRangesEditor({mortgage,model,action,dialog,api,rp,esc}){
 const yearCount=Math.ceil(mortgage.tenor/12);
 const current=mortgageYearRanges(model);
 const locked=model.rows.some(x=>x.paid>0)||mortgage.opening_paid_installments>0;
 const mixed=current.some(x=>x.monthly_amount===null);
 const open=()=> {
  const initial=current.map(r=>({...r}));
  const markup='<p class="muted">Tentukan nominal cicilan per rentang tahun. Contoh: tahun 1–3 Rp5.000.000, tahun 4–5 Rp6.000.000, tahun 6–10 Rp7.000.000. Tahun tidak boleh bertumpuk atau terlewat.</p>'+
   '<div class="kpr-ranges-editor" data-range-rows></div>'+
   '<button type="button" class="kpr-add-range" data-add-range>+ Tambah rentang tahun</button>'+
   '<small class="muted">Nominal tahun pertama mengikuti cicilan awal. Semua tahun hingga akhir tenor harus terisi.</small>';
  const d=dialog("Atur cicilan per rentang tahun · "+mortgage.name,markup,async()=>{
   const ranges=[...d.querySelectorAll(".kpr-year-row")].map(r=>({
    start_year:Number(r.querySelector("[data-start]").value),
    end_year:Number(r.querySelector("[data-end]").value),
    monthly_amount:money(r.querySelector("[data-nominal]").value)
   })).sort((a,b)=>a.start_year-b.start_year);
   if(ranges.some((r,i)=>!Number.isInteger(r.start_year)||!Number.isInteger(r.end_year)||r.end_year<r.start_year||!Number.isSafeInteger(r.monthly_amount)||r.monthly_amount<=0||
    r.start_year!==(i===0?1:ranges[i-1].end_year+1))||
    ranges.at(-1)?.end_year!==yearCount||ranges[0].monthly_amount!==mortgage.installment_amount)
    throw Error("Rentang harus berurutan dari tahun 1 sampai tahun "+yearCount+" tanpa tumpang tindih. Nominal tahun pertama harus tetap "+rp(mortgage.installment_amount)+".");
   return api("mortgage-rate-years","POST",{obligation_id:mortgage.id,ranges});
  });
  const area=d.querySelector("[data-range-rows]");
  const addRow=(item,first=false)=>{
   const row=document.createElement("div");
   row.className="kpr-year-row";
   row.innerHTML='<label>Dari tahun<input data-start type="number" min="1" max="'+yearCount+'" required value="'+esc(item.start_year)+'"></label>'+
    '<label>Sampai tahun<input data-end type="number" min="1" max="'+yearCount+'" required value="'+esc(item.end_year)+'"></label>'+
    '<label>Nominal per bulan (Rp)<input data-nominal type="text" inputmode="numeric" required value="'+esc(item.monthly_amount?.toLocaleString("id-ID")||"")+'"></label>'+
    '<button type="button" class="kpr-remove-range" aria-label="Hapus rentang">×</button>';
   row.querySelector(".kpr-remove-range").onclick=()=>row.remove();
   area.append(row);
  };
  initial.forEach(x=>addRow(x));
  d.querySelector("[data-add-range]").onclick=()=>{
   const last=area.lastElementChild,from=last?Number(last.querySelector("[data-end]").value)+1:1;
   addRow({start_year:Math.min(from,yearCount),end_year:yearCount,monthly_amount:mortgage.installment_amount});
  };
 };
 if(locked)return '<p class="muted">Sebagian cicilan sudah dibayar. Jadwal historis dikunci; perubahan berikutnya tetap dapat dilakukan melalui tombol perubahan cicilan.</p>';
 if(mixed)return '<p class="muted">Ada perubahan nominal di tengah tahun. Gunakan pengaturan per cicilan agar rincian bulan tetap akurat.</p>';
 return action("kpr-year-ranges-"+mortgage.id,"Atur rentang tahun",open);
}


export function historicalEligible(rows,asOf){
 return rows.filter(x=>!x.historical&&x.period&&x.period<=asOf.slice(0,7)&&x.remaining>0);
}
function mortgageHistoryControls({mortgage,model,action,dialog,api,rp,esc}){
 const today=new Date().toISOString().slice(0,10);
 const eligible=historicalEligible(model.rows,today);
 if(!mortgage.start_date)return '<p class="muted">Tanggal mulai KPR belum tersedia; histori pembayaran tidak dapat dimasukkan sebelum tanggal mulai ditentukan.</p>';
 if(!eligible.length)return '<p class="muted">Tidak ada cicilan terdahulu yang perlu diinput.</p>';
 const options=eligible.map(x=>'<option value="'+x.installment_no+'">Cicilan ke-'+x.installment_no+' · '+esc(x.period)+' · sisa '+rp(x.remaining)+'</option>').join("");
 const byNumber=n=>model.rows.find(r=>r.installment_no===Number(n));
 const single=action("kpr-hist-single-"+mortgage.id,"Input pembayaran terdahulu",()=>{
  const markup='<p class="muted">Gunakan tanggal pembayaran yang sebenarnya. Nominal dan status KPR akan otomatis berubah; pencatatan ini tidak perlu diulang di Rencana Bulanan.</p>'+
   '<label>Nomor cicilan<select name="installment_no" required>'+options+'</select></label>'+
   '<label>Nominal dibayar<input name="amount" type="text" data-amount required inputmode="numeric"></label>'+
   '<label>Tanggal pembayaran aktual<input name="transaction_date" type="date" required min="'+esc(mortgage.start_date)+'" max="'+today+'"></label>';
  const d=dialog("Catat pembayaran historis · "+mortgage.name,markup,async v=>{
   const row=byNumber(v.installment_no),amount=money(v.amount);
   if(!row||amount<=0||amount>row.remaining||!Number.isSafeInteger(amount))throw Error("Nominal harus positif dan tidak melebihi sisa cicilan.");
   if(v.transaction_date<mortgage.start_date||v.transaction_date>today)throw Error("Tanggal pembayaran tidak valid.");
   return api("obligation-payments","POST",{obligation_id:mortgage.id,installment_no:row.installment_no,amount,transaction_date:v.transaction_date,idempotency_key:d.dataset.requestId});
  });
  const picker=d.querySelector('[name="installment_no"]'),amount=d.querySelector('[name="amount"]');
  const update=()=>{const row=byNumber(picker.value);amount.value=row?.remaining?.toLocaleString("id-ID")||"";amount.dispatchEvent(new Event("input",{bubbles:true}));};
  picker.onchange=update;update();
 });
 const bulk=action("kpr-hist-bulk-"+mortgage.id,"Input beberapa cicilan",()=>{
  const available=eligible.filter(x=>x.paid===0&&!x.historical);
  if(!available.length)throw Error("Tidak ada cicilan kosong untuk impor sekaligus.");
  const candidates=available.slice(0,24);
  const markup='<p class="muted">Pilih hingga 24 cicilan yang belum pernah dicatat. Periksa nominal dan tanggal pembayaran terhadap catatan bank Anda. Tanggal di bawah adalah perkiraan tanggal jatuh tempo, bukan bukti pembayaran aktual.</p>'+
   '<div class="kpr-import-lines" data-import-lines></div>'+
   '<label class="kpr-import-verify"><input type="checkbox" name="verified" required> Saya sudah memeriksa tanggal dan nominal seluruh pembayaran dengan catatan KPR.</label>';
  const d=dialog("Impor histori KPR · "+mortgage.name,markup,async v=>{
   if(v.verified!=="on")throw Error("Konfirmasi kesesuaian histori terlebih dahulu.");
   const rows=[...d.querySelectorAll(".kpr-import-line")].filter(el=>el.querySelector("[data-checked]").checked).map(el=>{
    const num=Number(el.dataset.installment),r=byNumber(num);
    return {installment_no:num,amount:money(el.querySelector("[data-value]").value),transaction_date:el.querySelector("[data-paid-date]").value,maximum:r?.remaining};
   });
   if(!rows.length)throw Error("Pilih minimal satu cicilan.");
   if(rows.some(r=>!Number.isSafeInteger(r.amount)||r.amount<=0||r.amount>r.maximum||!r.transaction_date||
     r.transaction_date<mortgage.start_date||r.transaction_date>today))throw Error("Periksa nominal dan tanggal pembayaran seluruh cicilan terpilih.");
   return api("mortgage-history","POST",{obligation_id:mortgage.id,rows:rows.map(({installment_no,amount,transaction_date})=>({installment_no,amount,transaction_date}))});
  });
  const container=d.querySelector("[data-import-lines]");
  candidates.forEach(row=>{
   const day=Number(mortgage.start_date.slice(8))||1;
   const lastDay=new Date(Number(row.period.slice(0,4)),Number(row.period.slice(5)),0).getDate();
   const date=row.period+"-"+pad(Math.min(day,lastDay));
   const wrapper=document.createElement("div");wrapper.className="kpr-import-line";wrapper.dataset.installment=String(row.installment_no);
   wrapper.innerHTML='<label class="kpr-import-title"><input type="checkbox" data-checked checked> Cicilan ke-'+row.installment_no+' · '+esc(row.period)+'</label>'+
    '<label>Nominal dibayar (Rp)<input data-value data-amount required inputmode="numeric" value="'+row.remaining.toLocaleString("id-ID")+'"></label>'+
    '<label>Tanggal bayar<input data-paid-date type="date" required min="'+esc(mortgage.start_date)+'" max="'+today+'" value="'+date+'"></label>';
   container.append(wrapper);
   wrapper.querySelector("[data-checked]").onchange=e=>{
    wrapper.querySelectorAll("[data-value],[data-paid-date]").forEach(input=>input.disabled=!e.target.checked);
   };
  });
  d.querySelector("[data-import-lines]").insertAdjacentHTML("afterend",
   available.length>24?'<p class="muted">Ditampilkan 24 cicilan pertama. Setelah disimpan, buka lagi untuk 24 cicilan berikutnya.</p>':"");
 });
 return '<div class="kpr-history-actions">'+single+bulk+'</div>';
}

const defaultDate=p=>p+"-01";
export function renderMortgagePage({schedule,period,action,dialog,api,rp,esc,panel,categories=[],accounts=[]}){
 const mortgages=schedule.mortgages||[];
 if(!mortgages.length)return panel("Mulai KPR",
  '<div class="kpr-empty"><p>Masukkan tanggal mulai, tenor, dan cicilan awal. Setelah itu jadwal otomatis terbentuk. Kamu juga bisa bayar langsung dari halaman KPR.</p>'+
  action("kpr-create","Tambah KPR",()=>dialog("Tambah jadwal KPR",
   '<label>Nama KPR<input name="name" required maxlength="120" placeholder="Contoh: Rumah utama"></label>'+
   '<label>Mulai cicilan<input name="start_date" type="date" required value="'+defaultDate(period)+'"></label>'+
   '<label>Tenor (bulan)<input name="tenor" type="number" min="1" max="600" required value="120"></label>'+
   '<label>Cicilan bulanan awal (Rp)<input name="monthly_amount" type="text" data-amount required inputmode="numeric" placeholder="6.069.884"></label>',
   v=>api("mortgage-schedule","POST",{name:v.name,start_date:v.start_date,tenor:Number(v.tenor),monthly_amount:money(v.monthly_amount)})))+'</div>');
 const cards=mortgages.map(m=>{
  const model=mortgageModel(schedule,m,period),current=model.current;
  const finished=model.rows.filter(x=>x.status==="PAID").length;
  const next=model.rows.find(x=>x.remaining>0);
  const summary='<section class="kpr-hero"><small>'+esc(m.name)+' · Sisa kewajiban terjadwal</small><strong class="kpr-big">'+rp(model.remaining)+'</strong>'+
  '<div class="kpr-progress" role="progressbar" aria-label="Persentase kewajiban terbayar" aria-valuenow="'+Math.round(model.percentage)+'" aria-valuemin="0" aria-valuemax="100"><i style="width:'+Math.min(100,model.percentage)+'%"></i></div>'+
  '<div class="kpr-progress-label"><span>'+model.percentage.toLocaleString("id-ID",{maximumFractionDigits:1})+'% terbayar</span><span>'+finished+' / '+m.tenor+' cicilan lunas</span></div>'+
  '<div class="kpr-totals"><div><small>Total terjadwal</small><strong>'+rp(model.total)+'</strong></div><div><small>Sudah dibayar</small><strong>'+rp(model.paid)+'</strong></div></div></section>';
  const currentCard='<section class="kpr-highlights"><div><small>Cicilan periode dipilih</small><strong>'+(current?rp(current.amount):"—")+'</strong><span>'+(current?current.status==="PAID"?"Lunas":current.status==="PARTIAL"?"Dibayar sebagian":"Belum dibayar":"Di luar jadwal KPR")+'</span></div><div><small>Angsuran berikutnya</small><strong>'+(next?rp(next.remaining):"Lunas")+'</strong><span>'+(next?"Ke-"+next.installment_no+(next.period?" · "+next.period:""):"Semua cicilan selesai")+'</span></div></section>';
  const futureIndex=next?.installment_no||m.tenor+1;
  const change=action("kpr-rate-"+m.id,"Ubah cicilan berikutnya",()=>dialog("Perubahan cicilan · "+m.name,
   '<p class="muted">Berlaku mulai nomor cicilan yang dipilih. Cicilan yang sudah dibayar tidak boleh diubah.</p>'+
   '<label>Mulai cicilan ke<input name="start_installment" type="number" min="2" max="'+m.tenor+'" required value="'+Math.max(2,Math.min(m.tenor,futureIndex))+'"></label>'+
   '<label>Nominal cicilan baru<input name="monthly_amount" data-amount type="text" required value="'+(next?.amount||m.installment_amount)+'"></label>',
   v=>api("mortgage-rates","POST",{obligation_id:m.id,start_installment:Number(v.start_installment),monthly_amount:money(v.monthly_amount)})));
  const choices=categories.filter(c=>c.active&&c.kind==="OBLIGATION"&&c.parent_id);
  const preferred=choices.find(c=>/kpr/i.test(c.name))||choices.find(c=>/cicilan/i.test(c.name));
  const unpaid=model.rows.filter(x=>x.remaining>0&&!x.historical);
  const pay=unpaid.length&&m.status==="ACTIVE"
   ?action("kpr-pay-"+m.id,"Bayar",()=>{
    if(!choices.length)throw Error("Buat subkategori KPR aktif di Master Kategori terlebih dahulu.");
    const chosen=unpaid[0];
    const dueDate=x=>x.period?x.period+"-"+pad(Number(m.start_date.slice(8))||10):period+"-10";
    const destinationAccounts=accounts.filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind));
    if(!destinationAccounts.length)throw Error("Tambahkan rekening tujuan di Master Rekening terlebih dahulu.");
    const options=unpaid.map(x=>'<option value="'+x.installment_no+'">Cicilan ke-'+x.installment_no+' · '+(x.period||"—")+' · Sisa '+rp(x.remaining)+'</option>').join("");
    const cats=choices.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join("");
    const banks=destinationAccounts.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+(a.account_number?' · '+esc(a.account_number):' · nomor belum diisi')+'</option>').join("");
    const markup='<p class="muted">Pilih cicilan, rekening tujuan, dan tanggal bayar. Rencana Bulanan otomatis mengikuti bulan yang kamu pilih.</p>'+
     '<label>Cicilan<select name="installment_no" required>'+options+'</select></label>'+
     '<label>Subkategori perencanaan<select name="category_id" required>'+cats+'</select></label>'+
     '<label>Rekening tujuan<select name="account_id" required>'+banks+'</select></label>'+
     '<small class="muted" data-account-hint></small>'+
     '<label>Nominal dibayar (Rp)<input name="amount" data-amount type="text" required inputmode="numeric" value="'+chosen.remaining.toLocaleString("id-ID")+'"></label>'+
     '<label>Tanggal pembayaran<input name="transaction_date" type="date" required min="'+esc(m.start_date)+'" value="'+dueDate(chosen)+'"></label>'+
     '<p class="muted">Boleh memilih tanggal bulan depan. Rekening otomatis masuk ke Distribusi Dana; konfirmasi transfer bank tetap terpisah.</p>';
    const d=dialog("Bayar cicilan KPR · "+m.name,markup,async v=>{
     const row=model.rows.find(x=>x.installment_no===Number(v.installment_no)),amount=money(v.amount);
     if(!row||!Number.isSafeInteger(amount)||amount<=0||amount>row.remaining)throw Error("Nominal pembayaran melebihi sisa cicilan.");
     if(!v.transaction_date||v.transaction_date<m.start_date)throw Error("Tanggal pembayaran tidak valid.");
     return api("mortgage-pay","POST",{obligation_id:m.id,installment_no:row.installment_no,category_id:v.category_id,account_id:v.account_id,transaction_date:v.transaction_date,amount,idempotency_key:d.dataset.requestId});
    });
    if(preferred)d.querySelector('[name="category_id"]').value=preferred.id;
    const accountSelect=d.querySelector('[name="account_id"]'),accountHint=d.querySelector("[data-account-hint]");
    const refreshAccount=()=>{
     const account=destinationAccounts.find(a=>a.id===accountSelect.value);
     accountHint.textContent=account?.account_number?"Nomor rekening tujuan: "+account.account_number:"Nomor rekening belum diisi. Isi lewat Master Rekening ya.";
    };
    accountSelect.onchange=refreshAccount;refreshAccount();
    const number=d.querySelector('[name="installment_no"]'),amount=d.querySelector('[name="amount"]'),paymentDate=d.querySelector('[name="transaction_date"]');
    number.onchange=()=>{
     const row=model.rows.find(x=>x.installment_no===Number(number.value));
     amount.value=row?.remaining.toLocaleString("id-ID")||"0";
     amount.dispatchEvent(new Event("input",{bubbles:true}));
     if(row?.period)paymentDate.value=dueDate(row);
    };
   })
   :"";
  const paymentAction=pay?'<div class="kpr-direct-pay">'+pay+'<div class="kpr-payment-note kpr-compact-note"><span class="kpr-circle">✓</span><div><strong>Praktis, kan?</strong><p>Setelah kamu bayar di sini, datanya otomatis masuk ke Perencanaan sesuai bulan pembayaran, lho! Rekening tujuan juga ikut terisi.</p></div></div></div>':"";
  const rates=(schedule.rates||[]).filter(r=>r.obligation_id===m.id);
  const years=mortgageYearRanges(model);
  const yearEditor=yearRangesEditor({mortgage:m,model,action,dialog,api,rp,esc});
  const rangeRows=years.map(r=>'<div class="kpr-range-line"><span>Tahun '+r.start_year+(r.end_year===r.start_year?"":"–"+r.end_year)+'</span><strong>'+(r.monthly_amount===null?"Bervariasi":rp(r.monthly_amount)+"/bulan")+'</strong></div>').join("");
  const configuration='<section class="panel kpr-config"><h2>Pengaturan Cicilan</h2><div class="split"><span>Mulai cicilan</span><strong>'+esc(m.start_date||"Belum diisi")+'</strong></div>'+
   '<div class="split"><span>Tenor</span><strong>'+m.tenor+' bulan</strong></div>'+
   '<div class="split"><span>Cicilan awal</span><strong>'+rp(m.installment_amount)+'</strong></div>'+
   '<div class="kpr-range-list"><h3>Cicilan berdasarkan rentang tahun</h3>'+rangeRows+'</div>'+yearEditor+
   '<small>'+rates.length+' perubahan nominal tersimpan. Nominal lama tetap berlaku untuk cicilan sebelumnya.</small>'+
   (m.status==="ACTIVE"&&m.tenor>=2?change:"")+'</section>';
  const groups=[];for(let i=0;i<model.rows.length;i+=12)groups.push(model.rows.slice(i,i+12));
  const currentNumber=current?.installment_no??next?.installment_no??1;
  const activeGroup=Math.floor((currentNumber-1)/12);
  const scheduleHtml='<section class="panel kpr-schedule"><h2>Jadwal Cicilan</h2><p class="muted">Pilih tahun cicilan untuk melihat rincian bulanan dan status dari Rencana Pembayaran.</p>'+
    groups.map((group,j)=>'<details '+(j===activeGroup?'open':'')+'><summary><span>Tahun ke-'+(j+1)+'</span><strong>'+rp(group.reduce((n,x)=>n+x.amount,0))+'</strong></summary>'+
     group.map(x=>'<div class="kpr-schedule-line"><div><strong>Cicilan ke-'+x.installment_no+'</strong><small>'+esc(x.period||"Tanggal mulai belum tersedia")+'</small></div><div><strong>'+rp(x.amount)+'</strong><small class="'+(x.status==="PAID"?"kpr-paid":"")+'">'+(x.status==="PAID"?"Lunas":x.status==="PARTIAL"?"Sebagian "+rp(x.paid):"Belum dibayar")+'</small></div></div>').join("")+'</details>').join("")+'</section>';
  const paymentNote='<details class="panel kpr-old-input"><summary>Input cicilan terdahulu (opsional)</summary><p class="muted">Kalau ada cicilan lama yang belum tercatat, kamu bisa melengkapinya di sini.</p>'+mortgageHistoryControls({mortgage:m,model,action,dialog,api,rp,esc})+'</details>';
  return summary+currentCard+paymentAction+configuration+scheduleHtml+paymentNote;
 }).join("");
 return cards;
}
export function renderMortgagePlanning({schedule,period,plan,action,dialog,api,rp,esc,panel}){
 const mortgages=schedule.mortgages||[];
 if(!mortgages.length)return "";
 const rows=mortgages.map(m=>{
  const model=mortgageModel(schedule,m,period),row=model.current;
  if(!row)return "";
  const balance=row.remaining;
  const status=row.status==="PAID"?"Sudah dibayar":row.status==="PARTIAL"?"Dibayar sebagian":"Belum dibayar";
  const button=plan&&plan.status!=="CLOSED"&&m.status==="ACTIVE"&&balance>0?
   action("kpr-plan-pay-"+m.id,"Konfirmasi pembayaran",()=> {
    const d=dialog("Pembayaran KPR · "+m.name,
      '<p>Cicilan ke-'+row.installment_no+' ('+esc(period)+') · Tagihan '+rp(row.amount)+' · Sudah dibayar '+rp(row.paid)+'</p>'+
      '<label>Nominal dibayar<input name="amount" type="text" data-amount required value="'+balance+'"></label>'+
      '<label>Tanggal bayar<input name="transaction_date" type="date" required value="'+defaultDate(period)+'"></label>'+
      '<p class="muted">Hanya konfirmasi jika cicilan benar-benar sudah dibayar. Data langsung memperbarui menu KPR.</p>',
      v=>api("obligation-payments","POST",{obligation_id:m.id,installment_no:row.installment_no,amount:money(v.amount),transaction_date:(v.transaction_date.slice(0,7)===period?v.transaction_date:(()=>{throw Error("Tanggal pembayaran harus berada dalam periode yang dipilih.");})()),idempotency_key:d.dataset.requestId}));
   }):"";
  return '<div class="kpr-plan-row"><div><strong>'+esc(m.name)+' · Cicilan ke-'+row.installment_no+'</strong><small>'+status+' · Angsuran '+rp(row.amount)+'</small><small>Sisa pembayaran '+rp(balance)+'</small></div>'+button+'</div>';
 }).filter(Boolean).join("");
 return rows?panel("Rencana Pembayaran KPR",'<p class="muted">Pembayaran dicatat di sini, tidak perlu menginput lagi di menu KPR. Anggaran dan distribusi rekening tetap terpisah dari konfirmasi pembayaran.</p>'+rows):"";
}
