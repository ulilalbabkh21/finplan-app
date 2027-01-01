const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const money=v=>Number(String(v??'').replace(/\./g,'').replace(',','.'));
const pad=n=>String(n).padStart(2,'0');
const dueDate=(start,index)=>{const [y,m,d]=start.split('-').map(Number),date=new Date(Date.UTC(y,m-1+index-1,1));return date.getUTCFullYear()+'-'+pad(date.getUTCMonth()+1)+'-'+pad(Math.min(d,new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()));};
export function openMortgageSetup({dialog,api,period,categories,rp,esc,calculator=()=>{}}){
 const d=dialog('Tambah KPR',
  '<label>Nama KPR<input name="name" required maxlength="120" placeholder="Contoh: Rumah utama"></label>'+
  '<label>Kondisi KPR<select name="mode"><option value="NEW">KPR baru</option><option value="EXISTING">KPR sedang berjalan</option></select></label>'+
  '<label>Mulai cicilan<input name="start_date" type="date" required value="'+esc(period+'-01')+'"></label>'+
  '<label>Tenor (bulan)<input name="tenor" type="number" min="1" max="600" required value="120"></label>'+
  '<label>Skema cicilan<select name="scheme"><option value="FIXED">Cicilan tetap</option><option value="STEP">Cicilan bertingkat</option></select></label>'+
  '<div data-fixed><label>Nominal per bulan (Rp)<input data-fixed-amount data-amount type="text" inputmode="numeric" placeholder="0" required></label></div>'+
  '<section data-step hidden><h3>Rentang cicilan</h3><div data-ranges></div><button type="button" data-add-range>+ Tambah rentang</button><small>Isi tahun 1 hingga akhir tenor tanpa tahun terlewat. Tahun terakhir mengikuti jumlah bulan tenor.</small></section>'+
  '<section data-hist hidden><h3>Histori pembayaran</h3><p class="muted">Masukkan pembayaran yang benar-benar sudah dilakukan. Tidak membuat transfer baru.</p>'+
  '<label>Subkategori KPR<select name="category_id"><option value="">Pilih subkategori</option>'+categories.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('')+'</select></label>'+
  '<label>Tampilkan sampai cicilan ke-<input data-count type="number" min="1" max="600" value="1"></label><button type="button" data-generate>Siapkan daftar histori</button>'+
  '<p data-hist-msg class="muted"></p><div data-history style="max-height:50dvh;overflow:auto"></div><label data-verify hidden><input name="history_verified" type="checkbox"> Saya sudah memeriksa tanggal dan nominal pembayaran aktual.</label></section>'+
  '<section class="debt-pay-summary"><small>Preview jadwal</small><div data-preview></div><p data-setup-error class="muted" role="status"></p></section>',
  async v=>{
   const model=readSchedule();if(model.error)throw Error(model.error);
   if(v.mode==='EXISTING'&&historyStale)throw Error('Jadwal berubah. Siapkan kembali daftar histori sebelum menyimpan.');
   const history=readHistory();
   if(history.some(x=>!Number.isSafeInteger(x.amount)||x.amount<=0||x.amount>model.amounts[x.installment_no-1]||!x.transaction_date||x.transaction_date<v.start_date||x.transaction_date>today()))throw Error('Periksa tanggal dan nominal pada histori terpilih.');
   if(history.length&&(!v.category_id||v.history_verified!=='on'))throw Error('Pilih subkategori dan konfirmasi histori pembayaran.');
   return api('mortgage-schedule','POST',{name:v.name,start_date:v.start_date,tenor:Number(v.tenor),ranges:model.ranges,history,category_id:v.category_id||null,history_verified:v.history_verified==='on',request_id:d.dataset.requestId});
  });
 d.classList.add('debt-form','kpr-payment-dialog');
 const q=s=>d.querySelector(s),tenor=q('[name=tenor]'),scheme=q('[name=scheme]'),mode=q('[name=mode]'),start=q('[name=start_date]'),area=q('[data-ranges]'),fixed=q('[data-fixed-amount]'),hist=q('[data-history]'),count=q('[data-count]');
 let historyStale=false,generated=false;
 const years=()=>Math.ceil(Number(tenor.value)/12);
 const addRange=(a,b,amount)=>{const row=document.createElement('div');row.className='kpr-year-row';row.innerHTML='<label>Dari tahun<input data-start type="number" min="1" required value="'+esc(a)+'"></label><label>Sampai tahun<input data-end type="number" min="1" required value="'+esc(b)+'"></label><label>Nominal per bulan (Rp)<input data-nominal data-amount inputmode="numeric" type="text" required value="'+esc(amount||'')+'"></label><button type="button" data-remove aria-label="Hapus rentang">×</button>';row.querySelector('[data-remove]').onclick=()=>{row.remove();preview(true);};area.append(row);calculator(row.querySelector("[data-nominal]"));};
 function readSchedule(){
  const n=Number(tenor.value),y=years();
  if(!Number.isInteger(n)||n<1||n>600||!start.value)return {error:'Isi tanggal mulai dan tenor 1–600 bulan.'};
  const ranges=scheme.value==='FIXED'?[{start_year:1,end_year:y,monthly_amount:money(fixed.value)}]:[...area.querySelectorAll('.kpr-year-row')].map(r=>({start_year:Number(r.querySelector('[data-start]').value),end_year:Number(r.querySelector('[data-end]').value),monthly_amount:money(r.querySelector('[data-nominal]').value)}));
  if(!ranges.length||ranges.some((r,i)=>!Number.isInteger(r.start_year)||!Number.isInteger(r.end_year)||r.start_year!==(i?ranges[i-1].end_year+1:1)||r.end_year<r.start_year||r.end_year>y||!Number.isSafeInteger(r.monthly_amount)||r.monthly_amount<=0)||ranges.at(-1).end_year!==y)return {error:'Isi rentang berurutan dari tahun 1 sampai '+y+' dengan nominal positif.'};
  const amounts=Array.from({length:n},(_,i)=>ranges.find(r=>r.start_year<=Math.floor(i/12)+1&&r.end_year>=Math.floor(i/12)+1).monthly_amount);
  const total=amounts.reduce((s,n)=>s+n,0);return Number.isSafeInteger(total)?{ranges,amounts,total}:{error:'Total terlalu besar.'};
 }
 function readHistory(){if(mode.value!=='EXISTING')return [];return [...hist.querySelectorAll('[data-installment]')].filter(r=>r.querySelector('[data-checked]').checked).map(r=>({installment_no:Number(r.dataset.installment),transaction_date:r.querySelector('[data-date]').value,amount:money(r.querySelector('[data-paid]').value)}));}
 function preview(changed=false){
  if(changed&&generated){historyStale=true;q('[data-hist-msg]').textContent='Jadwal berubah. Siapkan ulang daftar histori sebelum menyimpan.';}
  const model=readSchedule(),err=q('[data-setup-error]');err.textContent=model.error||'';
  const p=q('[data-preview]');if(model.error){p.textContent='—';return;}
  const h=readHistory(),paid=h.reduce((n,r)=>n+(Number.isFinite(r.amount)?r.amount:0),0);
  p.innerHTML='<strong>'+rp(model.total)+'</strong><small>Mulai '+esc(start.value)+' · akhir '+esc(dueDate(start.value,model.amounts.length))+'</small><div>Histori dipilih: '+h.length+' cicilan · '+rp(paid)+'</div><div>Sisa terjadwal: '+rp(Math.max(0,model.total-paid))+'</div>';
 }
 function syncScheme(){
  const step=scheme.value==='STEP';q('[data-fixed]').hidden=step;fixed.disabled=step;
  q('[data-step]').hidden=!step;
  if(step&&!area.children.length)addRange(1,years(),fixed.value);
  area.querySelectorAll('input,button').forEach(e=>e.disabled=!step);
  preview(true);
 }
 function syncMode(){const on=mode.value==='EXISTING';q('[data-hist]').hidden=!on;q('[name=category_id]').disabled=!on;count.disabled=!on;hist.querySelectorAll('input').forEach(i=>i.disabled=!on||(!i.hasAttribute('data-checked')&&!i.closest('[data-installment]').querySelector('[data-checked]').checked));q('[name=history_verified]').disabled=!on;preview();}
 q('[data-add-range]').onclick=()=>{const last=area.lastElementChild,from=last?Number(last.querySelector('[data-end]').value)+1:1;if(!Number.isInteger(from)||from>years()){q('[data-setup-error]').textContent='Kurangi akhir rentang sebelumnya terlebih dahulu.';return;}addRange(from,years(),'');preview(true);};
 d.addEventListener('input',e=>{if(e.target===tenor||e.target===start||e.target===fixed||area.contains(e.target))preview(true);else if(hist.contains(e.target)){q('[name=history_verified]').checked=false;preview();}});
 scheme.onchange=syncScheme;mode.onchange=syncMode;
 q('[data-generate]').onclick=()=>{
  const model=readSchedule();if(model.error){q('[data-hist-msg]').textContent=model.error;return;}
  const n=Number(count.value);if(!Number.isInteger(n)||n<1||n>model.amounts.length){q('[data-hist-msg]').textContent='Nomor cicilan harus 1 hingga '+model.amounts.length+'.';return;}
  hist.replaceChildren();
  for(let i=1;i<=n;i++){const due=dueDate(start.value,i),row=document.createElement('div');row.className='kpr-import-line';row.dataset.installment=String(i);const eligible=due<=today();
   row.innerHTML='<label><input type="checkbox" data-checked '+(eligible?'checked':'')+'> Cicilan ke-'+i+' · '+esc(due)+'</label><label>Nominal aktual (Rp)<input data-paid data-amount inputmode="numeric" type="text" value="'+model.amounts[i-1].toLocaleString('id-ID')+'" '+(!eligible?'disabled':'')+' required></label><label>Tanggal bayar aktual<input data-date type="date" min="'+esc(start.value)+'" max="'+today()+'" value="'+(eligible?due:today())+'" '+(!eligible?'disabled':'')+' required></label>';
   row.querySelector('[data-checked]').onchange=e=>{row.querySelectorAll('[data-date],[data-paid]').forEach(i=>i.disabled=!e.target.checked);q('[name=history_verified]').checked=false;preview();};hist.append(row);calculator(row.querySelector("[data-paid]"));
  }
  generated=true;historyStale=false;q('[data-verify]').hidden=false;q('[name=history_verified]').checked=false;q('[data-hist-msg]').textContent='Tanggal default adalah tanggal jadwal. Ubah sesuai bukti pembayaran, hapus centang yang belum dibayar.';preview();
 };
 const preferred=categories.find(x=>/\bkpr\b|mortgage/i.test(x.name));if(preferred)q('[name=category_id]').value=preferred.id;
 calculator(fixed);syncScheme();syncMode();
}
