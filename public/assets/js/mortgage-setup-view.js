const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=v=>Number(String(v??'').replace(/\./g,'').replace(',','.'));
const pad=n=>String(n).padStart(2,'0');
const dueDate=(start,index)=>{const [y,m,d]=start.split('-').map(Number),date=new Date(Date.UTC(y,m-1+index-1,1));return date.getUTCFullYear()+'-'+pad(date.getUTCMonth()+1)+'-'+pad(Math.min(d,new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()));};

const dateLabel=s=>s?s.split('-').reverse().join('.'): '—';
export function scheduleKey(start,amounts,count){return JSON.stringify([start,amounts,Number(count)]);}
export function openMortgageSetup({dialog,api,period,categories,rp,esc,calculator=()=>{}}){
 const d=dialog('Tambah KPR',
  '<div class="kpr-setup-steps" aria-label="Tahap pengisian"><span data-indicator="1">1. Identitas</span><span data-indicator="2">2. Cicilan</span><span data-indicator="3">3. Ringkasan</span></div>'+
  '<div class="kpr-setup-body">'+
  '<section data-page="1"><label>Nama KPR<input name="name" required maxlength="120" placeholder="Contoh: Rumah utama"></label>'+
  '<label>Kondisi KPR<select name="mode"><option value="NEW">KPR baru</option><option value="EXISTING">KPR sedang berjalan</option></select></label>'+
  '<div class="kpr-setup-pair"><label>Mulai cicilan<input name="start_date" type="date" required value="'+esc(period+'-01')+'"></label>'+
  '<label>Tenor (bulan)<input name="tenor" type="number" min="1" max="600" required value="120"></label></div></section>'+
  '<section data-page="2" hidden><label>Skema cicilan<select name="scheme"><option value="FIXED">Cicilan tetap</option><option value="STEP">Cicilan bertingkat</option></select></label>'+
  '<div data-fixed><label>Nominal per bulan (Rp)<input data-fixed-amount data-amount type="text" inputmode="numeric" placeholder="0" required></label></div>'+
  '<section data-step hidden><h3>Rentang cicilan</h3><div data-ranges></div><button type="button" class="kpr-add-range" data-add-range>+ Tambah rentang</button><small>Isi tahun 1 sampai akhir tenor secara berurutan.</small></section>'+
  '<div class="kpr-mini-summary"><small>Total cicilan terjadwal</small><strong data-total>—</strong></div><p data-range-error class="kpr-setup-error" role="status"></p></section>'+
  '<section data-page="3" hidden><section data-hist hidden><h3>Histori pembayaran</h3><small>Catat hanya pembayaran yang sudah dilakukan. Tidak membuat transfer baru.</small>'+
  '<label>Subkategori KPR<select name="category_id"><option value="">Pilih subkategori</option>'+categories.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('')+'</select></label>'+
  '<label>Histori sampai cicilan ke-<input data-count type="number" min="0" max="600" value="0"></label><small>Isi 0 jika tidak ada histori yang ingin dicatat.</small><button type="button" class="kpr-add-range" data-generate>Siapkan histori</button>'+
  '<p data-hist-msg class="muted" role="status"></p><div data-history></div><label class="kpr-import-verify" data-verify hidden><input name="history_verified" type="checkbox"><span>Saya sudah memeriksa tanggal dan nominal pembayaran aktual.</span></label></section>'+
  '<section class="kpr-setup-summary"><h3>Ringkasan jadwal</h3><div data-preview></div></section></section></div>',
  async v=>{
   const model=readSchedule();if(model.error)throw Error(model.error);
   if(!v.name?.trim())throw Error('Isi nama KPR.');
   if(v.mode==='EXISTING'&&(!validCount(model)||!isPrepared(model)))throw Error('Siapkan histori sesuai jadwal sebelum menyimpan.');
   const history=readHistory();
   if(history.some(x=>!Number.isSafeInteger(x.amount)||x.amount<=0||x.amount>model.amounts[x.installment_no-1]||!x.transaction_date||x.transaction_date<v.start_date||x.transaction_date>today()))throw Error('Periksa tanggal dan nominal pada histori terpilih.');
   if(history.length&&(!v.category_id||v.history_verified!=='on'))throw Error('Pilih subkategori dan konfirmasi histori pembayaran.');
   return api('mortgage-schedule','POST',{name:v.name.trim(),start_date:v.start_date,tenor:Number(v.tenor),ranges:model.ranges,history,category_id:v.category_id||null,history_verified:v.history_verified==='on',request_id:d.dataset.requestId});
  });
 d.classList.add('debt-form','kpr-setup-dialog');
 const q=s=>d.querySelector(s),form=q('form'),tenor=q('[name=tenor]'),scheme=q('[name=scheme]'),mode=q('[name=mode]'),start=q('[name=start_date]'),area=q('[data-ranges]'),fixed=q('[data-fixed-amount]'),hist=q('[data-history]'),count=q('[data-count]'),verify=q('[name=history_verified]'),msg=q('[data-hist-msg]'),save=q('button:not([type])'),actions=q('.actions');
 let generatedKey=null,page=1,countTouched=false;
 form.noValidate=true;
 const title=q('h2'),head=document.createElement('div'),close=document.createElement('button');head.className='kpr-setup-head';title.before(head);head.append(title);close.type='button';close.className='kpr-setup-close';close.setAttribute('aria-label','Batal');close.textContent='×';close.onclick=()=>d.close();head.append(close);
 const back=document.createElement('button'),next=document.createElement('button');
 back.type=next.type='button';back.textContent='Kembali';next.textContent='Lanjut';back.className='kpr-back';next.className='ui-confirm kpr-next';actions.prepend(back);actions.append(next);
 const years=()=>Math.ceil(Number(tenor.value)/12);
 function addRange(a,b,amount){
  const row=document.createElement('div');row.className='kpr-year-row';
  row.innerHTML='<div class="kpr-range-head"><strong>Rentang cicilan</strong><button class="kpr-remove-range" type="button" data-remove aria-label="Hapus rentang">×</button></div><label>Dari tahun<input data-start type="number" min="1" required value="'+esc(a)+'"></label><label>Sampai tahun<input data-end type="number" min="1" required value="'+esc(b)+'"></label><label class="kpr-range-amount">Nominal per bulan (Rp)<input data-nominal data-amount inputmode="numeric" type="text" required value="'+esc(amount||'')+'"></label>';
  row.querySelector('[data-remove]').onclick=()=>{row.remove();refresh();};area.append(row);calculator(row.querySelector('[data-nominal]'));
 }
 function readSchedule(){
  const n=Number(tenor.value),y=years();
  if(!Number.isInteger(n)||n<1||n>600||!start.value)return {error:'Isi tanggal mulai dan tenor 1–600 bulan.'};
  const ranges=scheme.value==='FIXED'?[{start_year:1,end_year:y,monthly_amount:money(fixed.value)}]:[...area.querySelectorAll('.kpr-year-row')].map(r=>({start_year:Number(r.querySelector('[data-start]').value),end_year:Number(r.querySelector('[data-end]').value),monthly_amount:money(r.querySelector('[data-nominal]').value)}));
  if(!ranges.length||ranges.some((r,i)=>!Number.isInteger(r.start_year)||!Number.isInteger(r.end_year)||r.start_year!==(i?ranges[i-1].end_year+1:1)||r.end_year<r.start_year||r.end_year>y||!Number.isSafeInteger(r.monthly_amount)||r.monthly_amount<=0)||ranges.at(-1).end_year!==y)return {error:'Isi rentang berurutan dari tahun 1 sampai '+y+' dengan nominal positif.'};
  const amounts=Array.from({length:n},(_,i)=>ranges.find(r=>r.start_year<=Math.floor(i/12)+1&&r.end_year>=Math.floor(i/12)+1).monthly_amount);
  const total=amounts.reduce((s,n)=>s+n,0);return Number.isSafeInteger(total)?{ranges,amounts,total}:{error:'Total terlalu besar.'};
 }
 function readHistory(){if(mode.value!=='EXISTING'||Number(count.value)===0)return [];return [...hist.querySelectorAll('[data-installment]')].filter(r=>r.querySelector('[data-checked]').checked).map(r=>({installment_no:Number(r.dataset.installment),transaction_date:r.querySelector('[data-date]').value,amount:money(r.querySelector('[data-paid]').value)}));}

 const validCount=model=>Number.isInteger(Number(count.value))&&count.value!==''&&Number(count.value)>=0&&Number(count.value)<=model.amounts.length;
 const key=model=>scheduleKey(start.value,model.amounts,count.value);
 const isPrepared=model=>validCount(model)&&(Number(count.value)===0||generatedKey===key(model));
 function refresh(){
  const model=readSchedule();q('[data-total]').textContent=model.error?'—':rp(model.total);q('[data-range-error]').textContent=model.error||'';
  const p=q('[data-preview]');
  if(model.error){p.textContent=model.error;return;}
  const prepared=isPrepared(model),showHistory=mode.value==='EXISTING';
  if(showHistory&&!prepared){verify.checked=false;msg.textContent=generatedKey?'Jadwal atau jumlah histori berubah. Siapkan ulang histori.':'Siapkan histori terlebih dahulu.';}
  else if(showHistory&&Number(count.value)===0)msg.textContent='';
  else if(showHistory)msg.textContent='Centang cicilan yang sudah dibayar. Ketuk Ubah jika tanggal atau nominal berbeda.';
  hist.hidden=showHistory&&(!prepared||Number(count.value)===0);
  q('[data-verify]').hidden=!showHistory||!prepared||Number(count.value)===0||!readHistory().length;
  const h=showHistory&&prepared&&Number(count.value)>0?readHistory():[],paid=h.reduce((n,r)=>n+(Number.isFinite(r.amount)?r.amount:0),0);
  p.innerHTML='<div class="kpr-total"><small>Total cicilan terjadwal</small><strong>'+rp(model.total)+'</strong></div><div class="kpr-summary-line"><span>Mulai cicilan</span><b>'+dateLabel(start.value)+'</b></div><div class="kpr-summary-line"><span>Terakhir</span><b>'+dateLabel(dueDate(start.value,model.amounts.length))+'</b></div><div class="kpr-summary-line"><span>Histori · '+h.length+' cicilan</span><b>'+rp(paid)+'</b></div><div class="kpr-summary-line kpr-balance"><span>Sisa terjadwal</span><b>'+rp(Math.max(0,model.total-paid))+'</b></div>';
 }
 function syncScheme(){
  const stepped=scheme.value==='STEP';q('[data-fixed]').hidden=stepped;fixed.disabled=stepped;q('[data-step]').hidden=!stepped;
  if(stepped&&!area.children.length)addRange(1,years(),fixed.value);
  area.querySelectorAll('input,button').forEach(e=>e.disabled=!stepped);refresh();
 }
 function syncMode(){
  const on=mode.value==='EXISTING';q('[data-hist]').hidden=!on;q('[name=category_id]').disabled=!on;count.disabled=!on;verify.disabled=!on;
  if(on&&!countTouched){const m=readSchedule();if(!m.error)count.value=m.amounts.filter((_,i)=>dueDate(start.value,i+1)<=today()).length;}
  refresh();
 }
 function go(target){
  page=target;d.querySelectorAll('[data-page]').forEach(p=>p.hidden=Number(p.dataset.page)!==page);
  d.querySelectorAll('[data-indicator]').forEach(p=>{const active=Number(p.dataset.indicator)===page;p.classList.toggle('active',active);p.classList.toggle('done',Number(p.dataset.indicator)<page);if(active)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current');});
  back.hidden=page===1;next.hidden=page===3;save.hidden=page!==3;q('[data-cancel]').hidden=page>1;
  q('[data-dialog-error]').textContent='';q('.kpr-setup-body').scrollTop=0;
  if(page===3)syncMode();
 }
 function advance(){
  if(page===1){if(!q('[name=name]').value.trim()||!start.value||!Number.isInteger(Number(tenor.value))||Number(tenor.value)<1||Number(tenor.value)>600){q('[data-dialog-error]').textContent='Isi nama, tanggal mulai, dan tenor 1–600 bulan.';return;}go(2);}
  else if(page===2){const m=readSchedule();if(m.error){q('[data-dialog-error]').textContent=m.error;return;}go(3);}
 }
 back.onclick=()=>go(page-1);next.onclick=advance;
 form.addEventListener('submit',e=>{if(page!==3){e.preventDefault();e.stopImmediatePropagation();advance();}},true);
 q('[data-add-range]').onclick=()=>{const last=area.lastElementChild,from=last?Number(last.querySelector('[data-end]').value)+1:1;if(!Number.isInteger(from)||from>years()){q('[data-range-error]').textContent='Kurangi tahun akhir rentang terakhir sebelum menambah rentang.';return;}addRange(from,years(),'');refresh();};
 const updateHistoryRow=row=>{const checked=row.querySelector('[data-checked]').checked;row.querySelectorAll('[data-date],[data-paid]').forEach(i=>i.disabled=!checked);row.querySelector('[data-history-amount]').textContent=rp(money(row.querySelector('[data-paid]').value)||0);row.querySelector('[data-history-date]').textContent=dateLabel(row.querySelector('[data-date]').value);};
 d.addEventListener('input',e=>{
  if(e.target===count){countTouched=true;verify.checked=false;refresh();}
  else if(e.target===tenor||e.target===start||e.target===fixed||area.contains(e.target))refresh();
  else if(hist.contains(e.target)){verify.checked=false;updateHistoryRow(e.target.closest('[data-installment]'));refresh();}
 });
 scheme.onchange=syncScheme;mode.onchange=syncMode;
 q('[data-generate]').onclick=()=>{
  const model=readSchedule();if(model.error){msg.textContent=model.error;return;}
  if(!validCount(model)){msg.textContent='Pilih jumlah histori 0 hingga '+model.amounts.length+' cicilan.';return;}
  const prior=new Map([...hist.querySelectorAll('[data-installment]')].map(r=>[Number(r.dataset.installment),{checked:r.querySelector('[data-checked]').checked,amount:r.querySelector('[data-paid]').value,date:r.querySelector('[data-date]').value,defaultAmount:r.dataset.defaultAmount,defaultDate:r.dataset.defaultDate}]));
  hist.replaceChildren();
  for(let i=1;i<=Number(count.value);i++){
   const due=dueDate(start.value,i),eligible=due<=today(),old=prior.get(i),defaultAmount=model.amounts[i-1].toLocaleString('id-ID'),defaultDate=eligible?due:today(),actualAmount=old&&money(old.amount)!==money(old.defaultAmount)?old.amount:defaultAmount,actualDate=old&&old.date!==old.defaultDate?old.date:defaultDate,checked=old?old.checked:eligible;
   const row=document.createElement('div');row.className='kpr-import-line';row.dataset.installment=String(i);row.dataset.defaultAmount=defaultAmount;row.dataset.defaultDate=defaultDate;
   row.innerHTML='<div class="kpr-history-head"><label class="kpr-import-title"><input type="checkbox" data-checked '+(checked?'checked':'')+'><span><b>Cicilan ke-'+i+'</b><small>Jadwal '+dateLabel(due)+'</small></span></label><button type="button" data-toggle aria-expanded="false">Ubah</button></div><div class="kpr-history-meta"><span data-history-date></span><b data-history-amount></b></div><div class="kpr-history-fields" data-fields hidden><label>Nominal aktual (Rp)<input data-paid data-amount inputmode="numeric" type="text" value="'+esc(actualAmount)+'"></label><label>Tanggal bayar aktual<input data-date type="date" min="'+esc(start.value)+'" max="'+today()+'" value="'+esc(actualDate)+'"></label></div>';
   row.querySelector('[data-toggle]').onclick=e=>{const fields=row.querySelector('[data-fields]');fields.hidden=!fields.hidden;e.target.setAttribute('aria-expanded',String(!fields.hidden));e.target.textContent=fields.hidden?'Ubah':'Tutup';};
   row.querySelector('[data-checked]').onchange=()=>{verify.checked=false;updateHistoryRow(row);refresh();};
   hist.append(row);calculator(row.querySelector('[data-paid]'));updateHistoryRow(row);
  }
  generatedKey=key(model);countTouched=true;verify.checked=false;refresh();
 };
 const preferred=categories.find(x=>/\bkpr\b|mortgage/i.test(x.name));if(preferred)q('[name=category_id]').value=preferred.id;
 calculator(fixed);syncScheme();syncMode();go(1);
}
