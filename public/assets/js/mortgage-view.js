import {paymentCategoryAllowed,dedicatedPaymentCategory} from './payment-category.js?v=20261231-payment-source';
import {displayDate} from "./ui-standard.js?v=20261130-ui-v1";
// Shared KPR schedule. Regular payments use mortgage-pay to link monthly planning and distribution.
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
 if(!mortgage.start_date)return '<p class="muted">Tanggal mulai KPR belum tersedia; riwayat pembayaran tidak dapat dimasukkan sebelum tanggal mulai ditentukan.</p>';
 if(!eligible.length)return '<p class="muted">Tidak ada cicilan terdahulu yang perlu diinput.</p>';
 const options=eligible.map(x=>'<option value="'+x.installment_no+'">Cicilan ke-'+x.installment_no+' · '+esc(x.period)+' · sisa '+rp(x.remaining)+'</option>').join("");
 const byNumber=n=>model.rows.find(r=>r.installment_no===Number(n));
 const single=action("kpr-hist-single-"+mortgage.id,"Catat pembayaran terdahulu",()=>{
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
 const bulk=action("kpr-hist-bulk-"+mortgage.id,"Catat beberapa cicilan",()=>{
  const available=eligible.filter(x=>x.paid===0&&!x.historical);
  if(!available.length)throw Error("Tidak ada cicilan kosong untuk impor sekaligus.");
  const candidates=available.slice(0,24);
  const markup='<p class="muted">Pilih hingga 24 cicilan yang belum pernah dicatat. Periksa nominal dan tanggal pembayaran terhadap catatan bank kamu. Tanggal di bawah adalah perkiraan tanggal jatuh tempo, bukan bukti pembayaran aktual.</p>'+
   '<div class="kpr-import-lines" data-import-lines></div>'+
   '<label class="kpr-import-verify"><input type="checkbox" name="verified" required> Saya sudah memeriksa tanggal dan nominal seluruh pembayaran dengan catatan KPR.</label>';
  const d=dialog("Impor riwayat KPR · "+mortgage.name,markup,async v=>{
   if(v.verified!=="on")throw Error("Konfirmasi kesesuaian riwayat terlebih dahulu.");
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
const monthLabel=p=>p?new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(p+"-01T00:00:00Z")):"—";
const dateLabel=d=>displayDate(d);
function dueDateFor(p,start){const [y,m]=p.split("-").map(Number);const last=new Date(Date.UTC(y,m,0)).getUTCDate();return p+"-"+pad(Math.min(last,Math.max(1,Number(start?.slice(8,10))||10)));}
export function renderMortgagePage({schedule,period,action,dialog,api,rp,esc,panel,categories=[],accounts=[],icon=()=>"",moneyView=rp,eye=()=>""}){
 const mortgages=schedule.mortgages||[];
 const create=action("kpr-create","Tambah KPR",()=>dialog("Tambah jadwal KPR",
   '<label>Nama KPR<input name="name" required maxlength="120" placeholder="Contoh: Rumah utama"></label>'+
   '<label>Mulai cicilan<input name="start_date" type="date" required value="'+defaultDate(period)+'"></label>'+
   '<label>Tenor (bulan)<input name="tenor" type="number" min="1" max="600" required value="120"></label>'+
   '<label>Cicilan bulanan awal (Rp)<input name="monthly_amount" type="text" data-amount required inputmode="numeric" placeholder="6.069.884"></label>',
   v=>api("mortgage-schedule","POST",{name:v.name,start_date:v.start_date,tenor:Number(v.tenor),monthly_amount:money(v.monthly_amount)})));
 if(!mortgages.length)return panel("Mulai KPR",'<div class="kpr-empty"><p>Masukkan tanggal mulai, tenor, dan cicilan awal. Jadwal otomatis terbentuk.</p>'+create+'</div>');
 const cards=mortgages.map(m=>{
  const model=mortgageModel(schedule,m,period),asOf=mortgageModel({...schedule,payments:schedule.periodPayments??schedule.payments},m,period),current=asOf.current;
  const finished=asOf.rows.filter(x=>x.status==="PAID").length;
  const next=model.rows.find(x=>x.remaining>0),nextAsOf=asOf.rows.find(x=>x.remaining>0);
  const summary='<section class="kpr-hero"><div class="split"><small>'+esc(m.name)+' · Sisa kewajiban terjadwal per periode</small>'+eye()+'</div><strong class="kpr-big">'+moneyView(m.start_date?.slice(0,7)>period?0:asOf.remaining)+'</strong>'+
  '<div class="kpr-progress" role="progressbar" aria-label="Persentase kewajiban terbayar" aria-valuenow="'+Math.round(asOf.percentage)+'" aria-valuemin="0" aria-valuemax="100"><i style="width:'+Math.min(100,asOf.percentage)+'%"></i></div>'+
  '<div class="kpr-progress-label"><span>'+asOf.percentage.toLocaleString("id-ID",{maximumFractionDigits:1})+'% terbayar</span><span>'+finished+' / '+m.tenor+' cicilan lunas</span></div>'+
  '<div class="kpr-totals"><div><small>Total terjadwal</small><strong>'+moneyView(model.total)+'</strong></div><div><small>Sudah dibayar</small><strong>'+moneyView(asOf.paid)+'</strong></div></div></section>';
  const currentCard='<section class="kpr-highlights"><div><small>Cicilan periode dipilih</small><strong>'+(current?moneyView(current.amount):"—")+'</strong><span>'+(current?current.status==="PAID"?"Lunas":current.status==="PARTIAL"?"Dibayar sebagian":"Belum dibayar":"Di luar jadwal KPR")+'</span></div><div><small>Cicilan berikutnya</small><strong>'+(nextAsOf?moneyView(nextAsOf.remaining):"Lunas")+'</strong><span>'+(nextAsOf?"Ke-"+nextAsOf.installment_no+(nextAsOf.period?" · "+monthLabel(nextAsOf.period):""):"Semua cicilan selesai")+'</span></div></section>';
  const futureIndex=next?.installment_no||m.tenor+1;
  const change=action("kpr-rate-"+m.id,"Ubah cicilan berikutnya",()=>dialog("Perubahan cicilan · "+m.name,
   '<p class="muted">Berlaku mulai nomor cicilan yang dipilih. Cicilan yang sudah dibayar tidak boleh diubah.</p>'+
   '<label>Mulai cicilan ke<input name="start_installment" type="number" min="2" max="'+m.tenor+'" required value="'+Math.max(2,Math.min(m.tenor,futureIndex))+'"></label>'+
   '<label>Nominal cicilan baru<input name="monthly_amount" data-amount type="text" required value="'+(next?.amount||m.installment_amount)+'"></label>',
   v=>api("mortgage-rates","POST",{obligation_id:m.id,start_installment:Number(v.start_installment),monthly_amount:money(v.monthly_amount)})));
  const choices=categories.filter(c=>c.active&&c.kind==="OBLIGATION"&&c.parent_id&&paymentCategoryAllowed(c.name,"KPR"));
  const preferred=choices.find(c=>dedicatedPaymentCategory(c.name,"KPR"))||choices.find(c=>/cicilan/i.test(c.name));
  const unpaid=model.rows.filter(x=>x.remaining>0&&!x.historical);
  const pay=unpaid.length&&m.status==="ACTIVE"
   ?action("kpr-pay-"+m.id,"Bayar cicilan",()=>{
    if(!choices.length)throw Error("Buat subkategori KPR aktif di Master Kategori terlebih dahulu.");
    const chosen=unpaid.find(x=>x.period===period)||unpaid[0];
    const dueDate=x=>dueDateFor(x.period||period,m.start_date);
    const destinationAccounts=accounts.filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind));
    if(!destinationAccounts.length)throw Error("Tambahkan rekening tujuan di Master Rekening terlebih dahulu.");
    const options=unpaid.map(x=>'<option value="'+x.installment_no+'">Cicilan ke-'+x.installment_no+' · '+monthLabel(x.period)+' · Sisa '+rp(x.remaining)+'</option>').join("");
    const cats=choices.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join("");
    const banks=destinationAccounts.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+(a.account_number?' · '+esc(a.account_number):' · nomor belum diisi')+'</option>').join("");
    const markup='<p class="muted">Pilih cicilan, bank, dan tanggal bayar. Rencana Bulanan otomatis mengikuti bulan yang kamu pilih.</p>'+
     '<label>Cicilan<select name="installment_no" required>'+options+'</select></label>'+
     '<label>Subkategori perencanaan<select name="category_id" required>'+cats+'</select></label>'+
     '<label>Bank<select name="account_id" required>'+banks+'</select></label>'+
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
    d.classList.add("kpr-payment-dialog");
    d.querySelector('[name="installment_no"]').value=String(chosen.installment_no);
    if(preferred)d.querySelector('[name="category_id"]').value=preferred.id;
    const accountSelect=d.querySelector('[name="account_id"]'),accountHint=d.querySelector("[data-account-hint]");
    const refreshAccount=()=>{
     const account=destinationAccounts.find(a=>a.id===accountSelect.value);
     accountHint.textContent=account?.account_number?"Nomor rekening bank: "+account.account_number:"Nomor rekening belum diisi. Isi lewat Master Rekening ya.";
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
  const paymentAction=pay?'<div class="kpr-direct-pay">'+pay+'<div class="kpr-payment-note kpr-compact-note"><span class="kpr-circle">✓</span><div><p>Pembayaranmu otomatis masuk ke Rencana Bulanan sesuai tanggal bayar, lho! Bank pilihanmu juga ikut tercatat.</p></div></div></div>':"";
  const rates=(schedule.rates||[]).filter(r=>r.obligation_id===m.id);
  const years=mortgageYearRanges(model);
  const yearEditor=yearRangesEditor({mortgage:m,model,action,dialog,api,rp,esc});
  const rangeRows=years.map(r=>'<div class="kpr-range-line"><span>Tahun '+r.start_year+(r.end_year===r.start_year?"":"–"+r.end_year)+'</span><strong>'+(r.monthly_amount===null?"Bervariasi":rp(r.monthly_amount)+"/bulan")+'</strong></div>').join("");
  const configuration='<section class="panel kpr-config"><h2>Pengaturan cicilan</h2><div class="split"><span>Mulai cicilan</span><strong>'+esc(dateLabel(m.start_date))+'</strong></div>'+
   '<div class="split"><span>Tenor</span><strong>'+m.tenor+' bulan</strong></div>'+
   '<div class="split"><span>Cicilan awal</span><strong>'+rp(m.installment_amount)+'</strong></div>'+
   '<div class="kpr-range-list"><h3>Cicilan berdasarkan rentang tahun</h3>'+rangeRows+'</div>'+yearEditor+
   '<small>'+rates.length+' perubahan nominal tersimpan. Nominal lama tetap berlaku untuk cicilan sebelumnya.</small>'+
   (m.status==="ACTIVE"&&m.tenor>=2?change:"")+'</section>';
  const groups=[];for(let i=0;i<asOf.rows.length;i+=12)groups.push(asOf.rows.slice(i,i+12));
  const activeGroup=current?Math.floor((current.installment_no-1)/12):-1;
  const scheduleHtml='<section class="panel kpr-schedule"><h2>Jadwal cicilan</h2><p class="muted">Pilih tahun untuk melihat rincian angsuran.</p>'+
    groups.map((group,j)=>'<details '+(j===activeGroup?'open':'')+'><summary><div class="kpr-year-title"><strong>Tahun ke-'+(j+1)+'</strong><small>'+group.filter(x=>x.status==="PAID").length+'/'+group.length+' lunas</small></div><strong class="kpr-year-total">'+moneyView(group.reduce((n,x)=>n+x.amount,0))+'</strong><span class="kpr-year-chevron" aria-hidden="true">›</span></summary>'+
     group.map(x=>'<div class="kpr-schedule-line '+(x.period===period?'kpr-current-row':'')+'"><div><strong>Cicilan ke-'+x.installment_no+'</strong><small>'+esc(monthLabel(x.period))+'</small></div><div><strong>'+moneyView(x.amount)+'</strong><small class="'+(x.status==="PAID"?"kpr-paid":x.status==="PARTIAL"?"kpr-partial":"")+'">'+(x.status==="PAID"?"Lunas":x.status==="PARTIAL"?"Dibayar sebagian · "+moneyView(x.paid):"Belum dibayar")+'</small></div></div>').join("")+'</details>').join("")+'</section>';
  const settings='<div class="kpr-card-tools"><strong>'+esc(m.name)+'</strong><button type="button" data-kpr-settings-open class="kpr-settings-trigger" aria-label="Pengaturan '+esc(m.name)+'">'+icon("settings")+' Pengaturan</button></div><dialog class="fin-dialog kpr-settings-dialog"><div class="kpr-settings-heading"><h2>Pengaturan KPR</h2><button type="button" data-kpr-settings-close aria-label="Tutup pengaturan">'+icon("close")+'</button></div>'+configuration+'</dialog>';
  const periodPayments=(schedule.paymentRows||[]).filter(t=>t.obligation_id===m.id&&t.transaction_date.slice(0,7)===period);
  const history=periodPayments.length?'<section class="panel kpr-config"><h2>Pembayaran periode ini</h2>'+periodPayments.map(t=>'<div class="split"><div><strong>'+moneyView(t.amount)+'</strong><small> · Cicilan ke-'+t.installment_no+' · '+esc(dateLabel(t.transaction_date))+'</small></div>'+action("kpr-delete-"+t.id,"Hapus",()=>dialog("Hapus pembayaran KPR","<p>Batalkan pembayaran "+rp(t.amount)+"? Anggaran otomatis dan distribusi terkait akan disesuaikan jika tidak terkunci.</p>",()=>api("obligation-payments/"+t.id,"DELETE")))+'</div>').join("")+'</section>':"";
  return settings+summary+currentCard+paymentAction+history+scheduleHtml;
 }).join("");
 return '<div class="kpr-page-tools">'+create+'</div>'+cards;
}
