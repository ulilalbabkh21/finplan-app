import {allocationColors,displayDate} from "./ui-standard.js?v=20261130-ui-v1";
import {reportModel} from "./report-view.js?v=20261231-source-filter-v2";
import {mortgageModel} from "./mortgage-view.js?v=20261130-reconcile-v2";
const sum=(xs,k)=>xs.reduce((n,x)=>n+Number(x[k]||0),0);
const ratio=(a,b)=>b>0?a/b*100:null;
const pad=n=>String(n).padStart(2,"0");
const dateAt=(p,d)=>{const [y,m]=p.split("-").map(Number);return p+"-"+pad(Math.min(Math.max(1,Number(d)||1),new Date(Date.UTC(y,m,0)).getUTCDate()));};
const addMonth=(p,n)=>{const [y,m]=p.split("-").map(Number),i=y*12+m-1+n;return Math.floor(i/12)+"-"+pad(i%12+1);};
export function dashboardModel(data,carry){
 const m=reportModel(data),v=data.scope==="ALL"?m.all:data.scope==="YEAR"?m.annual:m.current,p=data.period;carry=carry??v.carry;const available=v.income+Number(carry||0),horizon=addMonth(p,1);
 const paymentRows=data.payments.filter(x=>x.period==="OPEN"||x.period<=p);
 const totals=new Map();for(const x of paymentRows){const k=x.obligation_id+":"+x.installment_no;totals.set(k,(totals.get(k)||0)+Number(x.amount||0));}
 const laterPaid=new Map();for(const x of data.payments.filter(x=>x.period!=="OPEN"&&x.period>p)){const key=x.obligation_id+":"+x.installment_no;laterPaid.set(key,(laterPaid.get(key)||0)+Number(x.amount||0));}
 const due=[],balances={KPR:0,DEBT:0,CREDIT_CARD:0,RECEIVABLE:0};
 for(const o of data.obligations){
  const start=(o.start_date||o.effective_date||o.created_on||"").slice(0,7);if(start&&start>horizon)continue;const activeInPeriod=!start||start<=p;
  if(o.kind==="KPR"){
   const payments=paymentRows.filter(x=>x.obligation_id===o.id).reduce((map,x)=>{map.set(x.installment_no,(map.get(x.installment_no)||0)+Number(x.amount||0));return map;},new Map());
   const model=mortgageModel({rates:data.rates,payments:Array.from(payments,([installment_no,paid_amount])=>({obligation_id:o.id,installment_no,paid_amount}))},o,p);
   if(activeInPeriod)balances.KPR+=model.remaining;
   const next=model.rows.find(r=>r.remaining>0&&r.period<=horizon);
   if(next&&o.status==="ACTIVE")due.push({name:o.name,kind:o.kind,date:dateAt(next.period,o.start_date?.slice(8,10)),amount:next.remaining,laterPayment:laterPaid.get(o.id+":"+next.installment_no)||0});
   continue;
  }
  if(!(o.kind in balances))continue;
  const a=Number(o.installment_amount||0),paid=Math.min(Number(o.principal||0),a*Number(o.opening_paid_installments||0)+(totals.get(o.id+":0")||0)),left=Math.max(0,Number(o.principal||0)-paid);
  if(activeInPeriod)balances[o.kind]+=left;
  if(o.kind==="RECEIVABLE"||!left||!o.due_date||o.status!=="ACTIVE")continue;
  const i=a&&o.tenor?Math.min(o.tenor-1,Math.floor(paid/a)):0;
  const next=dateAt(addMonth(o.due_date.slice(0,7),i),o.due_date.slice(8,10));
  const amount=a&&o.tenor&&i<o.tenor-1?Math.min(left,a-paid%a):left;
  if(next.slice(0,7)<=horizon)due.push({name:o.name,kind:o.kind,date:next,amount,laterPayment:laterPaid.get(o.id+":0")||0});
 }
 due.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,"id"));
 const months=data.scope==="ALL"?m.allTrend:data.scope==="YEAR"?m.monthly:m.recentMonths;
 return {v,available,carry:Number(carry||0),remaining:available-v.allocated,allocationPct:ratio(v.allocated,available),transferPct:ratio(v.transferred,v.allocatedBank),saving:sum(m.now.assets.filter(x=>x.kind==="SAVING"),"balance"),investment:sum(m.now.assets.filter(x=>x.kind==="INVESTMENT"),"balance"),balances,due,months,assetGrowth:m.assetGrowth,netFlow:v.netFlow,asset:m.now.asset};
}
// Explain period-level shortages without changing the aggregate report formula.
// Internal carry is included in each monthly balance; aggregate scope counts it once.
export function dashboardPeriodDeficits(data){
 if(!["ALL","YEAR"].includes(data.scope))return [];
 const periods=new Map(),year=Number(data.period.slice(0,4));
 const include=x=>data.scope==="ALL"||Number(x.year)===year;
 const row=x=>{const key=String(x.year)+"-"+String(x.month).padStart(2,"0");if(!periods.has(key))periods.set(key,{period:key,income:0,allocated:0,carry:0});return periods.get(key);};
 for(const x of data.plans.filter(include)){const r=row(x),amount=Number(x.amount||0);if(x.kind==="INCOME")r.income+=amount;else if(["EXPENSE","OBLIGATION","SAVING","INVESTMENT"].includes(x.kind))r.allocated+=amount;}
 for(const x of (data.carries||[]).filter(include))row(x).carry+=Number(x.carry_amount||0);
 return [...periods.values()].map(r=>({...r,shortage:r.allocated-r.income-r.carry})).filter(r=>r.shortage>0).sort((a,b)=>a.period.localeCompare(b.period));
}
export function renderDashboard(data,carry,{rp,esc,icon,visible=false,today="",preferences=null,planExists=true}){
 const m=dashboardModel(data,carry),v=m.v,fmt=n=>rp(n),money=n=>'<span data-home-money="'+esc(fmt(n))+'">'+(visible?esc(fmt(n)):"Rp ••••••")+'</span>',pct=n=>n==null?"—":n.toLocaleString("id-ID",{maximumFractionDigits:1})+"%",clamp=n=>Math.max(0,Math.min(100,n||0));
 const link=(route,label)=>'<a class="home-link" href="#'+route+'">'+esc(label)+' '+icon("chevron")+'</a>';
 const panel=(title,route,body)=>'<section class="home-panel"><div class="home-head"><h2>'+title+'</h2>'+ (route?link(route,"Lihat detail"):"")+'</div>'+body+'</section>';
 const item=(label,n,glyph,tone="")=>'<div class="home-tile '+tone+'"><span class="home-glyph">'+icon(glyph)+'</span><div><small>'+label+'</small><strong>'+money(n)+'</strong></div></div>';
 const line=(label,n)=>'<div class="home-line"><span>'+label+'</span><strong>'+money(n)+'</strong></div>';
 const progress=(n,label)=>'<div class="home-progress" role="progressbar" aria-label="'+label+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+clamp(n)+'"><i style="width:'+clamp(n)+'%"></i></div>';
 const hasBudget=m.available!==0||v.allocated!==0,heroTone=m.remaining<0?"deficit":!hasBudget?"empty":m.remaining===0?"balanced":"surplus";
 const progressText=heroTone==="deficit"?"Rencana melebihi dana tersedia":heroTone==="balanced"?"Anggaran seimbang · 100% direncanakan":m.allocationPct==null?"Belum ada dana tersedia":pct(m.allocationPct)+" dana direncanakan";
 const deficits=dashboardPeriodDeficits(data),monthLabel=p=>new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(p+"-01T00:00:00Z"));
 const deficitRows=deficits.map(r=>'<div class="home-deficit-row"><span>'+esc(monthLabel(r.period))+'</span><b>'+money(r.shortage)+'</b></div>').join("");
 const deficitInfo=deficits.length===1?'<div class="home-deficit-note"><small>Periode dengan kekurangan</small>'+deficitRows+'</div>':deficits.length>1?'<details class="home-deficit-note"><summary>'+deficits.length+' periode dengan kekurangan</summary>'+deficitRows+'</details>':"";
 const hero='<section class="home-hero home-hero-'+heroTone+'"><div class="home-head"><span>'+(data.scope==="ALL"?"RENCANA SELURUH PERIODE":data.scope==="YEAR"?"RENCANA TAHUN "+data.period.slice(0,4):"RENCANA PERIODE TERPILIH")+'</span><button type="button" class="standard-icon" data-home-eye aria-pressed="'+visible+'" aria-label="'+(visible?"Sembunyikan":"Tampilkan")+' nominal Beranda">'+icon(visible?"eye":"eyeOff")+'</button></div><p>'+(heroTone==="deficit"?"Kekurangan anggaran":heroTone==="empty"?"Belum ada rencana":"Dana belum dialokasikan")+'</p><strong class="home-main-value">'+money(Math.abs(m.remaining))+'</strong>'+deficitInfo+'<div class="home-hero-grid'+(m.carry?'':' home-hero-grid-two')+'"><div><small>Dana tersedia</small><b>'+money(m.available)+'</b></div><div><small>Total rencana</small><b>'+money(v.allocated)+'</b></div>'+(m.carry?'<div><small>Dana dibawa</small><b>'+money(m.carry)+'</b></div>':"")+'</div>'+progress(m.allocationPct,"Progres alokasi")+'<small class="home-plan-status">'+esc(progressText)+'</small><a href="#planning" class="home-hero-link">Kelola rencana '+icon("chevron")+'</a></section>';
 const tiles='<section class="home-tiles">'+item("Rencana pendapatan",v.income,"wallet","green")+item("Pengeluaran",v.expense,"tx")+item(data.scope?"Kewajiban":"Kewajiban bulanan",v.obligation,"credit")+item("Tabungan & investasi",v.saving+v.investment,"trend","green")+'</section>';
 const segments=[["Pengeluaran",v.expense,allocationColors[0]],["Kewajiban",v.obligation,allocationColors[1]],["Tabungan",v.saving,allocationColors[2]],["Investasi",v.investment,allocationColors[3]]];
 const circ=2*Math.PI*60;let off=0;
 const rings=segments.filter(x=>x[1]>0).map(([name,n,c])=>{const len=n/v.allocated*circ,s='<circle cx="80" cy="80" r="60" fill="none" stroke="'+c+'" stroke-width="21" stroke-dasharray="'+Math.max(0,len-2)+' '+circ+'" stroke-dashoffset="'+(-off)+'" transform="rotate(-90 80 80)"/>';off+=len;return s;}).join("");
 const chart=panel("Ke mana uang kamu?","planning",'<div class="home-donut-layout"><div class="home-donut"><svg viewBox="0 0 160 160" role="img" aria-label="Komposisi rencana anggaran"><circle cx="80" cy="80" r="60" fill="none" stroke="#e9eff5" stroke-width="21"/>'+(v.allocated>0?rings:"")+'</svg><div><small>Total rencana</small><strong>'+money(v.allocated)+'</strong></div></div><div class="home-legend">'+segments.map(([n,a,c])=>'<div><i style="background:'+c+'"></i><span>'+n+'<small>'+money(a)+'</small></span><b>'+pct(ratio(a,v.allocated))+'</b></div>').join("")+'</div></div>'+(v.allocated?"":'<p class="home-empty">Belum ada anggaran pada periode ini.</p>'));
 const labels={KPR:["KPR","mortgage","home"],DEBT:["Utang / cicilan","debts","wallet"],CREDIT_CARD:["Kartu kredit","credit-cards","credit"]};
 let reminder="";if(preferences&&today.slice(0,7)===data.period&&data.scope!=="YEAR"){const flags={KPR:preferences.remind_mortgage,DEBT:preferences.remind_debt,CREDIT_CARD:preferences.remind_card};const limit=new Date(today+"T00:00:00Z");limit.setUTCDate(limit.getUTCDate()+7);const until=limit.toISOString().slice(0,10);const reminders=m.due.filter(x=>flags[x.kind]&&x.date<=until).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,8).map(x=>link(labels[x.kind][1],x.name+" · "+(x.date<today?"Lewat jatuh tempo":displayDate(x.date))));const [y,mo]=data.period.split("-").map(Number);if(preferences.remind_planning&&Number(today.slice(8))>=Math.min(Number(preferences.start_day)||1,new Date(Date.UTC(y,mo,0)).getUTCDate())&&(!planExists||!data.plans.some(x=>Number(x.year)===y&&Number(x.month)===mo)))reminders.unshift(link("planning","Yuk, siapkan rencana bulananmu"));if(reminders.length)reminder=panel("Pengingat untukmu","",'<div class="settings-reminders">'+reminders.join("")+"</div>");}
 const due=panel("Pembayaran terdekat","",m.due.length?'<p class="home-note">Cicilan atau tagihan pertama yang belum lunas per kewajiban, hingga bulan berikutnya, berdasarkan pembayaran sampai akhir periode terpilih.</p>'+m.due.slice(0,5).map(x=>{const [label,route,glyph]=labels[x.kind],overdue=x.date<today&&data.period>=today.slice(0,7)&&x.date.slice(0,7)<=today.slice(0,7);return '<a class="home-due" href="#'+route+'"><span class="home-glyph">'+icon(glyph)+'</span><span><b>'+esc(x.name)+'</b><small>'+label+' · '+esc(displayDate(x.date))+'</small></span><span class="home-due-amount"><strong>'+money(x.amount)+'</strong><small class="'+(overdue&&!x.laterPayment?"home-alert":"")+'">'+(x.laterPayment>=x.amount?"Terbayar setelah periode":x.laterPayment>0?"Ada pembayaran setelah periode":overdue?"Lewat jatuh tempo":"Belum lunas")+'</small></span></a>';}).join("")+(m.due.length>5?'<p class="home-note">+'+(m.due.length-5)+' kewajiban lainnya di menu terkait.</p>':""):'<div class="home-empty">'+icon("calendar")+'<p>Tidak ada tagihan terjadwal yang belum lunas sampai bulan berikutnya.</p></div>');
 const position=panel("Posisi keuangan","reports",'<p class="home-note">Saldo tercatat hingga akhir periode '+esc(data.period)+', bukan nilai pasar aset.</p><div class="home-position">'+item("Saldo tabungan",m.saving,"wallet","green")+item("Modal investasi",m.investment,"trend","green")+item("Sisa piutang",m.balances.RECEIVABLE,"tx")+item("Sisa utang",m.balances.DEBT,"wallet")+item("Sisa kartu kredit",m.balances.CREDIT_CARD,"credit")+item("Sisa cicilan KPR",m.balances.KPR,"home")+'</div>');
 const values=m.months.map(x=>x.asset),lo=Math.min(0,...values),hi=Math.max(1,...values),points=values.map((n,i)=>[20+(values.length===1?150:i*300/(values.length-1)),105-(n-lo)/(hi-lo)*82]),path=points.map(p=>p.join(",")).join(" ");
 const trend=panel("Perkembangan aset","reports",'<div class="home-trend-value"><strong>'+money(m.asset)+'</strong><span class="'+(m.assetGrowth!=null&&m.assetGrowth<0?"home-alert":"home-positive")+'">'+(m.assetGrowth==null?"—":(m.assetGrowth>0?"+":"")+pct(m.assetGrowth))+'</span></div><p class="home-note">Perubahan saldo tercatat dibandingkan bulan sebelumnya · '+(data.scope==="ALL"?"Posisi per tahun":data.scope==="YEAR"?"12 bulan tahun terpilih":"6 bulan terakhir")+'</p><svg viewBox="0 0 340 132" class="home-trend" role="img" aria-label="Perkembangan saldo tabungan dan investasi">'+[24,51,78,105].map(y=>'<line x1="15" x2="325" y1="'+y+'" y2="'+y+'" stroke="#dce5ef" stroke-dasharray="3 4"/>').join("")+(points.length>1?'<polygon points="20,105 '+path+' 320,105" fill="#e3edf7"/><polyline points="'+path+'" fill="none" stroke="#416e9f" stroke-width="3" stroke-linejoin="round"/>':"")+points.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="3.5" fill="#416e9f"/>').join("")+m.months.map((x,i)=>'<text x="'+points[i][0]+'" y="125" text-anchor="middle" fill="#64748b" font-size="10">'+(data.scope==="ALL"?x.period.slice(0,4):["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"][Number(x.period.slice(5))-1])+'</text>').join("")+'</svg>');
 const distribution=panel("Distribusi dana","distribution",'<div class="home-trend-value"><strong>'+money(v.allocatedBank)+'</strong><span>'+pct(m.transferPct)+'</span></div>'+progress(m.transferPct,"Progres transfer")+line("Sudah transfer",v.transferred)+line("Belum transfer",v.allocatedBank-v.transferred)+'<p class="home-note">Konfirmasi transfer bukan pengeluaran atau saldo bank.</p>');
 const flows=panel("Arus transaksi tercatat","realization",line("Pendapatan aktual",v.actualIncome)+line("Pengeluaran aktual",v.actualExpense)+line("Pembayaran kewajiban",v.actualDebt)+line("Setoran aset termasuk cicilan",v.deposits)+line("Pencairan aset",v.withdrawals)+line("Pengembalian piutang",v.receivable)+line("Arus bersih tercatat",m.netFlow)+'<p class="home-note">Arus bersih operasional tercatat, bukan saldo rekening atau dana carry-over. Transfer internal dan koreksi saldo tidak dihitung. Pencairan dan pengembalian piutang bukan pendapatan baru.</p>');
 return '<div class="home-v2">'+hero+reminder+tiles+'<div class="home-columns">'+chart+due+position+trend+distribution+flows+'</div><p class="home-footer">FinPlan · Albab Apps · Berdasarkan pencatatan periode terpilih</p></div>';
}
