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
const defaultDate=p=>p+"-01";
export function renderMortgagePage({schedule,period,action,dialog,api,rp,esc,panel}){
 const mortgages=schedule.mortgages||[];
 if(!mortgages.length)return panel("Mulai KPR",
  '<div class="kpr-empty"><p>Masukkan tanggal mulai, tenor, dan cicilan awal. Setelah itu jadwal otomatis terbentuk. Pembayaran hanya dicatat dari Rencana Bulanan.</p>'+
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
   v=>api("mortgage-rates","POST",{obligation_id:m.id,start_installment:Number(v.start_installment),monthly_amount:Number(v.monthly_amount)})));
  const rates=(schedule.rates||[]).filter(r=>r.obligation_id===m.id);
  const configuration='<section class="panel kpr-config"><h2>Pengaturan Cicilan</h2><div class="split"><span>Mulai cicilan</span><strong>'+esc(m.start_date||"Belum diisi")+'</strong></div>'+
   '<div class="split"><span>Tenor</span><strong>'+m.tenor+' bulan</strong></div>'+
   '<div class="split"><span>Cicilan awal</span><strong>'+rp(m.installment_amount)+'</strong></div>'+
   '<small>'+rates.length+' perubahan nominal tersimpan. Nominal lama tetap berlaku untuk cicilan sebelumnya.</small>'+
   (m.status==="ACTIVE"&&m.tenor>=2?change:"")+'</section>';
  const groups=[];for(let i=0;i<model.rows.length;i+=12)groups.push(model.rows.slice(i,i+12));
  const currentNumber=current?.installment_no??next?.installment_no??1;
  const activeGroup=Math.floor((currentNumber-1)/12);
  const scheduleHtml='<section class="panel kpr-schedule"><h2>Jadwal Cicilan</h2><p class="muted">Pilih tahun cicilan untuk melihat rincian bulanan dan status dari Rencana Pembayaran.</p>'+
    groups.map((group,j)=>'<details '+(j===activeGroup?'open':'')+'><summary><span>Tahun ke-'+(j+1)+'</span><strong>'+rp(group.reduce((n,x)=>n+x.amount,0))+'</strong></summary>'+
     group.map(x=>'<div class="kpr-schedule-line"><div><strong>Cicilan ke-'+x.installment_no+'</strong><small>'+esc(x.period||"Tanggal mulai belum tersedia")+'</small></div><div><strong>'+rp(x.amount)+'</strong><small class="'+(x.status==="PAID"?"kpr-paid":"")+'">'+(x.status==="PAID"?"Lunas":x.status==="PARTIAL"?"Sebagian "+rp(x.paid):"Belum dibayar")+'</small></div></div>').join("")+'</details>').join("")+'</section>';
  const paymentNote=panel("Pembayaran KPR",
   '<div class="kpr-payment-note"><span class="kpr-circle">✓</span><div><strong>Terhubung ke Rencana Bulanan</strong><p>Pembayaran KPR dicatat satu kali melalui bagian Rencana Pembayaran KPR pada Rencana Bulanan. Menu ini otomatis menampilkan perubahan status dan sisa kewajiban.</p></div></div>');
  return summary+currentCard+configuration+scheduleHtml+paymentNote;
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
