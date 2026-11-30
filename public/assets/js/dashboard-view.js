import {reportModel} from "./report-view.js?v=20261130-report-v1";
import {mortgageModel} from "./mortgage-view.js?v=20261130-kpr-v1";
const sum=(xs,k)=>xs.reduce((n,x)=>n+Number(x[k]||0),0);
const ratio=(a,b)=>b>0?a/b*100:null;
const pad=n=>String(n).padStart(2,"0");
const dateAt=(p,d)=>{const [y,m]=p.split("-").map(Number);return p+"-"+pad(Math.min(Math.max(1,Number(d)||1),new Date(Date.UTC(y,m,0)).getUTCDate()));};
const addMonth=(p,n)=>{const [y,m]=p.split("-").map(Number),i=y*12+m-1+n;return Math.floor(i/12)+"-"+pad(i%12+1);};
export function dashboardModel(data,carry=0){
 const m=reportModel(data),v=m.current,p=data.period,available=v.income+Number(carry||0);
 const paymentRows=data.payments.filter(x=>x.period==="OPEN"||x.period<=p);
 const totals=new Map();for(const x of paymentRows){const k=x.obligation_id+":"+x.installment_no;totals.set(k,(totals.get(k)||0)+Number(x.amount||0));}
 const due=[],upcoming=[],balances={KPR:0,DEBT:0,CREDIT_CARD:0,RECEIVABLE:0};
 for(const o of data.obligations){
  const start=(o.start_date||o.created_on||"").slice(0,7);if(start&&start>p)continue;
  if(o.kind==="KPR"){
   const payments=paymentRows.filter(x=>x.obligation_id===o.id).reduce((map,x)=>{map.set(x.installment_no,(map.get(x.installment_no)||0)+Number(x.amount||0));return map;},new Map());
   const model=mortgageModel({rates:data.rates,payments:Array.from(payments,([installment_no,paid_amount])=>({obligation_id:o.id,installment_no,paid_amount}))},o,p);
   balances.KPR+=model.remaining;
   const next=model.rows.find(r=>r.remaining>0);
   if(next&&o.status==="ACTIVE"){const item={name:o.name,kind:o.kind,date:dateAt(next.period,o.start_date?.slice(8,10)),amount:next.remaining};upcoming.push(item);if(next.period<=p)due.push(item);}
   continue;
  }
  if(!(o.kind in balances))continue;
  const a=Number(o.installment_amount||0),paid=Math.min(Number(o.principal||0),a*Number(o.opening_paid_installments||0)+(totals.get(o.id+":0")||0)),left=Math.max(0,Number(o.principal||0)-paid);
  balances[o.kind]+=left;
  if(o.kind==="RECEIVABLE"||!left||!o.due_date||o.status!=="ACTIVE")continue;
  const i=a&&o.tenor?Math.min(o.tenor-1,Math.floor(paid/a)):0;
  const next=dateAt(addMonth(o.due_date.slice(0,7),i),o.due_date.slice(8,10));
  const amount=a&&o.tenor&&i<o.tenor-1?Math.min(left,a-paid%a):left;
  const item={name:o.name,kind:o.kind,date:next,amount};upcoming.push(item);if(next.slice(0,7)<=p)due.push(item);
 }
 due.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name,"id"));
 const months=m.monthly.slice(Math.max(0,Number(p.slice(5))-6),Number(p.slice(5)));
 return {v,available,carry:Number(carry||0),remaining:available-v.allocated,allocationPct:ratio(v.allocated,available),transferPct:ratio(v.transferred,v.allocatedBank),saving:sum(m.now.assets.filter(x=>x.kind==="SAVING"),"balance"),investment:sum(m.now.assets.filter(x=>x.kind==="INVESTMENT"),"balance"),balances,due,upcoming,months,assetGrowth:m.assetGrowth,netFlow:v.actualIncome+v.withdrawals+v.receivable-v.actualExpense-v.actualDebt-v.deposits,asset:m.now.asset};
}
export function renderDashboard(data,carry,{rp,esc,icon,visible=false,today="",preferences=null,planExists=true}){
 const m=dashboardModel(data,carry),v=m.v,fmt=n=>rp(n),money=n=>'<span data-home-money="'+esc(fmt(n))+'">'+(visible?esc(fmt(n)):"Rp ••••••")+'</span>',pct=n=>n==null?"—":n.toLocaleString("id-ID",{maximumFractionDigits:1})+"%",clamp=n=>Math.max(0,Math.min(100,n||0));
 const link=(route,label)=>'<a class="home-link" href="#'+route+'">'+esc(label)+' '+icon("chevron")+'</a>';
 const panel=(title,route,body)=>'<section class="home-panel"><div class="home-head"><h2>'+title+'</h2>'+ (route?link(route,"Lihat detail"):"")+'</div>'+body+'</section>';
 const item=(label,n,glyph,tone="")=>'<div class="home-tile '+tone+'"><span class="home-glyph">'+icon(glyph)+'</span><div><small>'+label+'</small><strong>'+money(n)+'</strong></div></div>';
 const line=(label,n)=>'<div class="home-line"><span>'+label+'</span><strong>'+money(n)+'</strong></div>';
 const progress=(n,label)=>'<div class="home-progress" role="progressbar" aria-label="'+label+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+clamp(n)+'"><i style="width:'+clamp(n)+'%"></i></div>';
 const hero='<section class="home-hero"><div class="home-head"><span>RENCANA BULAN INI</span><button type="button" class="standard-icon" data-home-eye aria-pressed="'+visible+'" aria-label="'+(visible?"Sembunyikan":"Tampilkan")+' nominal Beranda">'+icon(visible?"eye":"eyeOff")+'</button></div><p>'+(m.remaining<0?"Anggaran melebihi dana tersedia":"Dana belum dialokasikan")+'</p><strong class="home-main-value">'+money(Math.abs(m.remaining))+'</strong><div class="home-hero-grid"><div><small>Dana tersedia</small><b>'+money(m.available)+'</b></div><div><small>Total rencana</small><b>'+money(v.allocated)+'</b></div><div><small>Dana dibawa</small><b>'+money(m.carry)+'</b></div></div>'+progress(m.allocationPct,"Progress alokasi")+'<small>'+(m.allocationPct==null?"Belum ada dana tersedia":pct(m.allocationPct)+" dana direncanakan")+'</small><a href="#planning" class="home-hero-link">Kelola rencana '+icon("chevron")+'</a></section>';
 const tiles='<section class="home-tiles">'+item("Rencana pendapatan",v.income,"wallet","green")+item("Pengeluaran",v.expense,"tx")+item("Kewajiban bulanan",v.obligation,"credit")+item("Tabungan & investasi",v.saving+v.investment,"trend","green")+'</section>';
 const segments=[["Pengeluaran",v.expense,"#25496f"],["Kewajiban",v.obligation,"#739ac5"],["Tabungan",v.saving,"#429e89"],["Investasi",v.investment,"#c7a268"]];
 const circ=2*Math.PI*60;let off=0;
 const rings=segments.filter(x=>x[1]>0).map(([name,n,c])=>{const len=n/v.allocated*circ,s='<circle cx="80" cy="80" r="60" fill="none" stroke="'+c+'" stroke-width="21" stroke-dasharray="'+Math.max(0,len-2)+' '+circ+'" stroke-dashoffset="'+(-off)+'" transform="rotate(-90 80 80)"/>';off+=len;return s;}).join("");
 const chart=panel("Ke mana uang kamu?","planning",'<div class="home-donut-layout"><div class="home-donut"><svg viewBox="0 0 160 160" role="img" aria-label="Komposisi rencana anggaran"><circle cx="80" cy="80" r="60" fill="none" stroke="#e9eff5" stroke-width="21"/>'+(v.allocated>0?rings:"")+'</svg><div><small>Total rencana</small><strong>'+money(v.allocated)+'</strong></div></div><div class="home-legend">'+segments.map(([n,a,c])=>'<div><i style="background:'+c+'"></i><span>'+n+'<small>'+money(a)+'</small></span><b>'+pct(ratio(a,v.allocated))+'</b></div>').join("")+'</div></div>'+(v.allocated?"":'<p class="home-empty">Belum ada anggaran pada periode ini.</p>'));
 const labels={KPR:["KPR","mortgage","home"],DEBT:["Hutang / cicilan","debts","wallet"],CREDIT_CARD:["Kartu kredit","credit-cards","credit"]};
 let reminder="";if(preferences&&today.slice(0,7)===data.period){const flags={KPR:preferences.remind_mortgage,DEBT:preferences.remind_debt,CREDIT_CARD:preferences.remind_card};const limit=new Date(today+"T00:00:00Z");limit.setUTCDate(limit.getUTCDate()+7);const until=limit.toISOString().slice(0,10);const reminders=m.upcoming.filter(x=>flags[x.kind]&&x.date<=until).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,8).map(x=>link(labels[x.kind][1],x.name+" · "+(x.date<today?"Lewat jatuh tempo":x.date.split("-").reverse().join("-"))));const [y,mo]=data.period.split("-").map(Number);if(preferences.remind_planning&&Number(today.slice(8))>=Math.min(Number(preferences.start_day)||1,new Date(Date.UTC(y,mo,0)).getUTCDate())&&(!planExists||!data.plans.some(x=>Number(x.year)===y&&Number(x.month)===mo)))reminders.unshift(link("planning","Yuk, siapkan rencana bulananmu"));if(reminders.length)reminder=panel("Pengingat untukmu","",'<div class="settings-reminders">'+reminders.join("")+"</div>");}
 const due=panel("Pembayaran terdekat","",m.due.length?'<p class="home-note">Cicilan atau tagihan pertama yang belum lunas per kewajiban, hingga periode terpilih.</p>'+m.due.slice(0,5).map(x=>{const [label,route,glyph]=labels[x.kind],overdue=x.date<today&&x.date.slice(0,7)<=today.slice(0,7);return '<a class="home-due" href="#'+route+'"><span class="home-glyph">'+icon(glyph)+'</span><span><b>'+esc(x.name)+'</b><small>'+label+' · '+esc(x.date.split("-").reverse().join("-"))+'</small></span><span class="home-due-amount"><strong>'+money(x.amount)+'</strong><small class="'+(overdue?"home-alert":"")+'">'+(overdue?"Lewat jatuh tempo":"Belum lunas")+'</small></span></a>';}).join("")+(m.due.length>5?'<p class="home-note">+'+(m.due.length-5)+' kewajiban lainnya di menu terkait.</p>':""):'<div class="home-empty">'+icon("calendar")+'<p>Tidak ada tagihan terjadwal yang belum lunas pada periode ini.</p></div>');
 const position=panel("Posisi keuangan","reports",'<p class="home-note">Saldo tercatat hingga akhir periode, bukan nilai pasar aset.</p><div class="home-position">'+item("Saldo tabungan",m.saving,"wallet","green")+item("Modal investasi",m.investment,"trend","green")+item("Sisa piutang",m.balances.RECEIVABLE,"tx")+item("Sisa hutang",m.balances.DEBT,"wallet")+item("Sisa kartu kredit",m.balances.CREDIT_CARD,"credit")+item("Sisa cicilan KPR",m.balances.KPR,"home")+'</div>');
 const values=m.months.map(x=>x.asset),lo=Math.min(0,...values),hi=Math.max(1,...values),points=values.map((n,i)=>[20+(values.length===1?150:i*300/(values.length-1)),105-(n-lo)/(hi-lo)*82]),path=points.map(p=>p.join(",")).join(" ");
 const trend=panel("Perkembangan aset","reports",'<div class="home-trend-value"><strong>'+money(m.asset)+'</strong><span class="'+(m.assetGrowth!=null&&m.assetGrowth<0?"home-alert":"home-positive")+'">'+(m.assetGrowth==null?"—":(m.assetGrowth>0?"+":"")+pct(m.assetGrowth))+'</span></div><p class="home-note">Perubahan saldo tercatat dibandingkan bulan sebelumnya</p><svg viewBox="0 0 340 132" class="home-trend" role="img" aria-label="Perkembangan saldo tabungan dan investasi">'+[24,51,78,105].map(y=>'<line x1="15" x2="325" y1="'+y+'" y2="'+y+'" stroke="#dce5ef" stroke-dasharray="3 4"/>').join("")+(points.length>1?'<polygon points="20,105 '+path+' 320,105" fill="#e3edf7"/><polyline points="'+path+'" fill="none" stroke="#416e9f" stroke-width="3" stroke-linejoin="round"/>':"")+points.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="3.5" fill="#416e9f"/>').join("")+m.months.map((x,i)=>'<text x="'+points[i][0]+'" y="125" text-anchor="middle" fill="#64748b" font-size="10">'+["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Ags","Sep","Okt","Nov","Des"][Number(x.period.slice(5))-1]+'</text>').join("")+'</svg>');
 const distribution=panel("Distribusi dana","distribution",'<div class="home-trend-value"><strong>'+money(v.allocatedBank)+'</strong><span>'+pct(m.transferPct)+'</span></div>'+progress(m.transferPct,"Progress transfer")+line("Sudah transfer",v.transferred)+line("Belum transfer",v.allocatedBank-v.transferred)+'<p class="home-note">Konfirmasi transfer bukan pengeluaran atau saldo bank.</p>');
 const flows=panel("Arus transaksi tercatat","realization",line("Pendapatan aktual",v.actualIncome)+line("Pengeluaran aktual",v.actualExpense)+line("Pembayaran kewajiban",v.actualDebt)+line("Setoran aset termasuk cicilan",v.deposits)+line("Pencairan aset",v.withdrawals)+line("Pengembalian piutang",v.receivable)+line("Arus bersih tercatat",m.netFlow)+'<p class="home-note">Arus bersih bukan saldo rekening. Pencairan dan pengembalian piutang bukan pendapatan baru.</p>');
 return '<div class="home-v2">'+hero+reminder+tiles+'<div class="home-columns">'+chart+due+position+trend+distribution+flows+'</div><p class="home-footer">FinPlan · Albab Apps · Berdasarkan pencatatan periode terpilih</p></div>';
}
