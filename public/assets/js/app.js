import { distributionNetting, distributionSummary } from "./distribution-netting.js?v=20261231-summary-v2";
import {paymentCategoryAllowed,dedicatedPaymentCategory} from './payment-category.js?v=20261231-source-filter-v2';
import {readReportForPeriod} from './report-cache.js?v=20261130-performance-v1';
import {descriptions,displayDate,displayStamp,uiMessage,dialogAction,allocationColors,categoricalColors,brandCopy} from "./ui-standard.js?v=20261130-ui-v1";
import { installNotifications,notify,showFieldError,inlineMessage } from "./notifications.js?v=20261130-ui-v1";
import {renderDashboard} from "./dashboard-view.js?v=20261231-dashboard-summary-v3";
let dashboardVisible=true;
import { renderSettings,applyTheme,maintenancePage } from "./settings-view.js?v=20270101-master-v2";
import { mountRecovery } from "./recovery.js?v=20261203-verify-gate";
import { bankAllocationBreakdown, bankDonutSegments } from "./distribution-view.js?v=20261130-ui-v1";
import { renderMortgagePage, mortgageModel } from "./mortgage-view.js?v=20270101-kpr-setup-v1";
import { allocationPanel } from "./planning-tools.js?v=20261231-source-filter-v2";
import { reportModel, makeWorkbook, months } from "./report-view.js?v=20261231-source-filter-v2";
import { default as auth, mount as authMount } from "/modules/auth/index.js?v=20261203-verify-gate";
import { esc, field, select } from "./demo-store.js";
installNotifications();
let successfulMutations=0,lastServerCheck=0;let historyPage=0,assetHistoryPage=0;
const readCache=new Map();let cacheEpoch=0;
function clearReadCache(){readCache.clear();cacheEpoch++;}
function cachedRead(key,ttl,load){const now=Date.now(),hit=readCache.get(key);if(hit&&hit.expires>now)return hit.promise;const epoch=cacheEpoch,entry={expires:now+ttl,promise:null};entry.promise=Promise.resolve().then(load).catch(e=>{if(readCache.get(key)===entry)readCache.delete(key);throw e});if(epoch===cacheEpoch){if(readCache.size>=24)readCache.delete(readCache.keys().next().value);readCache.set(key,entry)}return entry.promise;}
const root = document.querySelector("#app"),
  routes = [
    ["dashboard", "Beranda"],
    ["planning", "Rencana Bulanan"],
    ["mortgage", "KPR"],
    ["allocation", "Alokasi"],
    ["realization", "Realisasi"],
    ["distribution", "Distribusi Dana"],
    ["debts", "Utang & Piutang"],
    ["credit-cards", "Kartu Kredit"],
    ["savings", "Tabungan & Investasi"],
    ["reports", "Laporan Keuangan"],
    ["master", "Master Kategori"],
    ["accounts", "Master Rekening"],
    ["portfolios", "Master Portofolio"],
    ["settings", "Pengaturan"],
  ];
// Navigation presentation only; preserve all existing module routes and handlers.
const mainMenu = [
  ["dashboard", "Beranda"],
  ["planning", "Rencana Bulanan"],
  ["mortgage", "KPR"],
  ["debts", "Utang & Piutang"],
  ["credit-cards", "Kartu Kredit"],
  ["savings", "Tabungan & Investasi"],
  ["distribution", "Distribusi Dana"],
  ["reports", "Laporan Keuangan"],
  ["master", "Master Data"],
  ["settings", "Pengaturan"],
];
const masterMenu = [["master","Master Kategori"],["accounts","Master Rekening"],["portfolios","Master Portofolio"]];
const planningMenu = [["planning","Rencana Bulanan"],["allocation","Alokasi"],["realization","Realisasi"]];
const navGroup = (id) => masterMenu.some(([k])=>k===id) ? "master" : planningMenu.some(([k])=>k===id) ? "planning" : id;
const PERIOD_KEY="finplan.selectedPeriod";
const validPeriod=p=>typeof p==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(p)&&Number(p.slice(0,4))>=1900;
function currentPeriod(){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit"}).format(new Date());}
function loadPeriod(){try{const saved=sessionStorage.getItem(PERIOD_KEY);if(validPeriod(saved))return saved;}catch{}return currentPeriod();}
let period=loadPeriod(),seq=0,dashboardScope="ALL";
const sourceKind=k=>["OBLIGATION","SAVING","INVESTMENT"].includes(k);
function stepPeriod(p,delta,yearly=false){const [y,m]=p.split("-").map(Number),i=y*12+m-1+delta*(yearly?12:1);return Math.floor(i/12)+"-"+String(i%12+1).padStart(2,"0");}
let currentSettings=null;
function displayMaintenance(message){clearReadCache();++seq;finishPending();delete root.dataset.renderedKey;maintenancePage(root,message,show,login,esc,icon);}

function setPeriod(value){if(!validPeriod(value))return;if(value!==period){historyPage=0;assetHistoryPage=0;}period=value;try{sessionStorage.setItem(PERIOD_KEY,value);}catch{}}
function resetPeriod(){dashboardScope="ALL";period=currentPeriod();try{sessionStorage.removeItem(PERIOD_KEY);}catch{}}
let debtTab="ALL",cardTab="ALL",assetTab="ALL",assetFilter="ACTIVE",assetVisible=true;
let bankFilter="ALL",bankSort="DESC",distVisible=true;
let reportTab="MONTH",reportVisible=true,incomeVisible=true;
let debtVisible=true,cardVisible=true,kprVisible=true;
const resetVisibility=()=>{dashboardVisible=assetVisible=distVisible=reportVisible=incomeVisible=debtVisible=cardVisible=kprVisible=true;};
const maskedMoney=(n,visible,group)=>'<span data-ui-money="'+esc(rp(n))+'" data-ui-money-group="'+group+'">'+(visible?rp(n):"Rp ••••••")+'</span>';
const moneyEye=(group,visible)=>'<button type="button" class="standard-icon ui-eye" data-ui-eye="'+group+'" aria-pressed="'+visible+'" aria-label="'+(visible?"Sembunyikan":"Tampilkan")+' nominal">'+icon(visible?"eye":"eyeOff")+'</button>';
const paths={home:'<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/>',trend:'<path d="m3 17 6-6 4 4 8-9m-6 0h6v6"/>',wallet:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-6 5h6"/>',tx:'<path d="M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4"/>',chart:'<path d="M4 3v18h17M9 16v-5m5 5V6m5 10V9"/>',report:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0"/>',refresh:'<path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5m-4 8a8 8 0 0 0 14 3l3-3m0 5v-5h-5"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3m0-14-3 3m-8 8-3 3"/>',gold:'<path d="m5 8 14 0 3 11H2zM8 8l2-4h4l2 4"/>',logout:'<path d="M10 4h10v16H10m-7-8h12m-4-4 4 4-4 4"/>',plus:'<path d="M12 4v16M4 12h16"/>',minus:'<path d="M4 12h16"/>',chevron:'<path d="m9 5 7 7-7 7"/>',menu:'<path d="M3 6h18M3 12h18M3 18h18"/>'};
Object.assign(paths,{back:'<path d="m12 5-7 7 7 7M5 12h15"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',print:'<path d="M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z"/>',eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',edit:'<path d="m14 5 5 5M4 20l5-1L21 7l-5-5L4 14z"/>'});
Object.assign(paths,{copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>'});
paths.eyeOff='<path d="m3 3 18 18M10.6 10.7a2 2 0 0 0 2.7 2.7M9.9 5.2A11 11 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.5M6.3 6.4C3.6 8.4 2 12 2 12s4 7 10 7a10 10 0 0 0 4.2-.9"/>';
const icon=n=>'<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[n]+'</svg>';

Object.assign(paths,{calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',power:'<path d="M12 2v10M6 5a9 9 0 1 0 12 0"/>',restore:'<path d="M3 12a9 9 0 1 1 3 7M3 5v7h7"/>',trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>'});
Object.assign(paths,{credit:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/>',history:'<path d="M3 12a9 9 0 1 1 3 7M3 5v7h7M12 7v5l3 2"/>',person:'<circle cx="12" cy="7" r="3"/><path d="M5 21v-3a7 7 0 0 1 14 0v3"/>',calculator:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 10h1m3 0h1m3 0h.1M8 14h1m3 0h1m3 0h.1M8 18h1m3 0h1m3 0h.1"/>',check:'<path d="m5 12 4 4L19 6"/>'});
Object.assign(paths,{filter:'<path d="M3 5h18l-7 8v5l-4 2v-7z"/>',sort:'<path d="M8 3v18m-4-4 4 4 4-4M16 21V3m-4 4 4-4 4 4"/>',bank:'<path d="m3 9 9-6 9 6M4 10h16M6 11v7m6-7v7m6-7v7M3 21h18"/>',cash:'<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M5 12h1m12 0h1"/>'});
const monthNames=["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"];
const monthLabelFor=p=>new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(p+"-01T00:00:00Z"));

function pickPeriod(yearly=false,onApply=value=>{setPeriod(value);show()}){
 const d=document.createElement("dialog");d.className="period-dialog";let y=Number(period.slice(0,4)),m=Number(period.slice(5));
 const draw=()=>{d.innerHTML='<h2>Pilih periode</h2><div class="period-year"><button type="button" data-prev aria-label="Tahun sebelumnya">'+icon("back")+'</button><input aria-label="Tahun" type="number" min="1900" max="9999" value="'+y+'"><button type="button" data-next aria-label="Tahun berikutnya">'+icon("chevron")+'</button></div><div class="period-grid">'+monthNames.map((n,i)=>'<button type="button" data-month="'+(i+1)+'" aria-pressed="'+(m===i+1)+'">'+n+'</button>').join("")+'</div><div class="period-footer"><button type="button" data-now>Bulan ini</button><button type="button" data-apply>Terapkan</button></div><button type="button" data-close>Batal</button>';
 const input=d.querySelector("input");const sync=()=>{if(!input.validity.valid||!input.value){showFieldError(input,"Masukkan tahun antara 1900 dan 9999.");return false}y=Number(input.value);return true};
 d.querySelector("[data-prev]").onclick=()=>{if(sync()){y=Math.max(1900,y-1);draw()}};
 d.querySelector("[data-next]").onclick=()=>{if(sync()){y=Math.min(9999,y+1);draw()}};
 d.querySelectorAll("[data-month]").forEach(b=>b.onclick=()=>{if(sync()){m=Number(b.dataset.month);draw()}});
 d.querySelector("[data-now]").onclick=()=>{const p=currentPeriod();y=Number(p.slice(0,4));m=Number(p.slice(5));draw()};
 if(yearly)d.querySelector(".period-grid").hidden=true;
 d.querySelector("[data-apply]").onclick=()=>{if(sync()){const value=String(y)+"-"+String(yearly?12:m).padStart(2,"0");d.close();onApply(value)}};
 d.querySelector("[data-close]").onclick=()=>d.close();};
 d.onclose=()=>d.remove();document.body.append(d);draw();d.showModal();
}
Object.assign(paths,{
 menuGrid:'<circle cx="6" cy="6" r="1.8"/><circle cx="12" cy="6" r="1.8"/><circle cx="18" cy="6" r="1.8"/><circle cx="6" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18" cy="12" r="1.8"/><circle cx="6" cy="18" r="1.8"/><circle cx="12" cy="18" r="1.8"/><circle cx="18" cy="18" r="1.8"/>',
 dashboardNav:'<rect x="3" y="3" width="10" height="10" rx="2"/><rect x="16" y="3" width="5" height="10" rx="1.5"/><rect x="3" y="16" width="5" height="5" rx="1.5"/><rect x="11" y="16" width="10" height="5" rx="1.5"/>',
 planNav:'<rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M8 10h8m-8 4h8m-8 4h5"/>',
 mortgageNav:'<path d="m2 11 10-8 10 8M5 10v11h14V10"/><circle cx="12" cy="14" r="2.2"/><path d="M12 16.2V21"/>',
 debtNav:'<circle cx="12" cy="7" r="4"/><path d="M10.5 7h3m-1.5-1.5v3M3 16h5l3 2h5a2 2 0 0 0 0-4h-4l-3-2H3m0 9h11l7-4"/>',
 savingNav:'<path d="M5 11a7 7 0 0 1 7-6h2l3-2v5l3 3h2v5h-3l-2 4h-3v-3H9v3H6l-2-5H2v-4z"/><path d="M9 8h4m4 3h.1"/>',
 distributionNav:'<rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/><path d="M12 7v5M5 17v-5h14v5"/>',
 reportsNav:'<path d="M5 3h10l4 4v14H5zM15 3v5h4M8 17v-4m4 4v-7m4 7v-5"/>',
 categoryNav:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 portfolioNav:'<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M8 6V3h8v3M3 12h18M10 12v2h4v-2"/>',
 splitNav:'<path d="M12 21V10M12 10 5 3M12 10l7-7M5 3v5M5 3h5M19 3h-5m5 0v5"/>',
 ratioNav:'<circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/><path d="m5 19 14-14"/>',
 obligationTab:'<path d="M4 5h16v14H4zM8 9h8m-8 4h4m4 4h1"/>',
 annualTab:'<path d="M3 20h18M5 17v-5m5 5V6m5 11V9m5 8V3"/>',
 assetTab:'<path d="M3 18h18M5 15l5-5 4 3 6-8m-5 0h5v5"/>',
 bankTransferTab:'<path d="M3 8h17l-4-4m4 4-4 4M21 16H4l4 4m-4-4 4-4"/>'
});
const menuIcons={dashboard:"dashboardNav",planning:"planNav",mortgage:"mortgageNav",allocation:"chart",distribution:"distributionNav",realization:"tx",debts:"debtNav","credit-cards":"credit",savings:"savingNav",reports:"reportsNav",master:"database",accounts:"bank",portfolios:"portfolioNav",settings:"settings"};
const subMenuIcons={master:"categoryNav",accounts:"bank",portfolios:"portfolioNav"};
const menuLink=(k,n,id)=>'<a href="#'+k+'" '+(k===id?'aria-current="page"':'')+'>'+icon(menuIcons[k])+'<span>'+esc(n)+'</span></a>';
const rp = (n) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n || 0);
async function api(path, method = "GET", body) {
  if(method!=="GET"&&method!=="HEAD")clearReadCache();
  const r = await fetch("/api/" + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers:{...(body?{"Content-Type":"application/json"}:{}),...(currentSettings?.profile?.id&&(!path.startsWith('auth/')||['auth/me','auth/change-password','auth/logout'].includes(path))&&path!=='system-status'?{'X-FinPlan-User':currentSettings.profile.id}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),
  });
  let j;
  try {
    j = await r.json();
  } catch {
    throw Error("Respons server tidak valid.");
  }
  if (!r.ok) {
    if(r.status===401||r.status===403||r.status===503)clearReadCache();
    const e = Error(uiMessage(j.error || "Belum berhasil. Silakan coba lagi."));
    e.status = r.status; e.code=j.code;
    if(j.code==="MAINTENANCE")displayMaintenance(j.error);
    if(j.code==='SESSION_CHANGED'){login();notify(e.message,'error');}
    else if(r.status===401&&currentSettings?.profile?.id&&(!path.startsWith('auth/')||['auth/me','auth/change-password','auth/logout'].includes(path))){login();}
    throw e;
  }
  if(!path.startsWith('auth/')||path==='auth/me')lastServerCheck=Date.now();
  if(method!=="GET"&&method!=="HEAD"){clearReadCache();successfulMutations++;}
  return j.data ?? j;
}
const get = (p) => {const selected=period,path=p+"?period="+encodeURIComponent(selected);return p==='categories'?cachedRead('categories',30000,()=>api(path)):p==='report-data'?readReportForPeriod({period:selected,userId:currentSettings?.profile?.id||'',cachedRead,load:v=>api('report-data?period='+encodeURIComponent(v))}):api(path);};
async function loadSettings(fresh){const hit=readCache.get('settings');if(fresh||!hit||hit.expires<=Date.now()){if(fresh)readCache.delete('settings');return cachedRead('settings',30000,()=>api('settings'));}const prior=await hit.promise;const live=await api('auth/me');if(live.user?.email!==prior.profile.email||live.user?.role!==prior.profile.role){clearReadCache();return cachedRead('settings',30000,()=>api('settings'));}return prior;}
const panel = (title, body) =>
  '<section class="panel"><h2>' + esc(title) + "</h2>" + body + "</section>";
const buttonGlyph=label=>/^(?:Tambah|\+|Buat)/i.test(label)?"plus":/^Ubah|^Koreksi/i.test(label)?"edit":/^Hapus/i.test(label)?"trash":/^Nonaktifkan/i.test(label)?"power":/^Aktifkan/i.test(label)?"restore":/^Bayar|^Terima|^Konfirmasi|^Terapkan/i.test(label)?"check":/^Salin/i.test(label)?"copy":/^Kembali|^Sebelumnya/i.test(label)?"back":/^Berikutnya|^Detail|^Lihat/i.test(label)?"chevron":/^Kalkulator/i.test(label)?"calculator":/^Pindahkan/i.test(label)?"tx":/^Unduh/i.test(label)?"download":null;
const btn=(id,label)=>{const glyph=buttonGlyph(label),tone=/^(Hapus|Nonaktifkan)/i.test(label)?" ui-danger":/^(Tambah|Buat|Bayar|Terima|Konfirmasi|Terapkan)/i.test(label)?" ui-primary":" ui-secondary";return '<button type="button" class="ui-action'+tone+'" data-action="'+esc(id)+'">'+(glyph?icon(glyph):"")+'<span>'+esc(label.replace(/^\+\s*/,""))+'</span></button>';};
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
const summaryCards = items=>'<section class="metrics editorial-metrics">'+items.map(([label,value,note])=>'<div class="metric"><small>'+esc(label)+'</small><strong>'+rp(value)+'</strong><small>'+esc(note)+'</small></div>').join("")+'</section>';
const heroCard=(label,value,note,tone)=>'<section class="panel editorial-hero '+tone+'"><small>'+esc(label)+'</small><strong class="amount">'+rp(value)+'</strong><p>'+esc(note)+'</p></section>';
const opt = (arr) => arr.map((x) => ({ id: x.id, name: x.name }));
const kinds = (arr) => arr.map((x) => ({ id: x, name: x }));
// Same available-minus-allocated calculation as the monthly plan; clamp only the calculator input.
const paymentGeneratedPlan=d=>!!d.obligation_id&&d.notes==='Histori KPR · realisasi pembayaran tercatat';
function planBudgetOverview(details,categories,plan){
  details=details.filter(d=>!paymentGeneratedPlan(d));
  const incomeIds=new Set(categories.filter(c=>c.kind==="INCOME").map(c=>c.id));
  const income=details.filter(d=>incomeIds.has(d.category_id)).reduce((n,d)=>n+d.planned_amount,0);
  const available=income+(plan?.carry_amount||0);
  const allocated=details.reduce((n,d)=>n+d.planned_amount,0)-income;
  return {available,allocated,remaining:available-allocated};
}
const num = (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw Error("Nominal tidak valid");
  return n;
};
const moneyNames=new Set(["amount","planned_amount","opening_balance","target_amount","principal","installment_amount","cost_basis"]);
const moneyRaw=v=>String(v).replace(/\./g,"").replace(",",".");
function formatMoneyInput(el){
 const raw=el.value.replace(/[^0-9,.-]/g,"").replace(/\./g,"");
 const neg=el.dataset.signed==="1"&&raw.startsWith("-")?"-":"";
 const parts=raw.replace(/-/g,"").split(",");
 el.value=neg+parts[0].replace(/\B(?=(\d{3})+(?!\d))/g,".")+(parts.length>1?","+parts.slice(1).join("").slice(0,2):"");
 el.setCustomValidity(parts.length>1&&Number(parts.slice(1).join(""))!==0?"Penyimpanan pecahan Rupiah belum didukung. Gunakan nominal bulat.":"");
}
function mountMoney(el){
 if(el.dataset.money)return;
 el.dataset.money="1";if(el.name==="opening_balance")el.dataset.signed="1";
 el.type="text";el.inputMode="text";el.removeAttribute("pattern");el.removeAttribute("min");el.removeAttribute("step");
 formatMoneyInput(el);el.addEventListener("input",()=>formatMoneyInput(el));
}
      function calculatorState(initial=0){
 let current=String(initial),stored=null,op=null,fresh=true;
 const round=n=>Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER/100?String(Math.round((n+Math.sign(n)*Number.EPSILON)*100)/100):"Error";
 const compute=()=>{if(op===null||stored===null||fresh)return;const n=Number(current);current=round(op==="+"?stored+n:op==="−"?stored-n:op==="×"?stored*n:n===0?NaN:stored/n);stored=null;op=null;fresh=true};
 return {get value(){return current},get expression(){return op===null?"":stored+" "+op},press(k){
 if(k==="AC"){current="0";stored=null;op=null;fresh=true}
 else if(k==="⌫"){if(!fresh)current=current.slice(0,-1)||"0"}
 else if(k==="%"){if(current==="Error")return;const n=Number(current);current=round(op==="+"||op==="−"?stored*n/100:n/100);fresh=false}
 else if(k==="="||k==="Simpan"){compute()}
 else if(["+","−","×","÷"].includes(k)){if(current==="Error")return;compute();if(current==="Error")return;stored=Number(current);op=k;fresh=true}
 else {if(fresh||current==="Error"){current="0";fresh=false}if(k===","){if(!current.includes("."))current+="."}else if(current.length<16)current=current==="0"?k:current+k}
 }};
}
function budgetCalculator(input){
 const d=document.createElement("dialog");d.className="fin-dialog budget-calculator";
 const state=calculatorState(input.value?Number(moneyRaw(input.value)):0),locked=input.readOnly||input.disabled;
 d.innerHTML='<div class="calc-head"><h2>Kalkulator</h2><button type="button" data-close aria-label="Tutup">'+icon("close")+'</button></div><div class="calc-screen"><small data-expression></small><output aria-live="polite" class="calc-display"></output></div><div class="calc-grid">'+["AC","⌫","%","÷","7","8","9","×","4","5","6","−","1","2","3","+","0",",","="].map(k=>'<button type="button" data-key="'+k+'">'+k+'</button>').join("")+'</div><small class="ui-calc-note">'+(locked?"Nominal tagihan terkunci. Perubahan nominal tidak dapat disimpan.":"Hasil boleh desimal; nominal yang disimpan harus rupiah bulat.")+'</small><div class="calc-footer"><button type="button" data-cancel>Batal</button><button type="button" data-key="Simpan">Simpan</button></div>';
 const format=v=>{const [whole,frac]=String(v).split(".");return whole.replace(/\B(?=(\d{3})+(?!\d))/g,".")+(frac!==undefined?","+frac:"")};
 const draw=()=>{d.querySelector("output").textContent=format(state.value);d.querySelector("[data-expression]").textContent=state.expression};
 d.querySelectorAll("[data-key]").forEach(b=>b.onclick=()=>{const k=b.dataset.key;state.press(k);draw();if(k==="Simpan"){const n=Number(state.value);if(!Number.isFinite(n)||n<0)return;if(input.readOnly||input.disabled){if(n===Number(moneyRaw(input.value))){d.close();return;}d.querySelector(".ui-calc-note").textContent="Nominal tagihan terkunci karena memiliki riwayat atau relasi. Hasil tidak dapat disimpan.";return;}input.value=state.value.replace(".",",");input.dispatchEvent(new Event("input",{bubbles:true}));d.close()}});
 d.querySelectorAll("[data-close],[data-cancel]").forEach(b=>b.onclick=()=>d.close());d.onclose=()=>d.remove();document.body.append(d);draw();d.showModal();
}

function debtCalculator(input){
 if(!input||input.dataset.debtCalc)return;
 input.dataset.debtCalc="1";mountMoney(input);
 const wrap=document.createElement("div");wrap.className="budget-input";input.before(wrap);wrap.append(input);
 const b=document.createElement("button");b.type="button";b.innerHTML=icon("calculator");b.title="Kalkulator";b.setAttribute("aria-label","Kalkulator");wrap.append(b);b.onclick=()=>budgetCalculator(input);
}
function dialog(title, fields, submit) {
  const d = document.createElement("dialog");
  d.className = "fin-dialog ui-dialog";
  const meta=dialogAction(title);
  d.setAttribute("aria-label",title);
  d.dataset.requestId = crypto.randomUUID();
  d.innerHTML =
    "<form><h2>" +
    esc(title) +
    "</h2>" +
    fields +
    '<p role="alert" data-dialog-error data-fin-validation></p><div class="actions"><button type="button" data-cancel>'+icon("close")+' Batal</button><button class="ui-confirm '+(meta.tone==="danger"?"ui-danger":"")+'">'+icon(meta.glyph)+' <span>'+esc(meta.label)+'</span></button></div></form>';
  document.body.append(d);
  const scanMoney=()=>d.querySelectorAll("input").forEach(el=>{if(moneyNames.has(el.name)||el.hasAttribute("data-amount"))mountMoney(el)});
  scanMoney();const fieldCount=d.querySelectorAll("input,select,textarea").length;d.dataset.dialogSize=fieldCount<=2?"s":fieldCount<=6?"m":"l";const observer=new MutationObserver(scanMoney);observer.observe(d,{childList:true,subtree:true});
  d.onclose = () => {observer.disconnect();d.remove()};
  d.querySelector("[data-cancel]").onclick = () => d.close();
  d.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button:not([type])");
    if (b.disabled) return;
    b.disabled = true;
    const before=successfulMutations;
    inlineMessage(d.querySelector("[data-dialog-error]"),"");
    try {
      const values=Object.fromEntries(new FormData(e.target));for(const k of moneyNames)if(k in values)values[k]=moneyRaw(values[k]);
      await submit(values);
      await show();
      d.close();
      if(successfulMutations>before)notify(meta.success,"success");
    } catch (err) {
      inlineMessage(d.querySelector("[data-dialog-error]"),err.message);
    } finally {
      b.disabled = false;
    }
  };
  d.showModal();
  return d;
}
function pageShell(id,detailBankId,content){
    const activeMenu=navGroup(id);
    const nav = mainMenu.map(([k,n])=>menuLink(k,n,activeMenu)).join("");
    const bottomMenu=[["dashboard","Beranda"],["planning","Rencana"],["distribution","Distribusi"],["reports","Laporan"]];
    const bottomIds=new Set(bottomMenu.map(([k])=>k));
    const bottom=bottomMenu.map(([k,n])=>menuLink(k,n,activeMenu)).join("");
    return '<div class="shell"><nav><div class="brand">finplan.<small>FINANCIAL PLANNING</small></div><small class="nav-label">MENU UTAMA</small>' +
      nav +
      '</nav><main class="content"><div class="dash module" data-module="' + id + '"><header><div><h1>' +
      (detailBankId ? "Detail Distribusi Dana" : id === "dashboard" ? "Beranda" : id === "reports" ? "Laporan Keuangan" : routes.find((x) => x[0] === id)[1]) +
      '</h1><p class="muted">'+esc(descriptions[id]||"Atur keuanganmu sesuai kebutuhan.")+'</p></div>'+(!["master","accounts","portfolios","settings"].includes(id)?'<div class="period-controls" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end">'+(id==="dashboard"?'<select id="dashboard-scope" aria-label="Jenis periode Beranda">'+[["ALL","Semua periode"],["YEAR","Tahunan"],["MONTH","Bulanan"]].map(([v,l])=>'<option value="'+v+'" '+(dashboardScope===v?'selected':'')+'>'+l+'</option>').join("")+'</select>':"")+((id==="dashboard"&&dashboardScope==="ALL")?"":'<button type="button" class="standard-icon" id="period-prev" aria-label="Periode sebelumnya">&lt;</button><button type="button" class="period period-trigger" id="period" aria-label="Pilih periode">'+icon("calendar")+'<span>'+esc(id==="dashboard"&&dashboardScope==="YEAR"||id==="reports"&&reportTab==="YEAR"?period.slice(0,4):monthLabelFor(period))+'</span></button><button type="button" class="standard-icon" id="period-next" aria-label="Periode berikutnya">&gt;</button>')+'</div>':"")+'</header>' +
      content +
      '</div></main><div class="menu-overlay" id="menu-overlay" hidden></div><div class="menu-sheet" id="menu-sheet" role="dialog" aria-label="Menu utama" hidden><div class="menu-sheet-heading"><strong>Menu utama</strong><button type="button" id="menu-close" aria-label="Tutup menu">'+icon("close")+'</button></div>' + nav + '</div><div class="mobile-nav" aria-label="Navigasi utama">'+bottom+'<button type="button" id="menu-toggle" aria-label="Buka menu lainnya" aria-controls="menu-sheet" aria-expanded="false" '+(!bottomIds.has(activeMenu)?'aria-current="page"':'')+'>'+icon("menuGrid")+'<span>Menu</span></button></div></div>';

}
function bindMobileMenu(){
    const toggle=root.querySelector("#menu-toggle"),sheet=root.querySelector("#menu-sheet"),overlay=root.querySelector("#menu-overlay");
    const setMenu=open=>{sheet.hidden=overlay.hidden=!open;toggle.setAttribute("aria-expanded",String(open));toggle.setAttribute("aria-label",open?"Tutup menu lainnya":"Buka menu lainnya");if(open)sheet.querySelector("#menu-close").focus({preventScroll:true});else if(document.activeElement&&sheet.contains(document.activeElement))toggle.focus({preventScroll:true});};
    sheet.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();setMenu(false);}});
    toggle.onclick=()=>setMenu(sheet.hidden);
    overlay.onclick=root.querySelector("#menu-close").onclick=()=>setMenu(false);
    sheet.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>setMenu(false)));

}
function finishPending(){
 root.classList.remove("fin-pending");
 root.removeAttribute("aria-busy");
 const content=root.querySelector(".content");if(content)content.inert=false;
}
function beginPending(id,detailBankId,renderKey){
 const current=root.querySelector(".shell");
 if(!current||root.dataset.renderedKey!==renderKey){
  const skeleton='<section class="fin-skeleton" aria-hidden="true"><div class="fin-skeleton-hero"><i></i><b></b><div><i></i><i></i></div></div><div class="fin-skeleton-metrics"><i></i><i></i></div><div class="fin-skeleton-panel"><i></i><i></i><i></i></div></section>';
  root.innerHTML=pageShell(id,detailBankId,skeleton);
  delete root.dataset.renderedKey;
  bindMobileMenu();
 }
 const content=root.querySelector(".content");if(content)content.inert=true;
 root.classList.add("fin-pending");root.setAttribute("aria-busy","true");
}
function login() {
  clearReadCache();++seq;finishPending();delete root.dataset.renderedKey;
  currentSettings=null;document.querySelectorAll('dialog').forEach(d=>{if(d.open)d.close();else d.remove();});applyTheme("LIGHT");
  resetPeriod();resetVisibility();
  root.innerHTML = auth();
  authMount();
  mountRecovery(root, api, login);

}
async function show() {
  const ticket = ++seq;
  const detailMatch = /^#distribution\/bank\/([^/?#]+)(?:\?period=(\d{4}-(?:0[1-9]|1[0-2]))&from=(planning|distribution))?$/.exec(location.hash);
  const detailBankId = detailMatch ? detailMatch[1] : null;
  const detailFrom = detailMatch?.[3] || "distribution";
  if(detailMatch?.[2])setPeriod(detailMatch[2]);
  const id = detailBankId ? "distribution" : routes.some((r) => r[0] === location.hash.slice(1))
    ? location.hash.slice(1)
    : "dashboard";
  try {
    if ((location.hash.startsWith("#reset=")||location.hash.startsWith("#verify="))) {
      login();
      return;
    }
    const renderKey=id+"|"+period+"|"+(detailBankId||"")+"|"+(id==="dashboard"?dashboardScope:"");
    beginPending(id,detailBankId,renderKey);
    const settings=await loadSettings(id==="settings");
    if(ticket!==seq)return;
    if(currentSettings?.profile?.id&&currentSettings.profile.id!==settings.profile.id){login();return;}
    currentSettings=settings;
    const [cats,reportData] = await Promise.all([["dashboard","settings"].includes(id)?Promise.resolve([]):get("categories"),id==="dashboard"&&dashboardScope==="ALL"?cachedRead("report-all:"+settings.profile.id,10000,()=>api("report-data?period="+encodeURIComponent(currentPeriod())+"&scope=all")):id==="dashboard"&&dashboardScope==="YEAR"?api("report-data?period="+period.slice(0,4)+"-12").then(x=>({...x,scope:"YEAR"})):["dashboard","reports"].includes(id)?get("report-data"):Promise.resolve(null)]);
    if (ticket !== seq) return;
    currentSettings=settings;applyTheme(settings.preferences.theme);
    const actions = {};
    const action = (key, label, fn) => {
      actions[key] = fn;
      const glyph=({"Ubah":"edit","Ubah kategori":"edit","Nonaktifkan":"power","Aktifkan":"restore","+ Isi":"plus","Hapus":"trash"}[label]);
      return glyph?'<button type="button" class="master-icon standard-icon '+glyph+'" data-action="'+esc(key)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+icon(glyph)+'</button>':btn(key,label);
    };
    const edit = (resource, x, fields, convert) =>
      dialog(x ? "Ubah" : "Tambah", fields, async (v) =>
        api(resource + (x ? "/" + x.id : ""), x ? "PATCH" : "POST", convert(v)),
      );
    const del = (resource, x) =>
      dialog("Hapus "+({obligations:"kewajiban","plan-details":"anggaran"}[resource]||"data"), "<p>Hapus data ini? "+esc(x.name || "")+"</p><p class=\"muted\">"+(resource==="plan-details"?"Distribusi yang belum ditransfer akan ikut dihapus. Anggaran dengan realisasi, perpindahan anggaran, atau histori transfer tetap dilindungi.":"Data yang masih terhubung dapat ditolak oleh sistem.")+"</p>", () =>
        api(resource + "/" + x.id, "DELETE"),
      );
    let content = "";
    const remainingDebt=o=>Math.max(0,o.principal-(o.installment_amount||0)*(o.opening_paid_installments||0)-(o.paid_amount||0));
    const debtInstallment=o=>{
      const left=remainingDebt(o),a=o.installment_amount;
      if(!a||!o.tenor)return left;
      const paid=(o.opening_paid_installments||0)*a+(o.paid_amount||0);
      return paid>=(o.tenor-1)*a?left:Math.min(left,a-(paid%a));
    };
    function splitSummary(items,total){
      if(!items.length||!Number.isSafeInteger(total)||total<0)return "";
      const full=items.reduce((n,x)=>n+BigInt(x.amount),0n);if(!full)return "";
      let cumulative=0n,previous=0n;const people=new Map();
      for(const x of items){cumulative+=BigInt(x.amount);const next=BigInt(total)*cumulative/full;const v=Number(next-previous);previous=next;
        const key=x.participant_name.trim().toLocaleLowerCase("id-ID"),old=people.get(key)||{name:x.participant_name,amount:0,rows:[]};
        old.amount+=v;old.rows.push({name:x.description||"Tagihan",amount:v});people.set(key,old);}
      return '<details class="category-group"><summary><strong>Rincian pembagian · '+people.size+' orang</strong><span>'+rp(total)+'</span></summary><div class="category-body">'+[...people.values()].map(x=>'<div class="plan-line"><div><strong>'+esc(x.name)+'</strong>'+x.rows.map(r=>'<small>'+esc(r.name)+' · '+rp(r.amount)+'</small>').join("")+'</div><strong>'+rp(x.amount)+'</strong></div>').join("")+'</div></details>';
    }
    const debtDateLabel=d=>displayDate(d,"Tanpa jatuh tempo");
    const debtPaidCount=o=>o.tenor&&o.installment_amount?remainingDebt(o)===0?o.tenor:Math.min(o.tenor-1,Math.floor(Math.max(0,o.principal-remainingDebt(o))/o.installment_amount)):0;
    const debtNextDate=o=>{
      if(!o.due_date||remainingDebt(o)===0)return null;
      if(!o.installment_amount||!o.tenor)return o.due_date;
      const [y,m,d]=o.due_date.split("-").map(Number),index=y*12+m-1+debtPaidCount(o),year=Math.floor(index/12),month=index%12+1;
      return year+"-"+String(month).padStart(2,"0")+"-"+String(Math.min(d,new Date(Date.UTC(year,month,0)).getUTCDate())).padStart(2,"0");
    };
    async function integratedDebtPay(o,positions,selected){
      const accounts=(await get("accounts")).filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind));
      let choices=cats.filter(c=>c.active&&c.parent_id&&!cats.some(z=>z.active&&z.parent_id===c.id)&&cats.some(p=>p.id===c.parent_id&&p.active)&&(o.account_id?c.id===o.portfolio_category_id&&["SAVING","INVESTMENT"].includes(c.kind):c.kind==="OBLIGATION"&&paymentCategoryAllowed(c.name,o.kind)));
      if(o.kind==="DEBT"&&!o.account_id){const loan=choices.filter(c=>c.name.trim().toLowerCase()==="pinjaman");if(loan.length)choices=loan;}
      if(!choices.length||!accounts.length){const d=dialog("Lengkapi Master Data",'<p>'+(!choices.length?"Tambahkan subkategori kewajiban aktif atau hubungkan portofolio ke subkategori.":"Tambahkan rekening tujuan aktif.")+'</p><p><a href="'+(!choices.length?'#master':'#accounts')+'">Buka Master Data</a></p>',async()=>{});d.querySelector(".actions button:not([type])").remove();d.querySelector("[data-cancel]").textContent="Tutup";d.querySelector("a").onclick=()=>d.close();return d;}
      const preferred=choices.length===1?choices[0].id:selected?.category_id||positions.find(x=>x.obligation_id===o.id)?.category_id||o.portfolio_category_id||choices.find(c=>c.name.toLowerCase()===o.name.toLowerCase())?.id||(o.kind==="CREDIT_CARD"?choices.find(c=>dedicatedPaymentCategory(c.name,o.kind))?.id:null);
      const next=debtNextDate(o),[y,m]=period.split("-").map(Number),day=Math.min(Number(next?.slice(8,10)||o.due_date?.slice(8,10)||1),new Date(Date.UTC(y,m,0)).getUTCDate());
      const initialDate=period+"-"+String(day).padStart(2,"0"),left=remainingDebt(o);
      const d=dialog("Bayar · "+o.name,
        '<div class="debt-pay-summary"><small>Sisa utang</small><strong>'+rp(left)+'</strong>'+(o.installment_amount?'<small>Cicilan '+(Math.min(o.tenor,debtPaidCount(o)+1))+' / '+o.tenor+'</small>':'')+'</div>'+
        select("category_id","Kategori / subkategori",[{id:"",name:"Pilih subkategori"},...choices.map(c=>({id:c.id,name:catName(c.parent_id)+" / "+c.name}))],choices.some(c=>c.id===preferred)?preferred:"")+
        select("account_id","Bank",[{id:"",name:"Pilih bank"},...accounts.map(a=>({id:a.id,name:a.name+(a.account_number?" · "+a.account_number:"")}))])+
        field("transaction_date","Tanggal pembayaran","date",initialDate)+field("amount","Nominal pembayaran (Rp)","number",debtInstallment(o))+
        '<div class="debt-pay-preview"><p data-debt-preview></p><small data-pay-period></small></div><p class="debt-pay-note"><span>✓</span> Pembayaran otomatis masuk ke Rencana Bulanan dan Distribusi Dana sesuai tanggal bayar, lho!</p>',
        async v=>{const amount=num(v.amount);if(!v.category_id||!v.account_id||!amount||amount>left)throw Error("Pilih subkategori, bank dan nominal sesuai sisa utang.");if(!v.transaction_date)throw Error("Pilih tanggal pembayaran.");
          await api(o.kind==="CREDIT_CARD"?"card-pay":"debt-pay","POST",{obligation_id:o.id,category_id:v.category_id,account_id:v.account_id,transaction_date:v.transaction_date,amount,idempotency_key:d.dataset.requestId});});
      d.classList.add("debt-form","debt-integrated-pay");
      const category=d.querySelector("[name=category_id]"),bank=d.querySelector("[name=account_id]"),date=d.querySelector("[name=transaction_date]"),amount=d.querySelector("[name=amount]");
      category.required=true;bank.required=true;date.required=true;if(o.start_date)date.min=o.start_date;
      const sync=()=>{const v=Number(moneyRaw(amount.value));d.querySelector("[data-debt-preview]").textContent="Sisa setelah pembayaran: "+rp(Math.max(0,left-(Number.isFinite(v)?v:0)));const p=date.value.slice(0,7);d.querySelector("[data-pay-period]").textContent=/^\d{4}-\d{2}$/.test(p)?"Masuk periode "+monthLabelFor(p):"";};
      debtCalculator(amount);date.onchange=sync;amount.addEventListener("input",sync);sync();
      d.querySelector(".actions button:not([type])").textContent="Bayar";
      return d;
    }
    function payDebt(o,positions,plan,selected){
      if(["DEBT","CREDIT_CARD"].includes(o.kind))return integratedDebtPay(o,positions,selected);
      const receipt=o.kind==="RECEIVABLE",left=remainingDebt(o);
      const eligible=positions.filter(d=>o.account_id&&o.kind==="DEBT"?!d.obligation_id&&d.category_id===o.portfolio_category_id:d.obligation_id===o.id||!d.obligation_id&&cats.find(c=>c.id===d.category_id)?.kind==="OBLIGATION");
      const exact=eligible.filter(d=>d.obligation_id===o.id||o.account_id&&d.category_id===o.portfolio_category_id),defaultId=selected?.id||(exact.length===1?exact[0].id:"");
      const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const d=dialog((receipt?"Terima piutang · ":"Bayar · ")+o.name,
        '<p>Sisa '+(receipt?'piutang':'kewajiban')+': <strong>'+rp(left)+'</strong></p>'+
        (o.installment_amount?'<p class="muted">Cicilan berkala '+rp(o.installment_amount)+' · '+o.tenor+' bulan</p>':'')+
        field("transaction_date","Tanggal pembayaran","date",today.slice(0,7)===period?today:period+"-01")+
        field("amount","Nominal pembayaran","number",debtInstallment(o))+
        (receipt?"":'<div data-debt-plan>'+select("plan_detail_id","Pos anggaran",[{id:"",name:"Di luar rencana"},...eligible.map(d=>({id:d.id,name:catName(d.category_id)+" · "+rp(d.planned_amount)}))],defaultId)+'</div>')+
        '<p data-debt-preview class="muted"></p>',
        v=>api("obligation-payments","POST",{obligation_id:o.id,amount:num(v.amount),transaction_date:v.transaction_date,plan_detail_id:receipt?null:v.plan_detail_id||null,idempotency_key:d.dataset.requestId}));
      const date=d.querySelector("[name=transaction_date]"),amount=d.querySelector("[name=amount]"),planBox=d.querySelector("[data-debt-plan]"),preview=d.querySelector("[data-debt-preview]");
      const sync=()=>{if(planBox){const sel=planBox.querySelector("select");planBox.hidden=date.value.slice(0,7)!==period||plan?.status==="CLOSED";sel.disabled=planBox.hidden;if(planBox.hidden)sel.value="";}
        const value=Number(moneyRaw(amount.value));preview.textContent="Sisa setelah pembayaran: "+rp(Math.max(0,left-(Number.isFinite(value)?value:0)));};
      debtCalculator(amount);date.addEventListener("change",sync);amount.addEventListener("input",sync);sync();
      return d;
    }
    const catName = (id) => cats.find((c) => c.id === id)?.name || "—";
    const assetTypeLabel=a=>a.portfolio_category_id&&cats.some(c=>c.id===a.portfolio_category_id)?catName(cats.find(c=>c.id===a.portfolio_category_id)?.parent_id||a.portfolio_category_id):({TABUNGAN:"Tabungan",SAHAM:"Saham",REKSA_DANA:"Reksa dana",EMAS:"Emas",DEPOSITO:"Deposito",OBLIGASI:"Obligasi",LAINNYA:"Lainnya"}[a.portfolio_type]||(a.kind==="SAVING"?"Tabungan":"Belum diklasifikasi"));
    async function distributionPanels(mode){
      const [plans,details,accounts,dist,defaults,audit,adjustments]=await Promise.all([get("plans"),get("plan-details"),get("accounts"),get("distributions"),get("distribution-defaults"),get("distribution-audit"),get("distribution-adjustments")]);
      const obligations=details.some(d=>d.obligation_id)?await get("obligations"):[];
      const p=plans[0],eligible=details.filter(d=>!paymentGeneratedPlan(d)&&cats.find(c=>c.id===d.category_id)?.kind!=="INCOME");
      const targets=accounts.filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind));
      const sum=xs=>xs.reduce((n,x)=>n+x.amount,0),budget=eligible.reduce((n,x)=>n+x.planned_amount,0),allocated=sum(dist),sent=sum(dist.filter(x=>x.transferred_on));
      const detailMap=new Map(details.map(d=>[d.id,d])),catMap=new Map(cats.map(c=>[c.id,c])),obMap=new Map(obligations.map(o=>[o.id,o])),distMap=new Map();for(const x of dist){if(!distMap.has(x.plan_detail_id))distMap.set(x.plan_detail_id,[]);distMap.get(x.plan_detail_id).push(x);}
      const entriesFor=id=>distMap.get(id)||[];
      const overallocated=eligible.reduce((n,d)=>n+Math.max(0,sum(entriesFor(d.id))-d.planned_amount),0);
      const titleFor=d=>obMap.get(d?.obligation_id)?.name||catName(d?.category_id);
      const money=n=>'<span data-dist-money="'+esc(rp(n))+'">'+(distVisible?rp(n):"Rp ••••••")+'</span>';
      const eye=()=>'<button type="button" class="standard-icon" data-dist-eye aria-label="'+(distVisible?"Sembunyikan":"Tampilkan")+' nominal" aria-pressed="'+distVisible+'">'+icon(distVisible?"eye":"eyeOff")+'</button>';
      const stamp=t=>displayStamp(t,settings.profile.timezone||"Asia/Jakarta");
      const endpoint="distributions?period="+encodeURIComponent(period),itemEndpoint=x=>"distributions/"+x.id+"?period="+encodeURIComponent(period);
      const defaultFor=c=>{const keys=[defaults.find(x=>x.category_id===c?.id)?.account_id,defaults.find(x=>x.category_id===c?.parent_id)?.account_id];return keys.find(key=>targets.some(a=>a.id===key))||"";};
      const setDefault=c=>dialog("Rekening bawaan · "+c.name,select("account_id","Rekening tujuan",[{id:"",name:"Tanpa rekening bawaan"},...targets],defaults.find(x=>x.category_id===c.id)?.account_id||""),v=>api("distribution-defaults","POST",{category_id:c.id,account_id:v.account_id}));
      const add=(d,c)=>dialog("Distribusi "+(d?catName(d.category_id):c.name),select("account_id","Rekening tujuan",[{id:"",name:"Pilih rekening"},...targets],defaultFor(d?cats.find(x=>x.id===d.category_id):c))+(d?'<label>Nominal (kosong = seluruh sisa)<input name="amount" type="number" min="1" step="1"></label>':'<p>Seluruh sisa anggaran kategori dan subkategori akan dialokasikan.</p>'),v=>api(endpoint,"POST",{account_id:v.account_id,amount:v.amount?num(v.amount):null,...(d?{detail_id:d.id}:{category_id:c.id})}));
      const open=p&&p.status!=="CLOSED";
      const instructions=adjustments.filter(j=>j.kind==="POOL_INSTRUCTION"),pendingInstructions=instructions.filter(j=>j.status==="PENDING"),events=adjustments.filter(j=>j.kind!=="POOL_INSTRUCTION");
      const pool=new Map();for(const j of events){pool.set(j.account_id,(pool.get(j.account_id)||0)+(j.kind==="RELEASE"?j.amount:-j.amount));if(j.kind==="POOL_TRANSFER")pool.set(j.target_account_id,(pool.get(j.target_account_id)||0)+j.amount);}
      const freePool=new Map(pool);for(const j of pendingInstructions)freePool.set(j.account_id,(freePool.get(j.account_id)||0)-j.amount);
      const availableSources=[...freePool].filter(([id,n])=>n>0).map(([id,n])=>({id,name:(accounts.find(a=>a.id===id)?.name||"Rekening asal")+" · "+rp(n)}));
      const reuse=(x,source=null,suggested=null)=>{const initial=source||availableSources.find(a=>a.id===x.account_id)?.id||availableSources[0]?.id;return dialog("Gunakan sisa dana",'<p>Rekening tujuan: <strong>'+esc(x.account_name)+'</strong></p>'+select("source_account_id","Rekening asal",availableSources,initial)+field("amount","Nominal","number",suggested??Math.min(x.amount,freePool.get(initial)||0))+'<p class="muted">Jika rekening berbeda, lanjutkan hanya setelah uang benar-benar dipindahkan. Jika sama, tidak perlu transfer ulang.</p><label><input type="checkbox" name="confirmed_move"> Saya sudah melakukan transfer jika rekening berbeda.</label>',v=>api("distribution-adjustments?period="+encodeURIComponent(period),"POST",{distribution_id:x.id,source_account_id:v.source_account_id,target_account_id:x.account_id,amount:num(v.amount),expected_amount:x.amount,confirmed_move:!!v.confirmed_move}));};
      const movePool=(source,balance)=>{
        const destinations=targets.filter(a=>a.id!==source),sourceName=accounts.find(a=>a.id===source)?.name||"Rekening asal",requestId=crypto.randomUUID();
        return dialog("Buat instruksi transfer · "+sourceName,'<p>Rekening asal: <strong>'+esc(sourceName)+'</strong> · Dana bebas <strong>'+rp(balance)+'</strong></p>'+select("target_account_id","Rekening tujuan",[{id:"",name:"Pilih rekening tujuan"},...destinations],"")+field("amount","Nominal","number",balance)+'<label>Keterangan (opsional)<input name="notes" maxlength="500" placeholder="Misalnya pengembalian ke rekening utama"></label><p class="muted">Instruksi akan muncul di daftar transfer. Konfirmasi setelah transfer selesai di aplikasi bank.</p>',v=>api("distribution-adjustments?period="+encodeURIComponent(period),"POST",{operation:"PLAN_POOL_TRANSFER",source_account_id:source,target_account_id:v.target_account_id,amount:num(v.amount),notes:v.notes,idempotency_key:requestId}));
      };
      const moveAction=(id,n,key)=>open&&n>0&&targets.some(a=>a.id!==id)?action("move-pool-"+key,"Pindahkan dana",()=>movePool(id,n)):"";
      const instructionEndpoint="distribution-adjustments?period="+encodeURIComponent(period);
      const confirmInstruction=j=>dialog("Konfirmasi transfer",'<p>'+esc(j.account_name||"Rekening asal")+' → '+esc(j.target_account_name||"Tujuan")+' · <strong>'+rp(j.amount)+'</strong></p><p>Pastikan dana telah ditransfer melalui aplikasi bank.</p>',()=>api(instructionEndpoint,"POST",{operation:"CONFIRM_POOL_INSTRUCTION",idempotency_key:j.id,confirmed_move:true}));
      const cancelInstruction=j=>dialog("Batalkan instruksi",'<p>Batalkan rencana pemindahan dana ini? Dana akan kembali tersedia di rekening asal.</p>',()=>api(instructionEndpoint,"POST",{operation:"CANCEL_POOL_INSTRUCTION",idempotency_key:j.id}));
      const reuseAction=x=>open&&!x.transferred_on&&availableSources.length?action("reuse-"+x.id,"Gunakan sisa dana",()=>reuse(x)):"";
      const editDist=x=>dialog("Ubah distribusi",select("account_id","Rekening tujuan",[{id:"",name:"Pilih rekening"},...targets],x.account_id)+field("amount","Nominal","number",x.amount),v=>api(itemEndpoint(x),"PATCH",{account_id:v.account_id,amount:num(v.amount),expected_account_id:x.account_id,expected_amount:x.amount}));
      const groups=cats.filter(c=>!c.parent_id&&c.kind!=="INCOME").map(c=>{
        const ds=eligible.filter(d=>d.category_id===c.id||cats.find(x=>x.id===d.category_id)?.parent_id===c.id).sort((a,b)=>cats.findIndex(x=>x.id===a.category_id)-cats.findIndex(x=>x.id===b.category_id));
        if(!ds.length)return "";
        return '<details class="category-group"><summary><strong>'+esc(c.name)+'</strong>'+icon("chevron")+'</summary><div class="category-body">'+(targets.length?action("default-"+c.id,"Rekening bawaan",()=>setDefault(c)):"")+(open&&targets.length?action("all-"+c.id,"Distribusi seluruh kategori",()=>add(null,c)):"")+ds.map(d=>{
          const xs=entriesFor(d.id),left=d.planned_amount-sum(xs);
          return '<div class="plan-line"><div><strong>'+esc(titleFor(d))+'</strong><small>Anggaran '+money(d.planned_amount)+' · Sisa '+money(left)+'</small>'+(left<0?'<p role="alert">Distribusi melebihi anggaran sebesar '+money(-left)+'. Riwayat transfer tetap tersimpan.</p>':'')+(targets.length?action('default-detail-'+d.id,'Rekening bawaan',()=>setDefault(cats.find(x=>x.id===d.category_id))):'')+xs.map(x=>'<div class="distribution-entry"><span>'+esc(x.account_name)+(x.account_number?' · '+esc(x.account_number):'')+' · '+money(x.amount)+' · '+(x.transferred_on?'Dana tersedia':'Belum transfer')+'</span>'+(open&&!x.transferred_on?(targets.length?action("edit-dist-"+x.id,"Ubah",()=>editDist(x)):"")+action("remove-"+x.id,"Hapus",()=>dialog("Hapus distribusi","<p>Hapus alokasi ini?</p>",()=>api(itemEndpoint(x),"DELETE")))+reuseAction(x):"")+'</div>').join("")+'</div>'+(open&&left>0&&targets.length?action("add-dist-"+d.id,"+ Distribusi",()=>add(d,null)):"")+'</div>';
        }).join("")+'</div></details>';
      }).join("");
      const bankModel=bankAllocationBreakdown(accounts,dist,budget);
      const bankSegments=bankDonutSegments(bankModel.rows);const allBanks=[...bankModel.rows,...accounts.filter(a=>!bankModel.rows.some(b=>b.id===a.id)&&(pool.has(a.id)||audit.some(v=>v.account_id===a.id))).map(a=>({id:a.id,name:a.name,total:0,transferred:0,pending:0,percentage:0,transferPercentage:0,entries:[]}))];
      const net=distributionNetting(allBanks.map(b=>({...b,active:targets.some(a=>a.id===b.id)})),pool,pendingInstructions);
      const netById=new Map(net.rows.map(b=>[b.id,b]));
      const readyRegular=bank=>netById.get(bank.id)?.regular===bank.pending;
      const applyRoute=(source,target,amount)=>{const bank=allBanks.find(b=>b.id===target),same=source===target,from=accounts.find(a=>a.id===source)?.name||"Rekening",requestId=crypto.randomUUID();
        return dialog(same?"Gunakan dana pada rekening yang sama":"Konfirmasi transfer antarbank",'<p>'+esc(from)+(same?"":' → '+esc(bank.name))+' · <strong>'+rp(amount)+'</strong></p><p>'+(same?"Dana sudah berada di rekening ini, tidak perlu transfer ulang.":"Lanjutkan hanya jika dana ini benar-benar sudah ditransfer melalui aplikasi bank.")+'</p>',()=>api(instructionEndpoint,"POST",{operation:"APPLY_NET",source_account_id:source,target_account_id:target,amount,expected_pending:bank.pending,idempotency_key:requestId,confirmed_move:!same}));};
      const showBankDetail=bankId=>{
        location.hash="distribution/bank/"+encodeURIComponent(bankId)+"?period="+period+"&from="+(mode==="planning"?"planning":"distribution");
      };
      const percentLabel=n=>n.toLocaleString("id-ID",{maximumFractionDigits:1})+"%";
      const confirmBank=bank=>dialog("Konfirmasi transfer · "+bank.name,
        '<p>Apakah transfer ke <strong>'+esc(bank.name)+'</strong> sebesar <strong>'+rp(bank.pending)+'</strong> sudah dilakukan?</p><p class="muted">Konfirmasi ini mencatat transfer baru. Jika masih ada sisa dana di rekening, gunakan menu Gunakan sisa dana terlebih dahulu agar tidak menghitung transfer dua kali. Saldo bank dan realisasi tidak berubah otomatis.</p>',
        ()=>api("distributions/bank?period="+encodeURIComponent(period),"PATCH",{account_id:bank.id,expected_amount:bank.pending}));
      const cancelTransfer=(bank,x)=>dialog("Batalkan konfirmasi transfer",
        '<p>Batalkan konfirmasi '+rp(x.amount)+' pada '+esc(bank.name)+'?</p><p class="muted">Riwayat koreksi tetap disimpan. Jika uang benar-benar sudah ditransfer, catat koreksi saldo secara terpisah.</p>',
        ()=>api(itemEndpoint(x),"PATCH",{cancel_transfer:true,expected_transferred_on:x.transferred_on}));
      const circumference=2*Math.PI*79;
      const donut=bankSegments.length?'<div class="dist-ring"><svg class="dist-donut" viewBox="0 0 210 210" role="img" aria-label="Komposisi distribusi per rekening"><circle cx="105" cy="105" r="79" fill="none" stroke="#e8eef6" stroke-width="25"/>'+bankSegments.map(b=>'<circle cx="105" cy="105" r="79" fill="none" stroke="'+b.color+'" stroke-width="25" stroke-dasharray="'+Math.max(0,b.fraction*circumference-(bankSegments.length>1?2:0)).toFixed(3)+' '+circumference.toFixed(3)+'" stroke-dashoffset="'+(-b.start*circumference).toFixed(3)+'" transform="rotate(-90 105 105)"/>').join("")+'</svg><div class="dist-ring-center"><small>Distribusi</small><strong>'+money(allocated)+'</strong></div></div>':'<div class="dist-chart-empty"><strong>0%</strong><small>Belum ada alokasi rekening</small></div>';
      const bankIconAction=(key,label,glyph,fn,extra="")=>{actions[key]=fn;return '<button type="button" class="bank-ui-icon '+extra+'" data-action="'+esc(key)+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+icon(glyph)+'</button>';};
      const filterOptions=[{id:"ALL",name:"Semua rekening"},{id:"DONE",name:"Sudah transfer"},{id:"PARTIAL",name:"Sebagian transfer"},{id:"PENDING",name:"Belum selesai transfer"}];
      const sortOptions=[{id:"DESC",name:"Nominal terbesar"},{id:"ASC",name:"Nominal terkecil"},{id:"NAME",name:"Nama A–Z"}];
      const filterButton=bankIconAction("bank-filter","Filter status transfer","filter",()=>dialog("Filter rekening",select("filter","Status transfer",filterOptions,bankFilter),v=>{bankFilter=v.filter;}),bankFilter!=="ALL"?"selected":"");
      const sortButton=bankIconAction("bank-sort","Urutkan rekening","sort",()=>dialog("Urutkan rekening",select("sort","Urutan",sortOptions,bankSort),v=>{bankSort=v.sort;}),bankSort!=="DESC"?"selected":"");
      const displayedBanks=bankSegments.filter(b=>bankFilter==="ALL"||bankFilter==="DONE"&&b.pending===0||bankFilter==="PARTIAL"&&b.pending>0&&b.transferred>0||bankFilter==="PENDING"&&b.pending>0).sort((a,b)=>bankSort==="NAME"?a.name.localeCompare(b.name,"id"):bankSort==="ASC"?a.total-b.total:b.total-a.total);
      const copyValue=(key,value,label)=>{actions[key]=async()=>{await navigator.clipboard.writeText(String(value));notify(label+" berhasil.","success");};return '<button type="button" class="bank-ui-icon dist-copy" data-action="'+esc(key)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+icon("copy")+'</button>';};
      const accountLine=(account,key)=>account?.account_number?'<small class="dist-account-number">'+esc(account.account_number)+copyValue("copy-number-"+key,account.account_number,"Salin nomor rekening")+'</small>':'';
      const compactRows=displayedBanks.map(bank=>{
        const stat=bank.pending===0?"Sudah transfer":bank.transferred>0?"Sebagian transfer":"Belum transfer";
        const tone=bank.pending===0?"done":bank.transferred>0?"partial":"pending",account=accounts.find(a=>a.id===bank.id);
        const glyph=account?.kind==="BANK"?"bank":account?.kind==="CASH"?"cash":"wallet";
        const detail=bankIconAction("bank-ui-detail-"+bank.id,"Detail "+bank.name,"chevron",()=>showBankDetail(bank.id));
        return '<article class="bank-ui-row dist-compact"><div class="bank-ui-main"><span class="bank-ui-mark" style="--bank-color:'+bank.color+'">'+icon(glyph)+'</span><div class="bank-ui-name"><strong>'+esc(bank.name)+'</strong>'+accountLine(account,bank.id)+'<small>'+bank.entries.length+' alokasi'+(account&&!account.active?' · Nonaktif':'')+'</small></div><div class="bank-ui-amount"><strong>'+money(bank.total)+'</strong><small>'+percentLabel(bank.percentage)+'</small></div>'+detail+'</div><div class="dist-bank-progress" role="progressbar" aria-label="Progres transfer '+esc(bank.name)+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+Math.round(bank.transferPercentage)+'"><span style="width:'+bank.transferPercentage.toFixed(2)+'%"></span></div><div class="bank-ui-statusline"><span class="bank-ui-status '+tone+'">'+stat+'</span><small>Belum terdanai <strong>'+money(bank.pending)+'</strong></small></div>'+'</article>';
      }).join("");
      const summary=distributionSummary(allocated,sent,net);
      const unallocated=eligible.reduce((n,d)=>n+Math.max(0,d.planned_amount-sum(entriesFor(d.id))),0);
      const metric=(label,value,tone="")=>'<span class="dist-hero-metric '+tone+'"><small>'+esc(label)+'</small><b>'+money(value)+'</b></span>';
      const progressSegments=summary.segments.filter(s=>s.amount>0).map(s=>'<i class="dist-progress-'+s.key+'" style="width:'+s.percent.toFixed(4)+'%" aria-hidden="true"></i>').join("");
      const progressLabel=percentLabel(summary.confirmedPct)+' terkonfirmasi'+(summary.cross+summary.local>0?' · '+percentLabel(summary.adjustmentPct)+' penyesuaian':'');
      const hasReview=summary.difference!==0||overallocated>0;
      const statusText=hasReview?"Periksa selisih alokasi.":allocated===0?"Belum ada alokasi rekening.":unallocated>0?"Masih ada anggaran yang belum dialokasikan.":summary.regular>0||summary.cross>0?"Masih ada transfer yang perlu diselesaikan.":summary.local>0?"Seluruh kebutuhan dana tercatat tersedia; konfirmasi penyesuaian internal.":"Seluruh alokasi telah terkonfirmasi.";
      const statusTone=!hasReview&&allocated>0&&unallocated===0&&summary.regular===0&&summary.cross===0?"done":"pending";
      const hero='<section class="debt-hero dist-hero"><div class="dist-hero-head"><small>Total distribusi dana</small>'+eye()+'</div><strong class="dist-hero-total">'+money(allocated)+'</strong><div class="dist-hero-grid dist-hero-primary">'+metric("Alokasi terkonfirmasi",summary.confirmed,"dist-metric-confirmed")+metric("Penyesuaian internal",summary.local,summary.local>0?"dist-metric-adjust":"")+(summary.cross>0?metric("Penyesuaian antarbank",summary.cross,"dist-metric-adjust"):"")+(summary.difference!==0?metric("Selisih data",summary.difference,"dist-metric-adjust"):"")+'</div><div class="dist-hero-progress" role="progressbar" aria-label="Alokasi terkonfirmasi" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+summary.confirmedPct.toFixed(1)+'">'+progressSegments+'</div><small class="dist-hero-progress-label">'+esc(progressLabel)+'</small><div class="dist-hero-grid dist-hero-secondary">'+metric("Transfer reguler tersisa",summary.regular,summary.regular>0?"dist-metric-adjust":"dist-metric-zero")+metric("Belum dialokasikan",unallocated,unallocated>0?"dist-metric-adjust":"dist-metric-zero")+(budget!==allocated?metric("Total anggaran",budget):"")+'</div><p class="dist-hero-status '+statusTone+'">'+icon(statusTone==="done"?"check":"history")+'<span>'+esc(statusText)+'</span></p></section>';
      const latestAudit=new Map();for(const v of audit)if(!latestAudit.has(v.distribution_id))latestAudit.set(v.distribution_id,v);
      const cancelledCandidates=dist.filter(x=>!x.transferred_on&&latestAudit.get(x.id)?.event==="CANCELLED"&&latestAudit.get(x.id).account_id===x.account_id&&latestAudit.get(x.id).amount<=x.amount);
      const restorePanel=cancelledCandidates.length?panel("Periksa transfer sebelumnya",'<p class="muted">Konfirmasi awal pernah dibatalkan. Jika uang masih berada di rekening tujuan, pulihkan nominal awal agar tidak ditransfer ulang.</p>'+cancelledCandidates.map(x=>{const a=latestAudit.get(x.id);return '<div class="dist-audit-row"><span>'+esc(x.account_name)+' · '+esc(titleFor(detailMap.get(x.plan_detail_id)))+'</span><strong>'+money(a.amount)+'</strong>'+(open?action("restore-"+x.id,"Dana masih di rekening",()=>dialog("Pulihkan konfirmasi awal",'<p>Pastikan '+rp(a.amount)+' masih ada di rekening '+esc(x.account_name)+' dan belum dikembalikan atau digunakan untuk pos lain.</p><p>Hanya nominal awal yang dipulihkan; tambahan anggaran tetap belum ditransfer.</p>',()=>api(instructionEndpoint,"POST",{operation:"RESTORE_CANCELLED_TRANSFER",distribution_id:x.id,audit_id:a.id,expected_amount:x.amount,amount:a.amount,confirmed_still_held:true}))):"")+'</div>';}).join("")):"";
      const adjustmentHistory=events.map(j=>'<div class="dist-audit-row"><span>'+esc(j.kind==="RELEASE"?"Dana dilepas · "+(j.category_name||"Anggaran"):j.kind==="REUSE"?"Dana digunakan kembali · "+(j.category_name||"Anggaran"):(j.kind==="POOL_TRANSFER"?"Pemindahan dana sisa · ":"Transfer penyesuaian · ")+(j.account_name||"Asal")+" → "+(j.target_account_name||"Tujuan"))+' · '+esc(stamp(j.created_on))+(j.notes?' · '+esc(j.notes):'')+'</span><strong>'+money(j.amount)+'</strong></div>').join("");
      const poolPanel=[...pool.values()].some(n=>n>0)?panel("Sisa dana hasil revisi",'<p class="muted">Dana hasil revisi yang masih berada di rekening asal. Gunakan kembali atau pindahkan setelah transfer aktual.</p>'+[...pool].filter(([id,n])=>n>0).map(([id,n])=>'<div class="dist-audit-row"><span>'+esc(accounts.find(a=>a.id===id)?.name||"Rekening asal")+'</span><strong>'+money(n)+'</strong>'+(n>(freePool.get(id)||0)?'<small>Dicadangkan '+money(n-(freePool.get(id)||0))+'</small>':'')+action("pool-detail-"+id,"Detail rekening",()=>showBankDetail(id))+moveAction(id,Math.max(0,freePool.get(id)||0),id)+'</div>').join("")):"";
      // Net by account; never infer a physical source from component order.
      const nameOf=id=>accounts.find(a=>a.id===id)?.name||"Rekening";
      const routeCard=(from,to,n,label,buttons)=>'<article class="bank-ui-row"><div class="bank-ui-main"><span class="bank-ui-mark">'+icon("bank")+'</span><div class="bank-ui-name"><strong>'+esc(from)+' → '+esc(to)+'</strong><small>'+esc(label)+'</small></div><div class="bank-ui-amount"><strong>'+money(n)+'</strong></div></div><div class="dist-bank-actions">'+buttons+'</div></article>';
      const incoming=new Map();for(const j of pendingInstructions)incoming.set(j.target_account_id,(incoming.get(j.target_account_id)||0)+j.amount);
      const routes=new Map();for(const j of pendingInstructions){const k=JSON.stringify([j.account_id,j.target_account_id]);if(!routes.has(k))routes.set(k,[]);routes.get(k).push(j);}
      const routeRows=[...routes.values()].map((rows,i)=>{const j=rows[0];return routeCard(nameOf(j.account_id),nameOf(j.target_account_id),sum(rows),"Instruksi tersimpan · "+rows.length+" tahap",(open&&rows.length<=50?action("confirm-group-"+i,"Konfirmasi transfer",()=>dialog("Konfirmasi transfer antar rekening",'<p>'+esc(nameOf(j.account_id))+' → '+esc(nameOf(j.target_account_id))+' · <strong>'+rp(sum(rows))+'</strong></p><p>Pastikan seluruh nominal sudah ditransfer.</p>',()=>api(instructionEndpoint,"POST",{operation:"CONFIRM_POOL_GROUP",ids:rows.map(v=>v.id),confirmed_move:true}))):"")+'<details class="dist-audit"><summary>Rincian instruksi</summary>'+rows.map(v=>'<div class="dist-audit-row"><span>'+esc(v.notes||"Pemindahan dana")+'</span><strong>'+money(v.amount)+'</strong>'+(open?action("confirm-instr-"+v.id,"Konfirmasi",()=>confirmInstruction(v))+action("cancel-instr-"+v.id,"Batalkan",()=>cancelInstruction(v)):"")+'</div>').join("")+'</details>');}).join("");
      const suggestedRows=net.routes.map((r,i)=>{const b=allBanks.find(x=>x.id===r.target);return routeCard(nameOf(r.source),nameOf(r.target),r.amount,"Usulan transfer penyesuaian",'<details class="dist-audit"><summary>Rincian kebutuhan rekening</summary>'+b.entries.filter(x=>!x.transferred_on).map(x=>'<div class="dist-audit-row"><span>'+esc(titleFor(detailMap.get(x.plan_detail_id)))+'</span><strong>'+money(x.amount)+'</strong></div>').join("")+'</details>'+(open?action("net-confirm-"+i,"Konfirmasi transfer",()=>applyRoute(r.source,r.target,r.amount)):""));}).join("");
      const instructionsPanel=routeRows||suggestedRows?panel("Transfer Penyesuaian Antarbank",routeRows+suggestedRows):"";
      const internalPanel=net.rows.some(b=>b.local>0)?panel("Penyesuaian dalam rekening",net.rows.filter(b=>b.local>0).map(b=>'<div class="dist-audit-row"><span>'+esc(b.name)+' · Tidak perlu transfer</span><strong>'+money(b.local)+'</strong>'+(open?action("local-apply-"+b.id,"Gunakan dana",()=>applyRoute(b.id,b.id,b.local)):"")+'</div>').join("")):"";
      const regularPanel=net.rows.some(b=>b.regular>0)?panel("Distribusi Dana Reguler",net.rows.filter(b=>b.regular>0).map(b=>routeCard("Dana belum ditransfer",b.name,b.regular,readyRegular(b)?"Siap dikonfirmasi":"Selesaikan penyesuaian terlebih dahulu",open&&readyRegular(b)?action("regular-confirm-"+b.id,"Konfirmasi transfer",()=>confirmBank(b)):"")).join("")+'<div class="dist-audit-row"><strong>Total distribusi reguler</strong><strong>'+money(net.regular)+'</strong></div>'):"";
      const eventHistory=adjustmentHistory?'<details class="dist-audit"><summary>Riwayat penyesuaian dana</summary>'+adjustmentHistory+'</details>':"";
      const instructionHistory=instructions.some(j=>j.status!=="PENDING")?'<details class="dist-audit"><summary>Riwayat instruksi transfer</summary>'+instructions.filter(j=>j.status!=="PENDING").map(j=>routeCard(nameOf(j.account_id),nameOf(j.target_account_id),j.amount,j.status==="CONFIRMED"?"Dikonfirmasi":"Dibatalkan","")).join("")+'</details>':"";
      const bankingNew=hero+restorePanel+instructionsPanel+internalPanel+regularPanel+poolPanel+instructionHistory+eventHistory+(overallocated?panel("Selisih distribusi",'<p role="alert">Ada alokasi melebihi anggaran sebesar '+money(overallocated)+'. Periksa rincian pos sebelum transfer.</p>'):"")+'<section class="panel bank-ui"><h2>Komposisi distribusi</h2><div class="bank-ui-chart"><div class="dist-donut-wrap">'+donut+'</div><div class="bank-ui-legend">'+bankSegments.map(b=>'<div><i style="background:'+b.color+'"></i><span>'+esc(b.name)+'</span><strong>'+percentLabel(b.percentage)+'</strong></div>').join("")+'</div></div><div class="bank-ui-heading"><div><h2>Ringkasan Perbankan</h2><small>'+displayedBanks.length+' / '+bankModel.rows.length+' rekening</small></div><div class="bank-ui-tools">'+filterButton+sortButton+'</div></div>'+(bankFilter!=="ALL"?'<p class="bank-ui-filter-note">Filter: '+esc(filterOptions.find(x=>x.id===bankFilter)?.name||"")+'</p>':"")+(compactRows||'<p class="muted">Tidak ada rekening sesuai filter atau belum ada distribusi.</p>')+'</section>';
      const detailBlocks=mode==="detail"?allBanks.filter(bank=>encodeURIComponent(bank.id)===detailBankId).map(bank=>{
        const items=bank.entries.map(x=>{
          const d=detailMap.get(x.plan_detail_id),c=catMap.get(d?.category_id);
          const label=c?.parent_id?catName(c.parent_id)+" / "+c.name:c?.name||"Pos anggaran";
          return '<div class="dist-detail-row"><div><strong>'+esc(titleFor(d))+'</strong><small>'+esc(label)+'</small><small>'+(x.transferred_on?(x.adjusted?'Dana tersedia · ':'Sudah transfer · ')+stamp(x.transferred_on):'Belum transfer')+'</small></div><div><strong>'+money(x.amount)+'</strong>'+
          (open&&x.transferred_on&&!x.adjusted?action("reverse-"+x.id,"Batalkan konfirmasi",()=>cancelTransfer(bank,x)):open&&!x.transferred_on?(targets.length?action("detail-edit-"+x.id,"Ubah",()=>editDist(x)):"")+action("detail-delete-"+x.id,"Hapus",()=>dialog("Hapus distribusi","<p>Hapus alokasi ini?</p>",()=>api(itemEndpoint(x),"DELETE")))+reuseAction(x):"")+'</div></div>';
        }).join("");
        const history=audit.filter(v=>v.account_id===bank.id);
        const transferGroups=new Map();for(const v of [...new Map(history.filter(v=>v.event==="CONFIRMED"&&!bank.entries.some(x=>x.id===v.distribution_id&&x.adjusted)).map(v=>[v.distribution_id+"|"+v.transferred_on,v])).values()].sort((a,b)=>String(a.transferred_on||a.created_on).localeCompare(String(b.transferred_on||b.created_on)))){const k=v.transferred_on||v.created_on;if(!transferGroups.has(k))transferGroups.set(k,[]);transferGroups.get(k).push(v);}
        const transferHistory=[...transferGroups].map(([date,rows],i)=>'<details class="dist-audit"><summary>Transfer ke-'+(i+1)+' · '+esc(stamp(date))+' · '+money(rows.reduce((n,v)=>n+Number(v.amount),0))+'</summary>'+rows.map(v=>{const entry=bank.entries.find(x=>x.id===v.distribution_id);const d=detailMap.get(v.plan_detail_id||entry?.plan_detail_id);return '<div class="dist-audit-row"><span>'+esc(d?titleFor(d):"Alokasi historis")+'</span><strong>'+money(v.amount)+'</strong></div>';}).join("")+'</details>').join("");
        return '<section class="panel dist-bank-detail"><div class="dist-bank-top"><div class="dist-bank-name"><span class="dist-bank-icon">'+icon("wallet")+'</span><div><h2>'+esc(bank.name)+'</h2>'+accountLine(accounts.find(a=>a.id===bank.id),'detail-'+bank.id)+'<small>'+bank.entries.length+' pos · '+percentLabel(bank.percentage)+' dari dana dialokasikan</small></div></div></div>'+
          '<div class="dist-detail-content"><div class="split">'+eye()+'</div><div class="dist-detail-amount"><small>Total distribusi</small><strong>'+money(bank.total)+'</strong></div>'+
          '<div class="dist-bank-values"><div><small>Sudah transfer</small><strong>'+money(bank.transferred)+'</strong></div><div><small>Belum transfer</small><strong>'+money(bank.pending)+'</strong></div></div>'+
          '<h3>Rincian subkategori</h3>'+items+'<p>Sisa dana di rekening: '+money(pool.get(bank.id)||0)+'</p>'+moveAction(bank.id,Math.max(0,freePool.get(bank.id)||0),'detail-'+bank.id)+(transferHistory?'<h3>Riwayat tahap transfer</h3>'+transferHistory+'<p class="muted">Tahap historis dikelompokkan berdasarkan waktu konfirmasi; koreksi tercatat di riwayat konfirmasi.</p>':"")+
          '<details class="dist-audit"><summary>Riwayat penyesuaian rekening</summary>'+(events.filter(j=>j.account_id===bank.id||j.target_account_id===bank.id).map(j=>'<div class="dist-audit-row"><span>'+esc(j.kind==="RELEASE"?"Dana dilepas":j.kind==="REUSE"?"Dana digunakan kembali":(j.kind==="POOL_TRANSFER"?"Pemindahan dana sisa":"Transfer penyesuaian")+" · "+(j.account_name||"Asal")+" → "+(j.target_account_name||"Tujuan"))+' · '+esc(stamp(j.created_on))+'</span><strong>'+money(j.amount)+'</strong></div>').join("")||'<p>Belum ada penyesuaian.</p>')+'</details>'+'<details class="dist-audit"><summary>Riwayat konfirmasi ('+history.length+')</summary>'+
          (history.map(v=>'<div class="dist-audit-row"><span>'+esc(v.event==="CONFIRMED"?"Dikonfirmasi":"Konfirmasi dibatalkan")+' · '+esc(stamp(v.created_on))+'</span><strong>'+money(v.amount)+'</strong></div>').join("")||'<p>Belum ada riwayat konfirmasi.</p>')+'</details>'+
          '<div class="dist-bank-actions">'+(open&&bank.pending>0&&readyRegular(bank)?action("detail-confirm-"+bank.id,"Konfirmasi transfer",()=>confirmBank(bank)):"")+
          (bank.pending>0?action("copy-"+bank.id,"Salin nominal",async()=>{await navigator.clipboard.writeText(String(bank.pending));notify("Nominal berhasil disalin.","success");}):"")+'</div>'+
          '<p class="muted">Konfirmasi distribusi tidak otomatis memengaruhi saldo atau realisasi pengeluaran.</p></div></section>';
      }).join(""):"";
      if(mode==="detail")return '<div class="dist-bank-actions"><button type="button" data-action="dist-back">'+icon("back")+' Kembali ke '+(detailFrom==="planning"?"Rencana Bulanan":"Distribusi Dana")+'</button></div>'+ (actions["dist-back"]=()=>{location.hash=detailFrom;},"") +(detailBlocks||panel("Rekening tidak ditemukan","<p>Tidak ada distribusi untuk rekening ini pada periode terpilih.</p>"));
      const allocation=panel("Kelola alokasi per kategori",!p?'<p>Buat perencanaan terlebih dahulu.</p>':(!targets.length?'<p>Tambahkan rekening aktif di Master Rekening.</p>':'')+(groups||'<div class="ui-empty"><strong>Belum ada anggaran.</strong><p>Yuk, mulai buat rencana untuk periode ini.</p></div>'));const waiting=eligible.map(d=>({...d,remaining:Math.max(0,d.planned_amount-sum(entriesFor(d.id)))})).filter(d=>d.remaining>0);
      const outstanding=waiting.reduce((n,d)=>n+d.remaining,0);
      const setup=panel("Atur Distribusi ke Rekening",
       !p?'<div class="dist-help"><strong>Belum ada Rencana Bulanan</strong><p>Buat anggaran terlebih dahulu untuk periode ini.</p><a class="dist-link" href="#planning">'+icon("report")+'Buka Rencana Bulanan</a></div>':
       !eligible.length?'<div class="dist-help"><strong>Anggaran belum tersedia</strong><p>Tambahkan anggaran pengeluaran, tabungan, investasi, atau kewajiban di Rencana Bulanan.</p><a class="dist-link" href="#planning">Buka Rencana Bulanan</a></div>':
       !targets.length?'<div class="dist-help"><strong>Belum ada rekening tujuan aktif</strong><p>Tambahkan rekening di Master Rekening sebelum membagi anggaran.</p><a class="dist-link" href="#accounts">Buka Master Rekening</a></div>':
       '<div class="dist-help"><strong>'+(outstanding>0?'Pilih rekening tujuan untuk anggaran':'Semua anggaran sudah dialokasikan')+'</strong><p>'+(outstanding>0?'Sisa '+money(outstanding)+' siap didistribusikan. Pembagian dana tidak otomatis mencatat transaksi atau mengubah saldo rekening.':'Periksa detail per rekening dan konfirmasi setelah transfer dilakukan.')+'</p></div>'+
       (waiting.length?'<details class="dist-source-list" '+(!dist.length?'open':'')+'><summary>Anggaran belum didistribusikan ('+waiting.length+' pos) '+icon("chevron")+'</summary>'+
        waiting.map(d=>'<div class="dist-source-row"><div><strong>'+esc(titleFor(d))+'</strong><small>Belum dialokasikan: '+money(d.remaining)+'</small></div>'+(open?action("dist-setup-"+d.id,"Pilih rekening",()=>add(d,null)):'<small>Periode terkunci</small>')+'</div>').join('')+'</details>':'')+
       (!open?'<p class="muted">Periode sudah ditutup; distribusi baru tidak dapat dibuat.</p>':'')+
       (waiting.length&&open&&defaults.some(x=>targets.some(a=>a.id===x.account_id))?action("dist-auto","Gunakan rekening bawaan",()=>dialog("Terapkan rekening bawaan","<p>Alokasikan sisa anggaran ke rekening bawaan yang aktif. Alokasi sebelumnya tidak diubah.</p>",()=>api("distributions/defaults?period="+encodeURIComponent(period),"POST",{}))):"")
      );
      return bankingNew+(waiting.length||!p||!targets.length?setup:"")+'<details class="dist-manage"><summary>Kelola alokasi per kategori '+icon("chevron")+'</summary>'+allocation+'</details>';
    }
    const masterDeleteAction=(resource,x,allowed)=>allowed.has(x.id)?action("delete-"+resource+"-"+x.id,"Hapus",()=>dialog("Hapus "+(resource==="categories"?(x.parent_id?"subkategori":"kategori"):resource==="portfolios"?"portofolio":"rekening"),"<p>Hapus <strong>"+esc(x.name)+"</strong>?</p><p class=\"muted\">Data akan dihapus permanen jika belum digunakan. Sistem memeriksa ulang seluruh relasi sebelum menghapus.</p>",()=>api(resource+"/"+x.id,"DELETE"))):"";
    if (id === "master") {
      const deletable=new Set((await get("master-usage/categories")).filter(x=>x.can_delete===1).map(x=>x.id));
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
      const catEdit = (x,parent) => {
        const assetChild=!x&&parent&&['SAVING','INVESTMENT'].includes(parent.kind);
        const kind=x?.kind||(assetChild?null:parent?.kind);
        dialog(x?(x.parent_id?"Ubah subkategori":"Ubah kategori"):parent?"Tambah subkategori":"Tambah kategori",
          field("name",parent||x?.parent_id?"Nama subkategori":"Nama kategori","text",x?.name||"")+field("sort_order","Nomor urut","number",x?.sort_order??(Math.max(0,...cats.filter(c=>(c.parent_id??null)===(parent?.id??null)).map(c=>c.sort_order))+1))+
          (kind?'<p class="muted">'+esc(parent?.name||labels[kind])+'</p>':select("kind","Jenis kategori",choices(assetChild?["SAVING","INVESTMENT"]:["INCOME","EXPENSE","SAVING","INVESTMENT","OBLIGATION"]))),
          v=>api("categories"+(x?"/"+x.id:""),x?"PATCH":"POST",{name:v.name.trim(),sort_order:num(v.sort_order),kind:kind||v.kind,parent_id:x?x.parent_id:parent?.id||null}));
      };
      const statusAction=x=>action("status-"+x.id,x.active?"Nonaktifkan":"Aktifkan",()=>dialog(x.active?"Nonaktifkan kategori":"Aktifkan kategori",'<p>'+esc(x.name)+'</p><p>Riwayat transaksi dan anggaran tetap tersimpan.</p>',()=>api("categories/"+x.id,"PATCH",{name:x.name,kind:x.kind,parent_id:x.parent_id,active:x.active?0:1})));
      const catRow=x=>'<div class="category-child"><div><strong><span class="order-number">'+esc(x.sort_order)+'</span> '+esc(x.name)+'</strong><small class="category-status '+(x.active?'on':'off')+'">'+(x.active?'Aktif':'Nonaktif')+' · '+esc(labels[x.kind])+'</small></div><div class="category-actions">'+action("c"+x.id,"Ubah",()=>catEdit(x))+statusAction(x)+masterDeleteAction("categories",x,deletable)+'</div></div>';
      const categoryCards=cats.filter(x=>!x.parent_id).map(x=>{
        const children=cats.filter(c=>c.parent_id===x.id);
        return '<details class="category-group" open><summary><div><strong><span class="order-number">'+esc(x.sort_order)+'</span> '+esc(x.name)+'</strong><small>'+esc(['SAVING','INVESTMENT'].includes(x.kind)?'Tabungan & Investasi':labels[x.kind])+' · '+children.filter(c=>c.active).length+' aktif / '+children.length+' subkategori'+(x.active?'':' · Nonaktif')+'</small></div>'+icon("chevron")+'</summary><div class="category-body"><div class="category-actions">'+action("c"+x.id,"Ubah kategori",()=>catEdit(x))+statusAction(x)+masterDeleteAction("categories",x,deletable)+'</div>'+children.map(catRow).join("")+(x.active?action("sub-"+x.id,"+ Tambah subkategori",()=>catEdit(null,x)):"")+'</div></details>';
      }).join("");
      content=panel("Master Kategori",action("cat","Tambah kategori",()=>catEdit())+'<div class="category-list">'+(categoryCards||'<div class="ui-empty"><strong>Belum ada kategori.</strong><p>Yuk, buat kategori pertamamu!</p></div>')+'</div>');
    } else if(id==="portfolios"){
      const [assets,usage]=await Promise.all([get("portfolios"),get("master-usage/portfolios")]),deletable=new Set(usage.filter(x=>x.can_delete===1).map(x=>x.id)),types=[["TABUNGAN","Tabungan"],["SAHAM","Saham"],["REKSA_DANA","Reksa dana"],["EMAS","Emas"],["DEPOSITO","Deposito"],["OBLIGASI","Obligasi"],["LAINNYA","Lainnya"]].map(([id,name])=>({id,name}));
      const masterForm=x=>{
        const d=dialog(x?"Ubah portofolio":"Tambah portofolio",field("name","Nama portofolio","text",x?.name||"")+select("category_id","Kategori anggaran",[{id:"",name:"Pilih kategori dari Master Kategori"}])+select("portfolio_category_id","Subkategori anggaran",[{id:"",name:"Pilih subkategori"}])+field("opening_balance","Saldo awal (Rp)","number",x?.opening_balance??0)+'<label>Keterangan<textarea name="portfolio_notes" maxlength="1000">'+esc(x?.portfolio_notes||"")+'</textarea></label>'+select("active","Status",[{id:"1",name:"Aktif"},{id:"0",name:"Nonaktif"}],String(x?.active??1)),v=>api("portfolios"+(x?"/"+x.id:""),x?"PATCH":"POST",{...v,opening_balance:num(v.opening_balance),active:Number(v.active)}));
        d.classList.add("debt-form");debtCalculator(d.querySelector("[name=opening_balance]"));
        const parent=d.querySelector("[name=category_id]"),cat=d.querySelector("[name=portfolio_category_id]"),status=d.querySelector("[name=active]"),hint=document.createElement("small");hint.className="muted";cat.after(hint);
        const existing=cats.find(c=>c.id===x?.portfolio_category_id),rootId=existing?.parent_id||existing?.id||"";
        const roots=()=>cats.filter(c=>!c.parent_id&&["SAVING","INVESTMENT"].includes(c.kind)&&(c.active||status.value==="0"&&c.id===rootId));
        const syncParents=()=>{const old=parent.value||rootId;parent.replaceChildren(new Option("Pilih kategori",""),...roots().map(c=>new Option(c.name+(c.active?"":" (Nonaktif)"),c.id)));parent.value=roots().some(c=>c.id===old)?old:"";parent.required=true;};
        const sync=()=>{const old=cat.value||x?.portfolio_category_id;const eligible=cats.filter(c=>c.parent_id===parent.value&&(c.active||status.value==="0"&&c.id===x?.portfolio_category_id));if(existing&&!existing.parent_id&&existing.id===parent.value&&!eligible.length)eligible.push(existing);cat.replaceChildren(new Option("Pilih subkategori",""),...eligible.map(c=>new Option(c.name+(c.active?"":" (Nonaktif)"),c.id)));cat.value=eligible.some(c=>c.id===old)?old:"";cat.required=true;hint.textContent=!parent.value?"Pilih kategori terlebih dahulu.":eligible.length?"Subkategori mengikuti kategori dari Master Kategori.":"Belum ada subkategori aktif. Tambahkan melalui Master Kategori.";};
        syncParents();sync();parent.onchange=()=>{cat.value="";sync();};status.onchange=()=>{syncParents();sync();};

      };
      content=panel("Master Portofolio",'<p class="muted">Kelola pos tabungan dan investasi. Hubungkan portofolio yang sudah ada dengan subkategori anggaran.</p>'+action("portfolio-add","Tambah portofolio",()=>masterForm())+(assets.length?rows(assets,x=>'<div><strong>'+esc(x.name)+'</strong><small>'+esc(x.portfolio_category_id?catName(cats.find(c=>c.id===x.portfolio_category_id)?.parent_id||x.portfolio_category_id):"Belum dipetakan")+' · '+esc(x.portfolio_category_id?catName(x.portfolio_category_id):"Belum dipetakan")+' · '+(x.active?"Aktif":"Nonaktif")+'</small></div>'+action("portfolio-edit-"+x.id,"Ubah",()=>masterForm(x))+masterDeleteAction("portfolios",x,deletable)):'<p>Belum ada portofolio.</p>'));
    } else if(id==="accounts"){
      const [accounts,usage,refs]=await Promise.all([get("accounts"),get("master-usage/accounts"),api("settings/master-reference").catch(()=>[])]),deletable=new Set(usage.filter(x=>x.can_delete===1).map(x=>x.id));
      const labels={CASH:"Tunai",BANK:"Bank",SAVING:"Tabungan",INVESTMENT:"Investasi",CREDIT_CARD:"Kartu kredit"};
      const choices=Object.entries(labels).map(([id,name])=>({id,name}));
      const accEdit=x=>dialog(x?"Ubah rekening":"Tambah rekening",
        field("name","Nama rekening","text",x?.name||"").replace(/<input /,'<input list="fin-bank-ref" ')+'<datalist id="fin-bank-ref">'+refs.filter(r=>r.group_code==="BANK"&&r.active).map(r=>'<option value="'+esc(r.name)+'"></option>').join("")+'</datalist>'+'<label>Nomor rekening (opsional)<input name="account_number" inputmode="numeric" maxlength="40" placeholder="Isi nomor rekening jika ada" value="'+esc(x?.account_number||"")+'"></label>'+(x?'<p class="muted">Jenis: '+esc(labels[x.kind])+'</p>':select("kind","Jenis rekening",choices)),
        v=>api("accounts"+(x?"/"+x.id:""),x?"PATCH":"POST",{name:v.name.trim(),kind:x?.kind||v.kind,account_number:v.account_number.trim(),opening_balance:x?.opening_balance??0,target_amount:x?.target_amount??null}));
      const status=x=>dialog(x.active?"Nonaktifkan rekening":"Aktifkan rekening","<p>"+esc(x.name)+"</p><p>Riwayat tetap tersimpan.</p>",()=>api("accounts/"+x.id,"PATCH",{name:x.name,kind:x.kind,account_number:x.account_number??"",opening_balance:x.opening_balance,target_amount:x.target_amount,active:x.active?0:1}));
      content=panel("Master Rekening",action("acc","Tambah rekening",()=>accEdit())+
        (accounts.length?'<div class="category-list">'+accounts.map(x=>'<div class="category-child"><div><strong>'+esc(x.name)+'</strong><small>'+esc(labels[x.kind])+(x.account_number?' · No. '+esc(x.account_number):' · Nomor belum diisi')+' · '+(x.active?"Aktif":"Nonaktif")+'</small></div><div class="category-actions">'+action("a"+x.id,"Ubah",()=>accEdit(x))+action("da"+x.id,x.active?"Nonaktifkan":"Aktifkan",()=>status(x))+masterDeleteAction("accounts",x,deletable)+'</div></div>').join("")+'</div>':'<p>Belum ada rekening.</p>'));
    } else if(id==="distribution"){
      content=await distributionPanels(detailBankId?"detail":"transfer");
    } else if (id === "dashboard") {
      const data=reportData;
      content=renderDashboard(data,undefined,{rp,esc,icon,visible:dashboardVisible,preferences:settings.preferences,planExists:(data.carries||[]).some(x=>Number(x.year)===Number(period.slice(0,4))&&Number(x.month)===Number(period.slice(5))),today:new Intl.DateTimeFormat("sv-SE",{timeZone:settings.profile.timezone||"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())});
    } else if (
      ["planning", "allocation", "realization"].includes(id)
    ) {
      const [plans, rawDetails, tx, moves, paymentRefs] = await Promise.all([
        get("plans"),
        get("plan-details"),
        get("transactions"),
        id === "allocation" ? get("reallocations") : Promise.resolve([]),
        id === "realization" ? api("settings/master-reference") : Promise.resolve([]),
      ]);
      const details=id==='realization'?rawDetails:rawDetails.filter(d=>!paymentGeneratedPlan(d));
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
      const txEdit = (x, preset) => {
        const defaults = x || preset;
        const paymentOptions=[{id:"",name:"Tidak dipilih"},...paymentRefs.filter(r=>r.group_code==="PAYMENT"&&r.active).map(r=>({id:r.id,name:r.name}))];
        if(x?.payment_method_id){const pos=paymentOptions.findIndex(r=>r.id===x.payment_method_id);const historical={id:x.payment_method_id,name:x.payment_method_name||"Metode sebelumnya"};if(pos===-1)paymentOptions.push({...historical,name:historical.name+" (histori)"});else paymentOptions[pos]=historical;}
        const validCats=k=>cats.filter(c=>c.kind===k&&(c.active||c.id===x?.category_id));
        const form = edit(
          "transactions",
          x,
          select(
            "kind",
            "Jenis",
            kinds(["INCOME", "EXPENSE"]),
            defaults?.kind,
          ) +
            select(
              "category_id",
              "Kategori",
              opt(
                cats.filter(
                  (c) => c.active && ["INCOME", "EXPENSE"].includes(c.kind),
                ),
              ),
              defaults?.category_id,
            ) +
            select(
              "plan_detail_id",
              "Pos",
              detailOpts,
              defaults?.plan_detail_id || "",
            ) +
            field("amount", "Nominal", "number", x?.amount ?? "") +
            field(
              "transaction_date",
              "Tanggal",
              "date",
              x?.transaction_date || period + "-01",
            ) +
            select("payment_method_id","Metode pembayaran (opsional)",paymentOptions,x?.payment_method_id||"") +
            '<label>Keterangan<input name="notes" value="' +
            esc(x?.notes || "") +
            '"></label>',
          (v) => ({
            ...v,
            amount: num(v.amount),
            plan_detail_id: v.plan_detail_id || null,
            payment_method_id: v.payment_method_id || null,
            notes: v.notes || null,
            idempotency_key: form.dataset.requestId,
          }),
        );
        const kind = form.querySelector("[name=kind]"),
          category = form.querySelector("[name=category_id]"),
          detail = form.querySelector("[name=plan_detail_id]");
        const setOptions = (node, items, value) => {
          node.replaceChildren(...items.map((i) => new Option(i.name, i.id)));
          if (items.some((i) => i.id === value)) node.value = value;
        };
        const dateField=form.querySelector("[name=transaction_date]");
        const updatePos = () =>
          setOptions(
            detail,
            [
              { id: "", name: "Tanpa alokasi" },
              ...details
                .filter(
                  (d) => dateField.value.slice(0,7)===period && d.category_id === category.value && !d.obligation_id,
                )
                .map((d) => ({ id: d.id, name: catName(d.category_id) })),
            ],
            detail.value,
          );
        const updateCategory = () => {
          setOptions(
            category,
            opt(validCats(kind.value)),
            category.value,
          );
          updatePos();
        };
        kind.onchange = updateCategory;
        category.onchange = updatePos;
        dateField.onchange=updatePos;
        updateCategory();
        if(defaults?.category_id&&validCats(kind.value).some(c=>c.id===defaults.category_id)){category.value=defaults.category_id;updatePos();if(defaults.plan_detail_id&&Array.from(detail.options).some(o=>o.value===defaults.plan_detail_id))detail.value=defaults.plan_detail_id;}
      };
      const previousPeriod=()=>{const [y,m]=period.split("-").map(Number);return m===1?(y-1)+"-12":y+"-"+String(m-1).padStart(2,"0")};
      const [previousDetails,planningAccounts,planningDistributions,planningDefaults,planningObligations]=await Promise.all([
        id==="planning"&&settings.preferences.previous_amount?api("plan-details?period="+encodeURIComponent(previousPeriod())):Promise.resolve([]),
        id==="planning"?get("accounts"):Promise.resolve([]),
        id==="planning"?get("distributions"):Promise.resolve([]),
        id==="planning"?get("distribution-defaults"):Promise.resolve([]),
        id==="planning"&&details.some(d=>d.obligation_id)?get("obligations"):Promise.resolve([])
      ]);

      const planBudgetDialog=(c,x)=>{
        const {available,allocated}=planBudgetOverview(details,cats,p);
        const remaining=available-allocated,old=x?.planned_amount||0,sign=c.kind==="INCOME"?1:-1;
        const prior=previousDetails.find(z=>z.category_id===c.id&&!z.obligation_id);
        const initial=x?.planned_amount??prior?.planned_amount??"";
        const current= x?planningDistributions.filter(t=>t.plan_detail_id===x.id):[];
        const committed=current.reduce((n,t)=>n+t.amount,0);
        const validAccounts=planningAccounts.filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind));
        const accountDefault=[c.id,c.parent_id].map(id=>planningDefaults.find(d=>d.category_id===id)?.account_id).find(id=>validAccounts.some(a=>a.id===id))||"";
        const savedDetailId=x?.id||null;
        const canSync=!!(x&&c.kind!=="INCOME"&&current.length===1&&!current[0].transferred_on&&validAccounts.some(a=>a.id===current[0].account_id));const editExisting=!!(x&&c.kind!=="INCOME"&&current.length);
        const autoFull=current.length===1&&current[0].amount===old;const autoConfirmed=autoFull&&!!current[0].transferred_on;
        const bankSection=c.kind==="INCOME"?"":'<section class="plan-bank-box"><div class="plan-bank-heading"><strong>Distribusi ke rekening</strong><small>Bank, tabungan, atau rekening tujuan lainnya</small></div>'+
          (editExisting?'<p class="muted">Alokasi yang sudah ditransfer dapat dikurangi atau dikosongkan. Dana yang dilepas tetap tercatat di rekening asal. Tambahkan baris baru untuk kenaikan; riwayat transfer lama tetap utuh.</p>':'')+
          (validAccounts.length||current.length?'<label class="plan-bank-enable"><input type="checkbox" name="assign_account" '+(editExisting?'checked disabled':accountDefault&&!x?'checked':'')+'> '+(editExisting?'Rekening tujuan tersimpan':'Tentukan rekening tujuan sekarang')+'</label><div class="plan-bank-controls" '+(editExisting?'':'hidden')+'><div class="plan-bank-rows"></div>'+(validAccounts.length?'<button type="button" data-add-bank>+ Tambah rekening</button>':'')+'<div class="split plan-bank-remainder"><small>Belum didistribusikan</small><strong data-bank-remainder>'+rp(Math.max(0,(Number(initial)||0)-committed))+'</strong></div><small>Jumlah distribusi tidak boleh melebihi anggaran.</small></div>':
          '<p class="muted">Belum ada rekening tujuan aktif. Anggaran tetap dapat disimpan.</p>')+'</section>';
        const d=dialog((x?"Ubah rencana ":"Rencana ")+c.name,
          (x?'<p class="muted">Nominal saat ini: '+rp(old)+'</p>':'')+
          '<label>Nominal anggaran (Rp)<div class="budget-input"><input required name="planned_amount" type="text" inputmode="text" autocomplete="off" value="'+esc(initial)+'" placeholder="Masukkan nominal"><button type="button" data-calc aria-label="Kalkulator" title="Kalkulator">▦</button></div></label>'+(!x&&prior?'<small>Nominal dari bulan sebelumnya</small>':'')+
          '<div class="plan-remaining"><div class="plan-balance-row"><small>Saldo tersisa saat ini</small><strong>'+rp(remaining)+'</strong></div><div class="plan-balance-row plan-balance-result"><small>Saldo setelah perubahan</small><strong data-remaining aria-live="polite">'+rp(remaining)+'</strong></div></div>'+bankSection,
          async v=>{
            const newAmount=num(v.planned_amount);
            const selected= d.querySelector('[name="assign_account"]')?.checked;
            let portions=[];
            if(editExisting){let distribution_rows=[...d.querySelectorAll(".plan-bank-row")].map(row=>({id:row.dataset.distributionId||null,account_id:row.querySelector("select").value,amount:Number(moneyRaw(row.querySelector("input").value))}));distribution_rows=distribution_rows.filter(z=>z.amount!==0);if(autoConfirmed&&newAmount>old&&distribution_rows.length===1&&distribution_rows[0].id===current[0].id&&distribution_rows[0].amount===old)distribution_rows.push({id:null,account_id:current[0].account_id,amount:newAmount-old});if(distribution_rows.some(z=>!z.account_id||!Number.isSafeInteger(z.amount)||z.amount<=0)||distribution_rows.reduce((n,z)=>n+z.amount,0)>newAmount)throw Error("Periksa rekening dan nominal distribusi.");const locked=distribution_rows.filter(z=>current.some(c=>c.id===z.id&&c.transferred_on));const grouped=new Map();for(const z of distribution_rows.filter(z=>!locked.includes(z))){const prev=grouped.get(z.account_id);if(prev){prev.amount+=z.amount;if(!prev.id&&z.id)prev.id=z.id;}else grouped.set(z.account_id,{...z});}distribution_rows=[...locked,...grouped.values()];await api("plan-details/"+savedDetailId,"PATCH",{planned_amount:newAmount,expected_planned_amount:old,distribution_rows,expected_distributions:current.map(z=>({id:z.id,account_id:z.account_id,amount:z.amount,transferred_on:z.transferred_on||null}))});return;}
            if(selected){
              portions=[...d.querySelectorAll(".plan-bank-row")].map(row=>({
                account_id:row.querySelector("select").value,
                amount:Number(moneyRaw(row.querySelector("input").value))
              }));
              if(!portions.length||portions.some(z=>!z.account_id||!Number.isSafeInteger(z.amount)||z.amount<=0))throw Error("Pilih rekening dan isi nominal distribusi yang valid.");
              const grouped=new Map();for(const z of portions)grouped.set(z.account_id,(grouped.get(z.account_id)||0)+z.amount);portions=Array.from(grouped,([account_id,amount])=>({account_id,amount}));
              if(portions.reduce((n,z)=>n+z.amount,0)+committed>newAmount)throw Error("Total distribusi tidak boleh melebihi anggaran.");
            }
            const payload={plan_id:p.id,category_id:c.id,obligation_id:x?.obligation_id||null,planned_amount:newAmount,distributions:portions,...(x?{expected_planned_amount:old}:{}),...(!selected&&canSync&&(autoFull||d.querySelector('[name="sync_distribution"]')?.checked)?{sync_distribution:{id:current[0].id,amount:current[0].amount}}:{})};
            await api("plan-details"+(savedDetailId?"/"+savedDetailId:""),savedDetailId?"PATCH":"POST",payload);
          });
        const input=d.querySelector('[name="planned_amount"]'),out=d.querySelector('[data-remaining]');
        const toggle=d.querySelector('[name="assign_account"]'),bankControls=d.querySelector(".plan-bank-controls"),bankRows=d.querySelector(".plan-bank-rows");
        const syncChoice=d.querySelector('[name="sync_distribution"]');
        const entered=()=>input.value===""?0:Number(moneyRaw(input.value));
        const refresh=()=>{
          const n=input.value===""?old:Number(moneyRaw(input.value));
          out.textContent=rp(remaining+sign*(n-old));
          out.classList.toggle("negative",remaining+sign*(n-old)<0);
          const preview=d.querySelector("[data-auto-bank-amount]");
          const effectiveCommitted=editExisting?0:committed;
          if(preview)preview.textContent=rp(effectiveCommitted);
          if(bankRows){
            const auto=bankRows.querySelector('input[data-autofill="1"]');
            if(auto){auto.value=String(Math.min(auto.dataset.confirmedMax?Number(auto.dataset.confirmedMax):Infinity,Math.max(0,entered()-(editExisting?0:committed))));formatMoneyInput(auto);}
            const used=[...bankRows.querySelectorAll(".plan-bank-row input")].reduce((v,i)=>v+(Number(moneyRaw(i.value))||0),0);
            const rest=entered()-effectiveCommitted-(toggle?.checked?used:0);
            const label=d.querySelector("[data-bank-remainder]");
            label.textContent=rp(rest);
            label.classList.toggle("negative",rest<0);
          }
        };
        const syncBudgetFromBanks=()=>{if(!toggle?.checked)return;const fields=[...bankRows.querySelectorAll(".plan-bank-row input")];fields.forEach(i=>i.dataset.autofill="0");const total=fields.reduce((n,i)=>n+(Number(moneyRaw(i.value))||0),editExisting?0:committed);input.value=String(total);formatMoneyInput(input);refresh();};
        const addBank=(first=false,existing=null)=>{
          if(!bankRows)return;
          const row=document.createElement("div");row.className="plan-bank-row";if(existing)row.dataset.distributionId=existing.id;const options=existing&&!validAccounts.some(a=>a.id===existing.account_id)?[...validAccounts,{id:existing.account_id,name:existing.account_name+" (Nonaktif)"}]:validAccounts;
          row.innerHTML='<label>Rekening<select aria-label="Rekening tujuan">'+options.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+'</option>').join("")+'</select></label>'+
            '<label>Nominal distribusi<input data-amount type="text" inputmode="text" aria-label="Nominal distribusi" value="'+(existing?String(existing.amount):first?String(Math.max(0,entered()-committed)):"0")+'"></label><button type="button" data-remove-bank aria-label="Hapus rekening distribusi" title="Hapus pembagian ini">'+icon("close")+'</button>';
          bankRows.append(row);
          if(existing)row.querySelector("select").value=existing.account_id;else if(first&&accountDefault)row.querySelector("select").value=accountDefault;
          mountMoney(row.querySelector("input"));
          row.querySelector("input").dataset.autofill=(first||existing&&autoFull)?"1":"0";if(existing?.transferred_on)row.querySelector("input").dataset.confirmedMax=String(existing.amount);
          row.querySelector("input").addEventListener("input",()=>{row.querySelector("input").dataset.autofill="0";syncBudgetFromBanks();});
          if(existing?.transferred_on){row.querySelector("select").disabled=true;const status=document.createElement("small");status.textContent="Sudah transfer · maksimal "+rp(existing.amount);row.append(status);}row.querySelector("[data-remove-bank]").onclick=()=>{row.remove();syncBudgetFromBanks();};
          refresh();
        };
        if(toggle){
          toggle.onchange=()=>{
            bankControls.hidden=!toggle.checked;
            if(syncChoice){syncChoice.disabled=toggle.checked;if(toggle.checked)syncChoice.checked=false;}
            if(toggle.checked&&!bankRows.children.length)addBank(true);
            refresh();
          };
          const addButton=d.querySelector("[data-add-bank]");if(addButton)addButton.onclick=()=>addBank(false);if(editExisting){current.forEach(z=>addBank(false,z));refresh();}else toggle.onchange();
        }
        syncChoice?.addEventListener("change",refresh);
        input.addEventListener("input",refresh);
        d.querySelector("[data-calc]").onclick=()=>budgetCalculator(input);
        input.dispatchEvent(new Event("input",{bubbles:true}));input.focus();
        return d;
      };
      const detailEdit=x=>planBudgetDialog(cats.find(c=>c.id===x.category_id),x);
      if (id === "planning") {
        const ordered=cats.filter(c=>!c.parent_id);
        const planBankNames=new Map(),planBankTotals=new Map();for(const d of planningDistributions){planBankTotals.set(d.plan_detail_id,(planBankTotals.get(d.plan_detail_id)||0)+Number(d.amount));const name=d.account_name||planningAccounts.find(a=>a.id===d.account_id)?.name;if(!name)continue;if(!planBankNames.has(d.plan_detail_id))planBankNames.set(d.plan_detail_id,new Set());planBankNames.get(d.plan_detail_id).add(name);}
        const incomeCategories=new Set(cats.filter(c=>c.kind==="INCOME").map(c=>c.id));
        const remainingDistribution=x=>incomeCategories.has(x.category_id)?0:Math.max(0,x.planned_amount-(planBankTotals.get(x.id)||0));
        const distributionWarning=items=>{const count=new Set(items.filter(x=>remainingDistribution(x)>0).map(x=>x.category_id)).size;return count?'<small class="plan-distribution-warning">⚠ '+count+' pos belum lengkap rekening</small>':"";};
        const planStatus=items=>{const names=[...new Set(items.flatMap(x=>[...(planBankNames.get(x.id)||[])]))];return esc(items.length?"Sudah direncanakan"+(names.length?" - "+names.join(", "):""):"Belum dianggarkan");};
        const portfolioBreakdown=x=>{let items=[];try{items=JSON.parse(x.portfolio_allocation_json||"[]")}catch{}return items.map(r=>'<small>'+esc(r.name)+' · '+rp(r.amount)+'</small>').join("");};
        const groups=(p ? ordered : []).map(parent=>{
          const children=cats.filter(c=>c.parent_id===parent.id);
          const ids=new Set([parent.id,...children.map(c=>c.id)]);
          const ds=details.filter(d=>ids.has(d.category_id));
          if(!parent.active&&!ds.length)return "";
          const total=ds.reduce((n,d)=>n+d.planned_amount,0);
          const isIncome=parent.kind==="INCOME";
          const amountView=n=>isIncome?'<span data-income-amount="'+esc(rp(n))+'">'+(incomeVisible?rp(n):"Rp ••••••")+'</span>':rp(n);
          const entries=children.some(c=>c.active||ds.some(d=>d.category_id===c.id))?children:[parent];
          const list=entries.filter(c=>c.active||ds.some(d=>d.category_id===c.id)).map(c=>{
            const existing=ds.filter(d=>d.category_id===c.id);
            const add=()=>planBudgetDialog(c,null);
            const sourceOnly=sourceKind(c.kind);
            const clearPlan=x=>{const current=planningDistributions.filter(t=>t.plan_detail_id===x.id);return dialog("Kosongkan anggaran",'<p>Nominal anggaran menjadi Rp 0. Dana yang telah ditransfer dilepas ke sisa dana rekening asal; riwayat tetap tersedia.</p>',()=>api("plan-details/"+x.id,"PATCH",{planned_amount:0,expected_planned_amount:x.planned_amount,distribution_rows:[],expected_distributions:current.map(z=>({id:z.id,account_id:z.account_id,amount:z.amount,transferred_on:z.transferred_on||null}))}));};
            const controls=x=>!sourceOnly&&p.status!=="CLOSED"?action("d"+x.id,"Ubah",()=>detailEdit(x))+(planningDistributions.some(t=>t.plan_detail_id===x.id&&t.transferred_on)?action("dd"+x.id,"Kosongkan",()=>clearPlan(x)):p.status==="DRAFT"?action("dd"+x.id,"Hapus",()=>del("plan-details",x)):""):"";
            const realized=x=>sourceOnly?'<small>Realisasi: '+rp(actual(x))+'</small>':"";
            const label=x=>planningObligations.find(o=>o.id===x.obligation_id)?.name||(x.obligation_id?"Kewajiban":"Anggaran umum");
            if(existing.length>1||existing.some(x=>x.obligation_id)){
              const total=existing.reduce((n,x)=>n+x.planned_amount,0);
              return '<details class="plan-subgroup" data-plan-expand="sub-'+esc(c.id)+'"><summary><div><strong>'+esc(c.name)+'</strong><small>'+existing.length+' pos anggaran</small></div><strong>'+amountView(total)+'</strong>'+icon("chevron")+'</summary><div class="plan-subgroup-body">'+existing.map(x=>'<div class="plan-line"><div><strong>'+esc(label(x))+'</strong><small>'+planStatus([x])+'</small>'+portfolioBreakdown(x)+realized(x)+'</div><div class="plan-values"><div><strong>'+amountView(x.planned_amount)+'</strong><div class="plan-actions">'+controls(x)+'</div></div></div></div>').join("")+'</div></details>';
            }
            return '<div class="plan-line"><div><strong>'+esc(c.name)+'</strong><small>'+(!c.active?'Nonaktif · ':'')+planStatus(existing)+'</small></div><div class="plan-values">'+(existing.length?existing.map(x=>'<div><strong>'+amountView(x.planned_amount)+'</strong>'+portfolioBreakdown(x)+realized(x)+'<div class="plan-actions">'+controls(x)+'</div></div>').join(""):'<strong>'+amountView(0)+'</strong>'+(sourceOnly?'<small>'+(c.kind==="OBLIGATION"?"Bayar dari menu terkait":"Isi dari Tabungan &amp; Investasi")+'</small>':p.status!=="CLOSED"&&c.active?action("add-"+c.id,"+ Isi",add):""))+'</div></div>';
          }).join("");
          const legacy=entries!==children?"":children.length?ds.filter(d=>d.category_id===parent.id).map(x=>'<div class="plan-line"><div>'+esc(parent.name)+' (pos induk)<small>'+planStatus([x])+'</small></div><div>'+amountView(x.planned_amount)+(!sourceKind(parent.kind)&&p.status!=="CLOSED"?action("d"+x.id,"Ubah",()=>detailEdit(x)):"")+'</div></div>').join(""):"";
          return '<details class="category-group plan-group" data-plan-expand="cat-'+esc(parent.id)+'"><summary><div><strong>'+esc(parent.name)+'</strong><small>'+ds.length+' pos anggaran</small>'+distributionWarning(ds)+'</div><div class="plan-group-total"><strong>'+amountView(total)+'</strong>'+icon("chevron")+'</div></summary><div class="category-body">'+list+legacy+'</div></details>';
        });
        content=p?panel("Anggaran per kategori",'<p class="muted">Isi anggaran kategori umum. Pembayaran KPR tanpa anggaran dicatat sebagai realisasi, bukan rencana.</p><div class="category-list">'+groups.join("")+'</div>'):panel("Mulai perencanaan",'<p>Buat periode '+esc(monthLabelFor(period))+' untuk mulai mengisi anggaran dari Master Data.</p>'+action("plan","Buat periode",()=>dialog("Buat periode","<p>"+esc(monthLabelFor(period))+"</p>",()=>api("plans","POST",{year:Number(period.slice(0,4)),month:Number(period.slice(5))}))));
      }
      if (id === "planning") {
        if(settings.preferences.carry_suggestion&&p&&p.status!=="CLOSED"&&!p.carry_from_id){const preview=await get("carry");if(preview.available>0)content=panel("Sisa dana bulan sebelumnya", "<p>Dana yang bisa dibawa: "+rp(preview.available)+".</p>"+action("carry-pref","Bawa sisa dana",()=>dialog("Bawa sisa dana",field("amount","Nominal yang dibawa","number",preview.available),v=>api("carry?period="+encodeURIComponent(period),"POST",{amount:num(v.amount)}))))+content;}
        const {available,allocated}=planBudgetOverview(details,cats,p);
        content='<section class="balance"><div class="split" style="align-items:center"><small>Dana belum dialokasikan</small><button type="button" class="standard-icon" data-income-toggle aria-label="'+(incomeVisible?"Sembunyikan":"Tampilkan")+' nominal pemasukan dan dana tersedia" aria-pressed="'+incomeVisible+'" title="'+(incomeVisible?"Sembunyikan":"Tampilkan")+' nominal pemasukan dan dana tersedia">'+icon(incomeVisible?"eye":"eyeOff")+'</button></div><strong class="amount"><span data-income-amount="'+esc(rp(available-allocated))+'">'+(incomeVisible?rp(available-allocated):"Rp ••••••")+'</span></strong><div class="overview-metrics"><div class="metric"><small>Dana tersedia</small><strong><span data-income-amount="'+esc(rp(available))+'">'+(incomeVisible?rp(available):"Rp ••••••")+'</span></strong></div><div class="metric"><small>Total rencana</small><strong><span data-income-amount="'+esc(rp(allocated))+'">'+(incomeVisible?rp(allocated):"Rp ••••••")+'</span></strong></div></div></section>'+content;
      }
      if (id === "allocation") {
        const moveOptions = details
          .filter(
            (d) => cats.find((c) => c.id === d.category_id)?.kind === "EXPENSE",
          )
          .map((d) => ({ id: d.id, name: catName(d.category_id) }));
        content = panel(
          "Pindahkan anggaran",
          (moveOptions.length > 1
            ? action("move", "Pindahkan anggaran", () =>
                dialog(
                  "Pindahkan anggaran",
                  select("from_detail_id", "Asal", moveOptions) +
                    select(
                      "to_detail_id",
                      "Tujuan",
                      moveOptions,
                      moveOptions[1]?.id,
                    ) +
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
            : "<p>Tambahkan minimal dua pos anggaran untuk memindahkan dana.</p>") +
            rows(
              moves,
              (x) =>
                rp(x.amount) +
                " · " +
                esc(
                  catName(
                    details.find((d) => d.id === x.from_detail_id)?.category_id,
                  ),
                ) +
                " → " +
                esc(
                  catName(
                    details.find((d) => d.id === x.to_detail_id)?.category_id,
                  ),
                ) +
                " · " +
                esc(x.reason),
            ),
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
      if (id === "realization") {
        const labels={INCOME:"Pendapatan",EXPENSE:"Pengeluaran",DEBT_PAYMENT:"Bayar utang",KPR_PAYMENT:"Cicilan KPR",CREDIT_CARD_PAYMENT:"Bayar kartu kredit",RECEIVABLE_PAYMENT:"Pengembalian piutang",SAVING_DEPOSIT:"Setoran tabungan",SAVING_WITHDRAWAL:"Penarikan tabungan",INVESTMENT_BUY:"Pembelian investasi",INVESTMENT_SELL:"Penjualan investasi",TRANSFER:"Transfer",ADJUSTMENT:"Penyesuaian"};
        const editable=x=>p?.status!=="CLOSED"&&["INCOME","EXPENSE"].includes(x.kind)&&!x.obligation_id&&!x.from_account_id&&!x.to_account_id&&!x.related_transaction_id&&!x.has_related&&!x.split_id;
        const item=x=>'<div><strong>'+esc(labels[x.kind]||x.kind)+' · '+rp(x.amount)+'</strong><small>'+esc(displayDate(x.transaction_date))+' · '+esc(catName(x.category_id))+(x.plan_detail_id?' · Terhubung anggaran':' · Tanpa pos anggaran')+(x.payment_method_name?' · '+esc(x.payment_method_name):'')+'</small>'+(x.notes?'<p>'+esc(x.notes)+'</p>':'')+'</div>'+(editable(x)?action("t"+x.id,"Ubah",()=>txEdit(x))+action("dt"+x.id,"Hapus",()=>dialog("Hapus transaksi","<p>"+esc(labels[x.kind])+" · "+rp(x.amount)+"</p><p>Realisasi periode akan dihitung ulang.</p>",()=>api("transactions/"+x.id,"DELETE"))):"");
        const used=sum(tx.filter(t=>["EXPENSE","KPR_PAYMENT","DEBT_PAYMENT","CREDIT_CARD_PAYMENT"].includes(t.kind)));
        const income=sum(tx.filter(t=>t.kind==="INCOME")),budget=planned("EXPENSE")+planned("OBLIGATION");
        const unlinked=sum(tx.filter(t=>t.kind==="EXPENSE"&&!t.plan_detail_id));
        const linked=details.filter(d=>["EXPENSE","OBLIGATION"].includes(cats.find(c=>c.id===d.category_id)?.kind));
        content=summaryCards([["Pendapatan aktual",income,""],["Anggaran pengeluaran",budget,""],["Realisasi pengeluaran",used,"Tidak termasuk distribusi"],["Sisa anggaran",budget-used,""]])+heroCard("Uang yang sudah kamu pakai",used,budget>0?(used/budget*100).toLocaleString("id-ID",{maximumFractionDigits:1})+"% dari rencana "+rp(budget):"Belum ada rencana pengeluaran","peach")+panel("Rincian per pos",rows(linked,d=>'<div><strong>'+esc(catName(d.category_id))+'</strong><small>Rencana '+rp(d.planned_amount)+' · Sisa '+rp(d.planned_amount-actual(d))+'</small></div><strong>'+rp(actual(d))+'</strong>')+(unlinked?'<p>Pengeluaran tanpa pos anggaran: '+rp(unlinked)+'</p>':""))+panel("Transaksi",(p?.status!=="CLOSED"?action("tx","Tambah transaksi",()=>txEdit()):"<p>Periode terkunci.</p>")+rows(tx,item));
      }
    } else if(id==="mortgage"){
      const [schedule,mortgageAccounts]=await Promise.all([get("mortgage-schedule"),get("accounts")]);
      content=renderMortgagePage({schedule,period,action,dialog,api,rp,esc,panel,icon,moneyView:n=>maskedMoney(n,kprVisible,"kpr"),eye:()=>moneyEye("kpr",kprVisible),categories:cats,accounts:mortgageAccounts,calculator:debtCalculator});

    } else if(id==="debts"||id==="credit-cards") {
      const isCard=id==="credit-cards",tab=isCard?cardTab:debtTab;
      const [allObs,positions,plans,splits,billItems,portfolioAccounts]=await Promise.all([get("obligations"),tab==="HISTORY"||tab==="SPLIT"?Promise.resolve([]):get("plan-details"),get("plans"),isCard&&tab==="SPLIT"?get("obligation-splits"):Promise.resolve([]),isCard&&tab!=="HISTORY"?get("bill-items"):Promise.resolve([]),!isCard&&tab!=="HISTORY"?get("portfolios"):Promise.resolve([])]);
      const obs=allObs.filter(x=>(isCard?x.kind==="CREDIT_CARD":["DEBT","RECEIVABLE"].includes(x.kind))).map(x=>({...x,paid_amount_global:x.paid_amount,paid_amount:x.paid_amount_period??x.paid_amount,asOfActive:!(x.effective_date||x.start_date)||(x.effective_date||x.start_date).slice(0,7)<=period}));
      const debtPlan=plans[0],debtRemaining=remainingDebt;
      const cardInPeriod=o=>Number(o.paid_amount_month||0)>0||(o.due_date||o.effective_date||o.start_date||'').slice(0,7)<=period&&remainingDebt({...o,paid_amount:Math.max(0,o.paid_amount-Number(o.paid_amount_month||0))})>0;
      const debtInPeriod=o=>Number(o.paid_amount_month||0)>0||o.asOfActive&&remainingDebt({...o,paid_amount:Math.max(0,o.paid_amount-Number(o.paid_amount_month||0))})>0;
      const periodObs=obs.filter(isCard?cardInPeriod:debtInPeriod);
      const outstandingObs=periodObs.filter(o=>o.asOfActive&&remainingDebt(o)>0);
      const iconAction=(key,label,glyph,fn,tone="")=>{actions[key]=fn;return '<button type="button" class="debt-icon '+tone+'" data-action="'+esc(key)+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+icon(glyph)+'</button>';};
      const form = (x, preset) => {
        {
          const labels={DEBT:"Utang",CREDIT_CARD:"Kartu kredit",RECEIVABLE:"Piutang"};
          const kind=x?.kind||(isCard?"CREDIT_CARD":preset||"DEBT");
          const existing=billItems.filter(r=>r.obligation_id===x?.id);
          const paidCardTotal=Number(x?.paid_amount_global??x?.paid_amount??0);
          const editableCardTotal=!!(x&&isCard&&x.kind==="CREDIT_CARD"&&x.status==="ACTIVE"&&!existing.length&&!Number(x.other_amount)&&!Number(x.tenor)&&!Number(x.opening_paid_installments)&&debtPlan?.status!=="CLOSED");
          const el=dialog(x?"Ubah "+labels[kind]:"Tambah "+labels[kind],
            (x||preset||isCard?'':select("kind","Jenis",Object.entries(labels).filter(([k])=>k!=="CREDIT_CARD").map(([id,name])=>({id,name})),kind))+
            field("name",isCard?"Nama tagihan":"Nama","text",x?.name||(isCard?new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(period+"-01T00:00:00Z")):""))+(!x&&!isCard?'<div data-investment-link>'+select("portfolio_id","Portofolio investasi (opsional)",[{id:"",name:"Utang biasa"},...portfolioAccounts.filter(a=>a.active&&a.kind==="INVESTMENT"&&a.portfolio_category_id&&a.portfolio_type).map(a=>({id:a.id,name:a.name}))])+"</div>":x?.account_id?'<p class="muted">Portofolio: '+esc(portfolioAccounts.find(a=>a.id===x.account_id)?.name||"Investasi")+'</p>':"")+
            field("principal",isCard?"Total tagihan (Rp)":"Total cicilan / tagihan (Rp)","number",x?.principal??"")+
            (isCard&&!x?'<label>Metode pembayaran<select data-card-mode><option value="full">Bayar penuh</option><option value="installment">Cicilan</option></select></label><div data-card-tenor>'+field("tenor","Tenor (bulan)","number",0)+'</div>':field("tenor","Tenor (bulan, 0 = bayar sekaligus)","number",x?.tenor??0))+
            '<div data-monthly>'+field("installment_amount","Nominal cicilan per bulan (Rp)","number",x?.installment_amount??"")+'<small data-last></small></div>'+
            '<label>'+(isCard?"Jatuh tempo":"Jatuh tempo / cicilan pertama")+'<input required type="date" name="due_date" value="'+esc(x?.due_date||(!x?period+"-01":""))+'"></label>'+
            '<details><summary>Informasi tambahan</summary>'+field("opening_paid_installments","Cicilan awal terbayar","number",x?.opening_paid_installments??0)+'</details>'+
            (isCard?'<details><summary>Keterangan (opsional)</summary><label>Keterangan<textarea name="notes" maxlength="1000">'+esc(x?.notes||"")+'</textarea></label></details>':'<label>Keterangan<textarea name="notes" maxlength="1000">'+esc(x?.notes||"")+'</textarea></label>')+
            (!x&&isCard?'<details><summary>Bagi tagihan (opsional)</summary><fieldset data-bill><div class="bill-toolbar"><small>Rincian belanja per orang</small><button type="button" class="debt-icon" data-bill-add aria-label="Tambah rincian" title="Tambah rincian">'+icon("plus")+'</button></div><div data-bill-rows></div><div class="bill-total"><p data-bill-total></p><button type="button" class="debt-icon" data-use-total aria-label="Gunakan total rincian" title="Gunakan total rincian">'+icon("check")+'</button></div></fieldset></details>':x?splitSummary(existing,x.principal):""),
            v=>{
              const k=x?.kind||(isCard?"CREDIT_CARD":preset||v.kind||kind),tenor=num(v.tenor??0),total=num(v.principal),monthly=tenor?num(v.installment_amount):null,opening=tenor?num(v.opening_paid_installments):0;
              if(total<=0||tenor>600||tenor&&(!monthly||monthly*(tenor-1)>=total||!v.due_date||opening>tenor))throw Error("Periksa total, tenor, cicilan, dan jatuh tempo.");
              if(editableCardTotal&&total<paidCardTotal)throw Error("Total tagihan tidak boleh lebih kecil dari pembayaran tercatat "+rp(paidCardTotal)+". Koreksi pembayaran terlebih dahulu jika nominal pembayaran salah.");
              const items=!x&&k==="CREDIT_CARD"?Array.from(el.querySelectorAll("[data-bill-row]"),r=>({description:r.querySelector("[data-desc]").value.trim(),name:r.querySelector("[data-person]").value.trim(),amount:num(moneyRaw(r.querySelector("[data-amount]").value))})):[];
              if(items.length&&items.reduce((n,r)=>n+r.amount,0)!==total)throw Error("Total rincian harus sama dengan total tagihan.");
              return api("obligations"+(x?"/"+x.id:""),x?"PATCH":"POST",{kind:k,name:v.name,principal:total,...(editableCardTotal?{expected_principal:x.principal}:{}),tenor:tenor||null,installment_amount:monthly,opening_paid_installments:opening,start_date:x?.start_date??null,due_date:v.due_date||null,notes:v.notes||"",...(!x&&k==="DEBT"&&v.portfolio_id?{portfolio_id:v.portfolio_id}:{}),...(!x&&k==="CREDIT_CARD"?{bill_items:items}:{})});
            });
          el.classList.add("debt-form");
          const principal=el.querySelector("[name=principal]"),tenor=el.querySelector("[name=tenor]"),monthly=el.querySelector("[name=installment_amount]"),opening=el.querySelector("[name=opening_paid_installments]"),bill=el.querySelector("[data-bill]"),kindField=el.querySelector("[name=kind]");
          let manual=!!x;const value=i=>Number(moneyRaw(i.value))||0;
          const sync=()=>{const t=Number(tenor.value)||0,total=value(principal);const active=t>0;el.querySelector("[data-monthly]").hidden=!active;const extra=opening.closest('details');if(isCard&&!x&&extra)extra.hidden=!active;monthly.disabled=!active;monthly.required=active;opening.disabled=!active;opening.required=active;
            if(active&&!manual){monthly.value=String(Math.floor(total/t));formatMoneyInput(monthly);}
            const last=total-(t-1)*value(monthly);el.querySelector("[data-last]").textContent=active&&total>0?"Cicilan terakhir: "+rp(last)+" · nominal bulanan dapat diubah.":"";
            const current=kindField?.value||kind;const link=el.querySelector("[data-investment-link]");if(link){link.hidden=current!=="DEBT";link.querySelector("select").disabled=link.hidden;}if(bill){bill.hidden=bill.disabled=current!=="CREDIT_CARD";const sum=[...bill.querySelectorAll("[data-amount]")].reduce((n,i)=>n+value(i),0);bill.querySelector("[data-bill-total]").textContent="Total rincian "+rp(sum)+" · Selisih "+rp(total-sum);}
          };
          principal.addEventListener("input",sync);tenor.addEventListener("input",()=>{manual=false;sync();});monthly.addEventListener("input",()=>{manual=true;sync();});kindField?.addEventListener("change",sync);
          debtCalculator(principal);debtCalculator(monthly);
          if(x){principal.readOnly=!editableCardTotal;tenor.readOnly=true;monthly.readOnly=true;opening.readOnly=true;if(!isCard)principal.closest(".budget-input")?.querySelector("button")?.remove();monthly.closest(".budget-input")?.querySelector("button")?.remove();if(isCard&&(!editableCardTotal||paidCardTotal>0)){const note=document.createElement("small");note.className="muted";note.textContent=editableCardTotal?"Sudah dibayar "+rp(paidCardTotal)+". Total tagihan tidak boleh lebih kecil dari pembayaran tercatat.":"Nominal terkunci; kalkulator tetap dapat digunakan untuk menghitung.";principal.closest(".budget-input")?.after(note);}}
          if(bill){
            bill.querySelector("[data-bill-add]").onclick=()=>{const row=document.createElement("div");row.dataset.billRow="";row.className="bill-item";row.innerHTML='<div class="bill-item-head"><strong>Rincian belanja</strong><button type="button" class="debt-icon danger" aria-label="Hapus rincian" title="Hapus rincian">'+icon("trash")+'</button></div><label>Rincian<input data-desc maxlength="200" required placeholder="Contoh: belanja A"></label><label>Nama orang<input data-person maxlength="100" required placeholder="Contoh: Ulil"></label><label>Nominal (Rp)<input data-amount required inputmode="text"></label>';bill.querySelector("[data-bill-rows]").append(row);const amt=row.querySelector("[data-amount]");debtCalculator(amt);amt.addEventListener("input",sync);row.querySelector("button[aria-label='Hapus rincian']").onclick=()=>{row.remove();sync();};sync();};
            bill.querySelector("[data-use-total]").onclick=()=>{principal.value=String([...bill.querySelectorAll("[data-amount]")].reduce((n,i)=>n+value(i),0));formatMoneyInput(principal);manual=false;sync();};
          }
          const cardMode=el.querySelector("[data-card-mode]");
          if(cardMode){const wrap=el.querySelector("[data-card-tenor]");const modeSync=()=>{const installment=cardMode.value==="installment";wrap.hidden=!installment;tenor.disabled=!installment;tenor.min=installment?"2":"0";tenor.max="600";tenor.value=installment?String(Math.max(2,Number(tenor.value)||3)):"0";manual=false;sync();};cardMode.addEventListener("change",modeSync);modeSync();}
          sync();return el;
        }
      };
      const tabs=isCard?[["ALL","Ringkasan","chart"],["BILLS","Tagihan","credit"],["SPLIT","Bagi tagihan","splitNav"],["HISTORY","Riwayat","history"]]:[["ALL","Ringkasan","chart"],["DEBT","Utang","debtNav"],["RECEIVABLE","Piutang","person"],["HISTORY","Riwayat","history"]];
      const tabbar='<div class="debt-nav mobile-subnav">'+tabs.map(([k,label,glyph])=>{const key="debt-tab-"+k;actions[key]=()=>{if(isCard)cardTab=k;else debtTab=k;historyPage=0;show();};return '<button type="button" data-action="'+key+'" aria-current="'+(tab===k?"page":"false")+'">'+icon(glyph)+'<span>'+label+'</span></button>';}).join("")+'</div>';
      const sum=xs=>xs.reduce((n,o)=>n+(o.asOfActive?remainingDebt(o):0),0);
      const due=periodObs.filter(o=>o.asOfActive&&o.kind!=="RECEIVABLE"&&o.status==="ACTIVE"&&remainingDebt(o)>0&&o.due_date&&debtNextDate(o)?.slice(0,7)<=period).reduce((n,o)=>n+debtInstallment(o),0);
      const debtGroup=isCard?"card":"debt",debtMoney=n=>maskedMoney(n,isCard?cardVisible:debtVisible,debtGroup);
      const hero='<section class="debt-hero"><div class="split"><small>'+(isCard?"Sisa tagihan kartu kredit":"Sisa utang")+' · akhir periode</small>'+moneyEye(debtGroup,isCard?cardVisible:debtVisible)+'</div><strong>'+debtMoney(sum(periodObs.filter(o=>o.kind!=="RECEIVABLE")))+'</strong><div><span><small>'+(isCard?"Tagihan bulan ini":"Sisa piutang")+'</small><b>'+debtMoney(isCard?due:sum(periodObs.filter(o=>o.kind==="RECEIVABLE")))+'</b></span><span><small>'+(isCard?"Tagihan aktif":"Jatuh tempo bulan ini")+'</small><b>'+(isCard?periodObs.filter(o=>o.asOfActive&&o.status==="ACTIVE"&&remainingDebt(o)>0).length+" tagihan":debtMoney(due))+'</b></span></div></section>';
      const add=action("debt-add","Tambah "+(isCard?"tagihan":tab==="RECEIVABLE"?"piutang":"utang"),()=>form(undefined,isCard?"CREDIT_CARD":tab==="DEBT"||tab==="RECEIVABLE"?tab:undefined));
      const head=(title,buttons="")=>'<div class="debt-section-head"><h2>'+esc(title)+'</h2><div>'+buttons+'</div></div>';
      const empty=message=>'<div class="debt-empty">'+icon(isCard?"credit":"wallet")+'<strong>'+esc(message)+'</strong><small>Gunakan tombol Tambah untuk mulai mencatat.</small></div>';
      const compactDebt=o=>{
        const left=remainingDebt(o),paid=Math.max(0,o.principal-left),pct=o.principal?Math.min(100,100*paid/o.principal):0,receipt=o.kind==="RECEIVABLE",count=debtPaidCount(o),next=debtNextDate(o);
        const globalO={...o,paid_amount:o.paid_amount_global??o.paid_amount};const canPay=remainingDebt(globalO)>0&&o.status==="ACTIVE"&&debtPlan?.status!=="CLOSED";
        const key="debt-detail-"+o.id;actions[key]=()=>{
          const linked=positions.filter(d=>d.obligation_id===o.id||o.account_id&&!d.obligation_id&&d.category_id===o.portfolio_category_id);
          const d=dialog("Detail · "+o.name,'<div class="debt-pay-summary"><small>Sisa '+(receipt?"piutang":isCard?"tagihan":"utang")+'</small><strong>'+rp(left)+'</strong></div><div class="debt-detail-grid"><div><small>Total</small><strong>'+rp(o.principal)+'</strong></div><div><small>'+ (receipt?"Dikembalikan":"Sudah dibayar")+'</small><strong>'+rp(paid)+'</strong></div></div>'+
            (o.tenor?'<p>Cicilan '+count+' / '+o.tenor+' · '+rp(o.installment_amount)+'/bulan</p>':'<p>Pembayaran fleksibel / sekaligus</p>')+
            '<p>Jatuh tempo pertama: '+esc(debtDateLabel(o.due_date))+'</p>'+(next?'<p>Jatuh tempo berikutnya: '+esc(debtDateLabel(next))+'</p>':'')+
            (linked.length?'<p>Pos periode terpilih: '+linked.map(x=>esc(catName(x.category_id))+" · "+rp(x.planned_amount)).join(", ")+'</p>':'')+
            (o.account_id?'<p>Portofolio: '+esc(portfolioAccounts.find(a=>a.id===o.account_id)?.name||"Investasi")+'</p>':'')+(isCard?splitSummary(billItems.filter(r=>r.obligation_id===o.id),o.principal)+(o.other_amount?'<p>Bagian pihak lain: '+rp(o.other_amount)+'</p>':''):'')+'<p>'+esc(o.notes||"Tidak ada keterangan")+'</p>',async()=>{});
          d.classList.add("debt-form","debt-detail-dialog");d.querySelector(".actions button:not([type])").remove();d.querySelector("[data-cancel]").textContent="Tutup";
          const edit=document.createElement("button");edit.type="button";edit.textContent="Ubah";edit.onclick=()=>{d.close();form(o);};d.querySelector(".actions").prepend(edit);
          if(!o.has_links){const remove=document.createElement("button");remove.type="button";remove.className="debt-remove";remove.textContent="Hapus";remove.onclick=()=>{d.close();del("obligations",o);};d.querySelector(".actions").prepend(remove);}
        };
        const detail='<button type="button" class="debt-icon" data-action="'+esc(key)+'" title="Lihat detail" aria-label="Lihat detail">'+icon("chevron")+'</button>';
        const pay=canPay?action("debt-pay-"+o.id,receipt?"Terima pembayaran":"Bayar",()=>payDebt(globalO,positions,debtPlan)):"";
        return '<article class="debt-record debt-compact"><div class="debt-record-head"><span class="debt-record-icon">'+icon(isCard?"credit":receipt?"person":o.account_id?"trend":"wallet")+'</span><div class="debt-record-name"><strong>'+esc(o.name)+'</strong><small>'+ (!o.asOfActive?"Mulai setelah periode dipilih":receipt?"Total piutang":isCard?"Total tagihan":o.account_id?"Total cicilan investasi":"Total utang")+'</small><b>'+debtMoney(o.principal)+'</b>'+(left>0&&left<o.principal?'<small>Sisa '+(isCard?"tagihan":receipt?"piutang":"utang")+': '+debtMoney(left)+'</small>':"")+'</div><span class="debt-status '+(left===0?"done":"active")+'">'+(left===0?"Lunas":remainingDebt(globalO)===0?"Lunas setelah periode":o.status==="ACTIVE"?"Berjalan":"Nonaktif")+'</span></div>'+
          (o.installment_amount&&o.tenor?'<div class="debt-progress"><span style="width:'+pct.toFixed(2)+'%"></span></div><small class="debt-progress-caption">'+count+' / '+o.tenor+' cicilan lunas · '+Math.round(pct)+'%</small>':'<small class="debt-progress-caption">Pembayaran fleksibel / sekaligus</small>')+
          '<div class="debt-record-foot"><div><small>'+(next?"Jatuh tempo "+esc(debtDateLabel(next)):"Tidak ada tagihan berikutnya")+'</small><b>'+ (left>0?debtMoney(debtInstallment(o)):"Lunas")+'</b></div><div class="debt-actions">'+detail+pay+'</div></div></article>';
      };
      const card=compactDebt;
      if(tab==="HISTORY"){
        const result=await api("transactions?period="+encodeURIComponent(period)+"&history="+(isCard?"CARD":"DEBT")+"&page="+historyPage),history=result.rows;
        const paging='<div class="split">'+(historyPage>0?action("history-prev","Sebelumnya",()=>{historyPage--;show();}):"<span></span>")+'<small>Halaman '+(historyPage+1)+'</small>'+(result.has_more?action("history-next","Berikutnya",()=>{historyPage++;show();}):"<span></span>")+'</div>';
        content='<section class="panel debt-panel">'+head("Riwayat pembayaran")+(history.length?history.map(t=>'<div class="debt-history"><div><strong>'+esc(allObs.find(o=>o.id===t.obligation_id)?.name||"Kewajiban")+'</strong><small>'+esc(debtDateLabel(t.transaction_date))+'</small><b>'+rp(t.amount)+'</b></div><div class="debt-actions">'+(debtPlan?.status!=="CLOSED"&&!t.has_related&&!t.related_transaction_id&&!t.split_id&&!t.from_account_id&&!t.to_account_id?iconAction("edit-pay-"+t.id,"Koreksi","edit",()=>dialog("Koreksi nominal",field("amount","Nominal","number",t.amount),v=>api("obligation-payments/"+t.id,"PATCH",{amount:num(v.amount),expected_amount:t.amount})))+iconAction("undo-pay-"+t.id,"Hapus","trash",()=>dialog("Koreksi pembayaran","<p>Hapus pembayaran ini?</p>",()=>api("obligation-payments/"+t.id,"DELETE")),"danger"):"")+'</div></div>').join(""):empty("Belum ada riwayat"))+paging+'</section>';
      }else if(isCard&&tab==="SPLIT"){
        const cards=periodObs.filter(o=>o.asOfActive&&billItems.some(x=>x.obligation_id===o.id));
        const outstandingSplits=splits.filter(x=>obs.some(o=>o.id===x.obligation_id&&o.asOfActive)&&Number(x.amount)>Number(x.paid_amount||0));
        content='<section class="panel debt-panel">'+head("Rincian pembagian tagihan",add)+(cards.length?cards.map(o=>'<article class="debt-record"><strong>'+esc(o.name)+'</strong>'+splitSummary(billItems.filter(x=>x.obligation_id===o.id),o.principal)+'</article>').join(""):empty("Belum ada pembagian tagihan"))+(outstandingSplits.length?'<h3>Pembagian piutang belum lunas</h3>'+outstandingSplits.map(x=>'<div class="debt-history"><span>'+esc(x.participant_name)+'</span><b>'+rp(x.amount)+'</b></div>').join(""):"")+'</section>';
      }else{
        const visible=outstandingObs;
        const paidCards=periodObs.filter(o=>remainingDebt(o)===0);
        const debtGroups=kind=>[[kind==="DEBT"?"Utang":"Piutang",visible.filter(o=>o.kind===kind)],[kind==="DEBT"?"Utang lunas":"Piutang lunas",paidCards.filter(o=>o.kind===kind)]];
        const groups=isCard?[["Belum lunas",visible],["Lunas · Riwayat tagihan",paidCards]]:tab==="ALL"?[...debtGroups("DEBT"),...debtGroups("RECEIVABLE")]:debtGroups(tab);
        content='<section class="panel debt-panel">'+head(isCard?"Tagihan kartu kredit":"Daftar kewajiban",add)+groups.map(([label,items])=>'<h3 class="debt-group-label">'+esc(label)+' <span>'+items.length+'</span></h3>'+(items.length?items.map(card).join(""):empty(isCard?"Tidak ada tagihan "+(label.startsWith("Lunas")?"lunas":"belum lunas"):"Tidak ada "+label.toLowerCase()))).join("")+'</section>';
      }
      content=hero+tabbar+content;
    } else if (id === "savings") {
      const [positions,allAccounts,tx,plans,presets,obligations,assetDistributions]=await Promise.all([get("plan-details"),get("accounts"),api("transactions?period="+encodeURIComponent(period)+"&scope=assets"),get("plans"),get("asset-allocation"),get("obligations"),get("distributions")]);
      const accounts=allAccounts.filter(a=>["SAVING","INVESTMENT"].includes(a.kind)),open=plans[0]?.status!=="CLOSED";
      const labels={SAVING_DEPOSIT:"Setoran tabungan",SAVING_WITHDRAWAL:"Penggunaan tabungan",INVESTMENT_BUY:"Penambahan investasi",INVESTMENT_SELL:"Pencairan investasi",DEBT_PAYMENT:"Cicilan investasi"};
      const history=tx.filter(t=>t.kind==="DEBT_PAYMENT"?accounts.some(a=>a.id===t.to_account_id):Object.hasOwn(labels,t.kind)),sum=xs=>xs.reduce((n,x)=>n+x.amount,0);
      const assetCats=accounts.filter(a=>a.active&&a.portfolio_type&&cats.some(c=>c.id===a.portfolio_category_id&&c.active&&["SAVING","INVESTMENT"].includes(c.kind)&&!cats.some(z=>z.active&&z.parent_id===c.id)));
      const allocationDialog=()=>{
        if(!accounts.some(a=>a.active)){location.hash="portfolios";return;}
        const d=dialog("Kalkulator alokasi · "+monthLabelFor(period),field("amount","Total dana (Rp)","number",Math.max(0,planBudgetOverview(positions,cats,plans[0]).remaining))+
          '<p class="muted">Default dari dana belum dialokasikan pada periode ini. Nominal dapat diubah sesuai kebutuhan.</p><div class="asset-alloc-top" data-top></div><p class="muted">Nominal manual bersifat tetap. Persentase dihitung dari dana setelah nominal manual dikurangi.</p><div class="asset-alloc-rows"><div class="asset-alloc-tablehead"><span>Portofolio</span><span>Metode</span><span>Nilai</span><span>Hasil (Rp)</span></div>'+accounts.filter(a=>a.active).map(c=>{const ready=assetCats.some(a=>a.id===c.id),pref=presets.find(p=>p.portfolio_id===c.id);return '<section class="asset-alloc-row" data-category="'+esc(c.id)+'" data-ready="'+(ready?"1":"0")+'"><div class="asset-alloc-name"><strong>'+esc(c.name)+'</strong><small>'+esc(assetTypeLabel(c))+(ready?' · '+esc(catName(c.portfolio_category_id)):' · Belum dipetakan')+'</small>'+(!ready?'<a href="#portfolios" data-map-link>Lengkapi master</a>':"")+'</div><label class="asset-alloc-method"><span>Metode</span><select aria-label="Metode '+esc(c.name)+'" '+(!ready?"disabled":"")+'>'+[{id:"OFF",name:"Tidak dialokasikan"},{id:"MANUAL",name:"Manual"},{id:"PERCENT",name:"Persentase"}].map(o=>'<option value="'+o.id+'" '+((ready?(pref?.mode||"OFF"):"OFF")===o.id?"selected":"")+'>'+o.name+'</option>').join("")+'</select></label><label data-value-label><span data-unit>Nilai</span><input aria-label="Nilai '+esc(c.name)+'" data-val inputmode="decimal" value="'+esc(pref?.mode==="PERCENT"?String(pref.value/100).replace(".",","):pref?.value??0)+'"></label><div class="asset-alloc-result"><small>Hasil alokasi</small><strong data-result>Rp0</strong></div></section>';}).join("")+'</div><div class="asset-alloc-totals" data-totals></div><label class="asset-check"><input type="checkbox" name="remember" checked> Simpan pengaturan untuk bulan berikutnya</label><label class="asset-check" data-replace hidden><input type="checkbox" name="replace"> Saya setuju memperbarui nominal anggaran yang sudah ada</label>',async v=>{
            const model=compute();if(!model.valid)throw Error(model.error);if(model.changed&&!v.replace)throw Error("Konfirmasi perubahan anggaran terlebih dahulu.");
            await api("asset-allocation","POST",{period,total:model.total,rows:model.rows.map(r=>({portfolio_id:r.category_id,mode:r.mode,value:r.value})),expected:[...new Set(model.rows.map(r=>assetCats.find(a=>a.id===r.category_id).portfolio_category_id))].map(category_id=>({category_id,amount:positions.find(p=>p.category_id===category_id&&!p.obligation_id)?.planned_amount??null})),remember:!!v.remember});
          });
        d.classList.add("debt-form","asset-alloc-dialog");const totalInput=d.querySelector("[name=amount]");debtCalculator(totalInput);
        const nodes=[...d.querySelectorAll("[data-category]")];
        const compute=()=>{
          const total=Number(moneyRaw(totalInput.value)),rows=[];let fixed=0,weight=0,error="";
          for(const node of nodes){const mode=node.querySelector("select").value,input=node.querySelector("[data-val]");const raw=Number(input.value.replace(/\./g,"").replace(",","."));const value=mode==="PERCENT"?Math.round(raw*100):raw;
            if(mode==="OFF")continue;if(!Number.isSafeInteger(value)||value<0||mode==="PERCENT"&&(value>10000||Math.abs(raw*100-value)>0.000001))error="Nominal atau persentase tidak valid.";
            rows.push({category_id:node.dataset.category,mode,value});if(mode==="MANUAL")fixed+=value;else weight+=value;
          }
          const remaining=total-fixed;if(!Number.isSafeInteger(total)||total<=0||!Number.isSafeInteger(fixed)||remaining<0||!rows.length||rows.length>60||weight>10000||remaining>0&&weight!==10000)error=error||"Total dana harus positif; persentase sisa harus 100%.";
          let cum=0n,prev=0n;const results=new Map();
          for(const r of rows){let amount=0;if(r.mode==="MANUAL"&&Number.isSafeInteger(r.value)&&r.value>=0)amount=r.value;else if(r.mode==="PERCENT"&&Number.isSafeInteger(remaining)&&remaining>=0&&Number.isSafeInteger(r.value)&&r.value>=0&&r.value<=10000){cum+=BigInt(r.value);const next=BigInt(remaining)*cum/10000n;amount=Number(next-prev);prev=next;}results.set(r.category_id,amount);}
          const grouped=new Map();for(const r of rows){const c=assetCats.find(a=>a.id===r.category_id).portfolio_category_id;grouped.set(c,(grouped.get(c)||0)+(results.get(r.category_id)||0));}const changed=[...grouped].some(([c,n])=>positions.some(p=>p.category_id===c&&!p.obligation_id));
          const allocated=[...results.values()].reduce((n,v)=>n+v,0);return {total,rows,fixed,weight,remaining,allocated,results,changed,valid:!error,error};
        };
        const sync=()=>{const m=compute();for(const n of nodes)n.querySelector("[data-result]").textContent=rp(m.results.get(n.dataset.category)||0);d.querySelector("[data-top]").innerHTML='<div><small>Manual (tetap)</small><strong>'+rp(m.fixed)+'</strong></div><div><small>Dana untuk persentase</small><strong>'+rp(m.remaining)+'</strong></div>';
          d.querySelector("[data-totals]").innerHTML='<div class="split"><span>Total persentase</span><strong>'+(m.weight/100).toLocaleString("id-ID")+'%</strong></div><div class="split"><span>Total alokasi</span><strong>'+rp(m.allocated)+'</strong></div><div class="split"><span>Sisa belum dibagi</span><strong>'+rp(m.total-m.allocated)+'</strong></div><small>'+esc(m.error||"Siap diterapkan ke Rencana Bulanan.")+'</small>';
          d.querySelector("[data-replace]").hidden=!m.valid||!m.changed;d.querySelector("[name=replace]").required=m.valid&&m.changed;d.querySelector(".actions button:not([type])").disabled=!m.valid;
        };
        for(const n of nodes){const mode=n.querySelector("select"),input=n.querySelector("[data-val]"),label=n.querySelector("[data-value-label]");const setup=()=>{label.hidden=false;input.disabled=mode.value==="OFF";n.querySelector("[data-unit]").textContent=mode.value==="PERCENT"?"Persentase (%)":mode.value==="MANUAL"?"Nominal (Rp)":"Nilai";n.dataset.mode=mode.value;if(mode.value==="MANUAL"){debtCalculator(input);}else{const wrap=input.closest(".budget-input");if(wrap){wrap.before(input);wrap.remove();delete input.dataset.debtCalc;} }sync();};
          mode.addEventListener("change",()=>{input.value="0";setup();});input.addEventListener("input",sync);setup();}
        d.querySelectorAll("[data-map-link]").forEach(a=>a.addEventListener("click",()=>d.close()));totalInput.addEventListener("input",sync);d.querySelector(".actions button:not([type])").textContent="Terapkan ke Rencana";sync();
      };
      const moneyView=n=>'<span data-asset-money="'+esc(rp(n))+'">'+(assetVisible?rp(n):'Rp ••••••')+'</span>';
      const planInfo=x=>{const recorded=history.find(t=>["SAVING_DEPOSIT","INVESTMENT_BUY"].includes(t.kind)&&t.to_account_id===x.id&&t.plan_detail_id);const d=positions.find(p=>p.id===recorded?.plan_detail_id)||positions.find(p=>!p.obligation_id&&p.category_id===x.portfolio_category_id);let parts=[];try{parts=JSON.parse(d?.portfolio_allocation_json||"[]")}catch{}const paid=tx.filter(t=>t.plan_detail_id===d?.id&&t.to_account_id===x.id).reduce((n,t)=>n+t.amount,0),part=parts.find(p=>p.portfolio_id===x.id);return {d,paid,part,remaining:d?Math.max(0,part?part.amount-paid:d.planned_amount-tx.filter(t=>t.plan_detail_id===d.id).reduce((n,t)=>n+t.amount,0)):0};};
      const activeDebts=x=>obligations.filter(o=>o.kind==="DEBT"&&o.account_id===x.id&&o.status==="ACTIVE"&&remainingDebt(o)>0);
      const mutation=(x,deposit,edit=null)=>{
        const categoryOptions=cats.filter(c=>c.active&&c.kind===x.kind&&!cats.some(z=>z.active&&z.parent_id===c.id)).map(c=>({id:c.id,name:(c.parent_id?catName(c.parent_id)+" / ":"")+c.name}));
        const mapped=categoryOptions.length>0,bankOptions=allAccounts.filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind)&&a.id!==x.id);
        if(deposit&&(!mapped||!bankOptions.length)){const d=dialog("Lengkapi Master Data",'<p>'+(!mapped?"Hubungkan portofolio dengan subkategori aktif.":"Tambahkan rekening tujuan aktif.")+'</p><p><a href="'+(!mapped?'#portfolios':'#accounts')+'">Buka Master Data</a></p>',async()=>{});d.querySelector(".actions button:not([type])").remove();d.querySelector("[data-cancel]").textContent="Tutup";d.querySelector("a").onclick=()=>d.close();return;}
        const info=planInfo(x),sell=!deposit&&x.kind==="INVESTMENT",kind=x.kind==="SAVING"?(deposit?"SAVING_DEPOSIT":"SAVING_WITHDRAWAL"):(deposit?"INVESTMENT_BUY":"INVESTMENT_SELL");
        const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
        const oldBankRows=edit?assetDistributions.filter(z=>z.plan_detail_id===edit.plan_detail_id):[],oldBankChoices=[...new Set(oldBankRows.map(z=>z.account_id))].map(id=>({id,name:allAccounts.find(a=>a.id===id)?.name||"Rekening lama"})),oldBank=edit?.asset_bank_id||(oldBankChoices.length===1?oldBankChoices[0].id:"");
        const defaultCategory=edit?.category_id||positions.find(p=>p.id===edit?.plan_detail_id)?.category_id||history.find(t=>t.to_account_id===x.id&&categoryOptions.some(c=>c.id===t.category_id))?.category_id||x.portfolio_category_id;
        const d=dialog((edit?"Ubah setoran · ":deposit?"Tambah Dana · ":"Cairkan · ")+x.name,
          '<div class="debt-pay-summary"><small>Saldo modal tercatat</small><strong>'+moneyView(x.balance)+'</strong></div>'+
          (deposit?select("category_id","Pos Rencana Bulanan",[{id:"",name:"Pilih kategori / subkategori"},...categoryOptions],defaultCategory||"")+(edit&&oldBankChoices.length>1&&!edit.asset_bank_id?select("previous_bank_id","Rekening distribusi sebelumnya",[{id:"",name:"Pilih rekening lama"},...oldBankChoices],oldBank):"")+select("bank_id","Rekening tujuan distribusi",[{id:"",name:"Pilih bank"},...bankOptions.map(a=>({id:a.id,name:a.name+(a.account_number?" · "+a.account_number:"")}))],oldBank):"")+
          (sell?field("cost_basis","Modal yang dicairkan (Rp)","number",""):"")+
          field("amount",sell?"Hasil penjualan (Rp)":deposit?"Nominal penambahan (Rp)":"Nominal pencairan (Rp)","number",edit?edit.amount:deposit&&info.remaining?info.remaining:"")+
          field("transaction_date","Tanggal transaksi","date",edit?edit.transaction_date:today.slice(0,7)===period?today:period+"-01")+
          '<label>Keterangan<textarea name="notes" maxlength="1000">'+esc(edit?.notes||"")+'</textarea></label><div class="debt-pay-preview" data-asset-preview></div>'+
          (deposit?'<p class="debt-pay-note"><span>✓</span> Dana otomatis masuk ke Rencana Bulanan dan Distribusi Dana sesuai tanggal transaksi, lho!</p>':'<p class="muted">Pencairan mengurangi saldo portofolio, bukan menambah pendapatan bulanan.</p>'),
          async v=>{const amount=num(v.amount),cost=sell?num(v.cost_basis):amount;if(!amount||!cost||!v.transaction_date)throw Error("Lengkapi nominal dan tanggal transaksi.");
            if(deposit){if(!v.bank_id||!v.category_id)throw Error("Pilih pos rencana dan rekening tujuan.");return api("asset-deposit",edit?"PATCH":"POST",{account_id:x.id,category_id:v.category_id,bank_id:v.bank_id,amount,transaction_date:v.transaction_date,notes:v.notes||null,idempotency_key:d.dataset.requestId,...(edit?{id:edit.id,expected_amount:edit.amount,expected_detail_id:edit.plan_detail_id,expected_date:edit.transaction_date,previous_bank_id:v.previous_bank_id||oldBank||null}:{})});}
            return api("asset-transactions","POST",{kind,account_id:x.id,amount,cost_basis:cost,transaction_date:v.transaction_date,notes:v.notes||null,idempotency_key:d.dataset.requestId});});
        d.classList.add("debt-form","debt-integrated-pay");
        const amt=d.querySelector("[name=amount]"),cost=d.querySelector("[name=cost_basis]"),date=d.querySelector("[name=transaction_date]");
        debtCalculator(amt);if(cost)debtCalculator(cost);if(deposit){d.querySelector("[name=bank_id]").required=true;d.querySelector("[name=category_id]").required=true;const prev=d.querySelector("[name=previous_bank_id]");if(prev)prev.required=true;}date.required=true;
        const sync=()=>{const a=Number(moneyRaw(amt.value))||0,c=cost?Number(moneyRaw(cost.value))||0:a,p=date.value.slice(0,7);d.querySelector("[data-asset-preview]").textContent=sell?"Untung / rugi: "+rp(a-c):deposit?"Masuk periode "+(/^\d{4}-\d{2}$/.test(p)?monthLabelFor(p):"—"):"Saldo dikurangi "+rp(c);};
        amt.addEventListener("input",sync);cost?.addEventListener("input",sync);date.onchange=sync;sync();d.querySelector(".actions button:not([type])").textContent=edit?"Simpan perubahan":deposit?"Tambah & simpan":"Cairkan & simpan";
      };
      const addAsset=x=>{const debts=activeDebts(x);if(!debts.length)return mutation(x,true);if(debts.length===1)return payDebt(debts[0],positions,plans[0],planInfo(x).d);
        const d=dialog("Pilih cicilan · "+x.name,select("debt_id","Cicilan",debts.map(o=>({id:o.id,name:o.name+" · "+rp(remainingDebt(o))}))),async()=>{});d.querySelector(".actions button:not([type])").type="button";const b=d.querySelector(".actions button:last-child");b.textContent="Lanjut bayar";b.onclick=()=>{const o=debts.find(o=>o.id===d.querySelector("[name=debt_id]").value);d.close();if(o)payDebt(o,positions,plans[0],planInfo(x).d);};};
      const saving=accounts.filter(a=>a.kind==="SAVING").reduce((n,a)=>n+a.balance,0),investment=accounts.filter(a=>a.kind==="INVESTMENT").reduce((n,a)=>n+a.balance,0),total=saving+investment;
      const added=sum(history.filter(t=>["SAVING_DEPOSIT","INVESTMENT_BUY","DEBT_PAYMENT"].includes(t.kind))),removed=history.filter(t=>["SAVING_WITHDRAWAL","INVESTMENT_SELL"].includes(t.kind)).reduce((n,t)=>n+(t.cost_basis??t.amount),0),gain=history.filter(t=>t.kind==="INVESTMENT_SELL").reduce((n,t)=>n+t.amount-(t.cost_basis??t.amount),0);
      const hero='<section class="debt-hero asset-hero"><div class="split"><small>Total Tabungan &amp; Investasi</small><button type="button" class="standard-icon" data-asset-eye aria-label="'+(assetVisible?"Sembunyikan":"Tampilkan")+' nominal aset" aria-pressed="'+assetVisible+'">'+icon(assetVisible?"eye":"eyeOff")+'</button></div><strong>'+moneyView(total)+'</strong><div><span><small>Tabungan</small><b>'+moneyView(saving)+'</b></span><span><small>Investasi (modal)</small><b>'+moneyView(investment)+'</b></span><span><small>Masuk bulan ini</small><b>'+moneyView(added)+'</b></span><span><small>Modal / saldo keluar</small><b>'+moneyView(removed)+'</b></span><span><small>Untung / rugi terealisasi</small><b>'+moneyView(gain)+'</b></span></div></section>';
      const tabs=[["ALL","Ringkasan","chart"],["SAVING","Tabungan","savingNav"],["INVESTMENT","Investasi","trend"],["HISTORY","Riwayat","history"]];
      const nav='<div class="debt-nav mobile-subnav">'+tabs.map(([key,label,glyph])=>{actions["asset-tab-"+key]=()=>{assetTab=key;assetHistoryPage=0;show()};return '<button type="button" data-action="asset-tab-'+key+'" aria-current="'+(assetTab===key?"page":"false")+'">'+icon(glyph)+'<span>'+label+'</span></button>'}).join("")+'</div>';
      const visible=accounts.filter(a=>(assetTab==="ALL"||a.kind===assetTab)&&(assetFilter==="ALL"||(assetFilter==="INACTIVE"?!a.active:a.active)));
      const composition=Object.entries(accounts.reduce((m,a)=>(m[assetTypeLabel(a)]=(m[assetTypeLabel(a)]||0)+a.balance,m),{})).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]);
      const palette=categoricalColors;let offset=0;const circumference=2*Math.PI*52,positive=composition.reduce((n,x)=>n+x[1],0);
      const rings=composition.map(([name,value],i)=>{const length=positive?value/positive*circumference:0,svg='<circle cx="70" cy="70" r="52" fill="none" stroke="'+palette[i%palette.length]+'" stroke-width="20" stroke-dasharray="'+length+' '+circumference+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 70 70)"/>';offset+=length;return svg;}).join("");
      const chart=panel("Komposisi aset",'<div class="asset-chart"><div class="asset-ring"><svg viewBox="0 0 140 140" aria-hidden="true"><circle cx="70" cy="70" r="52" fill="none" stroke="#e5ebf2" stroke-width="20"/>'+rings+'</svg><div><small>Total aset</small><strong>'+moneyView(total)+'</strong></div></div><div class="asset-legend">'+(composition.length?composition.map(([name,value],i)=>'<div><i style="background:'+palette[i%palette.length]+'"></i><span>'+esc(name)+'</span><strong>'+Math.round(value/positive*100)+'%</strong></div>').join(""):'<p class="muted">Belum ada saldo.</p>')+'</div></div>');
      const editableDeposit=t=>open&&["SAVING_DEPOSIT","INVESTMENT_BUY"].includes(t.kind)&&t.plan_detail_id&&!t.has_related&&!t.related_transaction_id&&!t.split_id&&!t.obligation_id&&accounts.some(a=>a.id===t.to_account_id);
      const editDeposit=t=>mutation(accounts.find(a=>a.id===t.to_account_id),true,t);
      const depositEditAction=t=>editableDeposit(t)?action("edit-asset-"+t.id,"Edit",()=>editDeposit(t)):"";
      const editAssetFromCard=x=>{const options=history.filter(t=>t.to_account_id===x.id&&editableDeposit(t));if(options.length===1)return editDeposit(options[0]);const d=dialog("Pilih setoran · "+x.name,select("tx_id","Setoran",options.map(t=>({id:t.id,name:debtDateLabel(t.transaction_date)+" · "+rp(t.amount)+" · "+catName(t.category_id)}))),async()=>{});const b=d.querySelector(".actions button:not([type])");b.type="button";b.textContent="Lanjut edit";b.onclick=()=>{const t=options.find(z=>z.id===d.querySelector("[name=tx_id]").value);d.close();if(t)editDeposit(t);};};
      const detail=x=>{const info=planInfo(x),list=history.filter(t=>t.from_account_id===x.id||t.to_account_id===x.id),d=dialog("Detail · "+x.name,'<div class="debt-pay-summary"><small>Saldo modal</small><strong>'+moneyView(x.balance)+'</strong></div><p>'+esc(assetTypeLabel(x))+' · '+esc(catName(x.portfolio_category_id))+'</p>'+(info.d?'<p>Anggaran '+moneyView(info.part?.amount??info.d.planned_amount)+' · Realisasi '+moneyView(info.paid)+'</p>':'<p>Belum ada anggaran periode ini.</p>')+'<h3>Mutasi periode ini</h3>'+rows(list,t=>'<div><strong>'+esc(labels[t.kind])+'</strong><small>'+esc(debtDateLabel(t.transaction_date))+'</small><small>'+esc(catName(t.category_id))+'</small></div>'+moneyView(t.amount)+(editableDeposit(t)?'<button type="button" data-edit-deposit="'+esc(t.id)+'">Edit</button>':'')),async()=>{});d.querySelectorAll('[data-edit-deposit]').forEach(btn=>btn.onclick=()=>{const t=list.find(z=>z.id===btn.dataset.editDeposit);d.close();if(t)editDeposit(t);});d.classList.add("debt-form");d.querySelector(".actions button:not([type])").remove();d.querySelector("[data-cancel]").textContent="Tutup";};
      const assetRows=visible.map(x=>{const info=planInfo(x),debts=activeDebts(x),canEdit=history.some(t=>t.to_account_id===x.id&&editableDeposit(t));return '<article class="debt-record asset-compact"><div class="debt-record-head"><span class="debt-record-icon">'+icon(x.kind==="SAVING"?"wallet":"trend")+'</span><div class="debt-record-name"><strong>'+esc(x.name)+'</strong><small>'+esc(assetTypeLabel(x))+(x.active?"":" · Nonaktif")+'</small><b>'+moneyView(x.balance)+'</b></div>'+action("asset-detail-"+x.id,"Detail",()=>detail(x))+'</div>'+(info.d?'<small class="asset-plan-note">'+esc(catName(info.d.category_id))+' · Rencana '+moneyView(info.part?.amount??info.d.planned_amount)+' · Realisasi '+moneyView(info.paid)+'</small>':'')+(x.active?'<div class="asset-card-actions">'+action("asset-add-"+x.id,debts.length?"Bayar cicilan":"Tambah Dana",()=>addAsset(x))+(canEdit?action("asset-edit-"+x.id,"Edit setoran",()=>editAssetFromCard(x)):"")+(x.balance>0?action("asset-out-"+x.id,"Cairkan",()=>mutation(x,false)):"")+'</div>':"")+'</article>';}).join("");
      const hist=rows(history.slice(assetHistoryPage*50,(assetHistoryPage+1)*50),t=>'<div><strong>'+esc(labels[t.kind])+' · '+moneyView(t.amount)+'</strong><small>'+esc(debtDateLabel(t.transaction_date))+' · '+esc(accounts.find(a=>a.id===(t.from_account_id||t.to_account_id))?.name||"Aset")+'</small>'+(t.kind==="INVESTMENT_SELL"?'<small>Modal '+moneyView(t.cost_basis??t.amount)+' · Untung / rugi '+moneyView(t.amount-(t.cost_basis??t.amount))+'</small>':'')+(t.notes?'<small>'+esc(t.notes)+'</small>':"")+(t.category_id?'<small>Pos rencana: '+esc(catName(t.category_id))+'</small>':'')+(t.asset_bank_id?'<small>Rekening: '+esc(allAccounts.find(a=>a.id===t.asset_bank_id)?.name||"—")+'</small>':'')+'</div>'+depositEditAction(t)+(open&&!t.has_related&&!t.related_transaction_id&&!t.split_id&&!t.obligation_id?action("delete-asset-"+t.id,"Hapus",()=>dialog("Koreksi mutasi","<p>Hapus pencatatan ini? Hanya mutasi terakhir yang tidak terkunci dapat dihapus.</p>",()=>api("asset-transactions/"+t.id,"DELETE"))):""));
      const tools='<div class="asset-toolbar">'+(open?action("asset-allocation","Kalkulator alokasi",allocationDialog):'<small>Periode terkunci</small>')+'<a href="#portfolios">+ Portofolio</a><select data-asset-filter aria-label="Filter portofolio">'+[["ACTIVE","Aktif"],["INACTIVE","Nonaktif"],["ALL","Semua"]].map(([v,l])=>'<option value="'+v+'" '+(assetFilter===v?"selected":"")+'>'+l+'</option>').join("")+'</select></div>';
      content=hero+nav+(assetTab==="HISTORY"?panel("Riwayat mutasi",hist+'<div class="split">'+(assetHistoryPage>0?action("asset-prev","Sebelumnya",()=>{assetHistoryPage--;show();}):"<span></span>")+'<small>Halaman '+(assetHistoryPage+1)+'</small>'+((assetHistoryPage+1)*50<history.length?action("asset-next","Berikutnya",()=>{assetHistoryPage++;show();}):"<span></span>")+'</div>'):(assetTab==="ALL"?chart:"")+panel("Daftar Portofolio",tools+(assetRows||'<p>Belum ada portofolio yang sesuai dengan filter ini.</p>')));
    } else if (id === "reports") {
      const data=reportData,m=reportModel(data),year=m.year,month=monthLabelFor(period);
      const tabs=[["MONTH","Bulanan","calendar"],["YEAR","Tahunan","annualTab"],["ASSET","Aset","assetTab"],["DEBT","Kewajiban","obligationTab"],["DIST","Distribusi","bankTransferTab"],["ANALYSIS","Analisis","ratioNav"]];
      const tabLabel=tabs.find(x=>x[0]===reportTab)[1],fmt=n=>n==null?"—":rp(n),money=n=>'<span data-report-money="'+esc(fmt(n))+'">'+(reportVisible?fmt(n):"Rp ••••••")+'</span>',pc=n=>n==null?"—":n.toLocaleString("id-ID",{maximumFractionDigits:1})+"%";
      const nav='<div class="report-tabs mobile-subnav" role="group" aria-label="Jenis laporan">'+tabs.map(([id,label,glyph])=>{actions["report-"+id]=()=>{reportTab=id;show();};return '<button type="button" data-action="report-'+id+'" aria-current="'+(reportTab===id?"page":"false")+'"><span class="report-tab-icon">'+icon(glyph)+'</span><span>'+esc(label)+'</span></button>';}).join("")+'</div><p class="report-swipe-hint">Geser untuk melihat laporan lainnya '+icon("chevron")+'</p>';
      const eye='<button type="button" class="standard-icon" data-report-eye aria-label="'+(reportVisible?"Sembunyikan":"Tampilkan")+' nominal laporan" aria-pressed="'+reportVisible+'">'+icon(reportVisible?"eye":"eyeOff")+'</button>';
      const isYear=reportTab==="YEAR",v=isYear?m.annual:m.current;
      const line=(label,n)=>'<div class="report-line"><span>'+esc(label)+'</span><strong>'+money(n)+'</strong></div>';
      const metric=(label,n)=>'<div><small>'+esc(label)+'</small><strong>'+money(n)+'</strong></div>';
      const hero=(label,value,items,caption)=>'<section class="report-hero"><div class="split"><small>'+esc(label)+'</small>'+eye+'</div><strong class="report-hero-value">'+money(value)+'</strong><small>'+esc(caption||"")+'</small><div class="report-metrics">'+items.map(x=>metric(...x)).join("")+'</div></section>';
      const table=(headers,rows)=>'<div class="report-scroll"><table class="report-table"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((cell,i)=>'<td>'+ (i===0?esc(cell):typeof cell==="number"?money(cell):esc(cell??"—"))+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
      const alloc=[["Pengeluaran",v.expense],["Kewajiban",v.obligation],["Tabungan",v.saving],["Investasi",v.investment]];
      const colors=allocationColors,circ=2*Math.PI*52;let off=0;
      const rings=alloc.map(([n,a],i)=>{const len=v.allocated?a/v.allocated*circ:0,x='<circle cx="70" cy="70" r="52" fill="none" stroke="'+colors[i]+'" stroke-width="20" stroke-dasharray="'+len+' '+circ+'" stroke-dashoffset="'+(-off)+'" transform="rotate(-90 70 70)"/>';off+=len;return x;}).join("");
      const donut=panel("Komposisi alokasi",'<div class="asset-chart"><div class="asset-ring"><svg viewBox="0 0 140 140" aria-hidden="true"><circle cx="70" cy="70" r="52" fill="none" stroke="#e5ebf2" stroke-width="20"/>'+rings+'</svg><div><small>Total alokasi</small><strong>'+money(v.allocated)+'</strong></div></div><div class="asset-legend">'+alloc.map(([name,a],i)=>'<div><i style="background:'+colors[i]+'"></i><span>'+esc(name)+'</span><strong>'+pc(v.allocated?a/v.allocated*100:null)+'</strong></div>').join("")+'</div></div>');
      const scoped=data.plans.filter(x=>x.year===year&&(isYear||x.month===Number(period.slice(5))));
      const categoryGroups=new Map();for(const x of scoped){const parent=cats.find(c=>c.id===(x.parent_id||x.category_id)),id=parent?.id||x.category_id,g=categoryGroups.get(id)||{name:parent?.name||x.name,total:0,children:new Map()};g.total+=x.amount;g.children.set(x.name,(g.children.get(x.name)||0)+x.amount);categoryGroups.set(id,g);}
      const categoryDetails=panel("Rincian anggaran",Array.from(categoryGroups.values()).map(g=>'<details class="report-group"><summary><strong>'+esc(g.name)+'</strong><strong>'+money(g.total)+'</strong>'+icon("chevron")+'</summary>'+Array.from(g.children).map(([n,a])=>line(n,a)).join("")+'</details>').join("")||'<div class="ui-empty"><strong>Belum ada anggaran.</strong><p>Yuk, mulai buat rencana untuk periode ini.</p></div>');
      const max=Math.max(1,...m.monthly.flatMap(x=>[x.expense+x.obligation,x.saving+x.investment]));
      const bars=panel("Tren alokasi Januari–Desember",'<div class="report-bars">'+m.monthly.map((x,i)=>'<div><div class="report-bar-pair"><i style="height:'+((x.expense+x.obligation)/max*100)+'%"></i><i style="height:'+((x.saving+x.investment)/max*100)+'%"></i></div><small>'+months[i]+'</small></div>').join("")+'</div><p class="report-key"><span>Pengeluaran & kewajiban</span><span>Tabungan & investasi</span></p>');
      const monthlyRows=m.monthly.map((x,i)=>[months[i],x.income,x.carry,x.expense+x.obligation,x.saving+x.investment,x.remaining]);
      const trendRows=m.monthly.map((x,i)=>[months[i],x.asset,x.debt,x.net]);
      const allValues=m.monthly.flatMap(x=>[x.asset,x.debt,x.net]),low=Math.min(0,...allValues),high=Math.max(1,...allValues),plotY=n=>20+(high-n)/(high-low)*140,plotX=i=>20+i*300/11;
      const trendChart='<svg class="report-trend" viewBox="0 0 340 188" role="img" aria-label="Tren aset, utang, dan selisih per bulan"><path d="M20 '+plotY(0)+'H320" stroke="#b9c9da" stroke-dasharray="4 3"/>'+[["asset","#648ebf"],["debt","#c6a45c"],["net","#198754"]].map(([key,color])=>'<polyline fill="none" stroke="'+color+'" stroke-width="2.5" points="'+m.monthly.map((x,i)=>plotX(i)+','+plotY(x[key])).join(" ")+'"/>').join("")+months.map((n,i)=>'<text x="'+plotX(i)+'" y="179" font-size="8" text-anchor="middle" fill="#64748b">'+n+'</text>').join("")+'</svg><p class="report-trend-key"><span>Aset</span><span>Utang</span><span>Selisih</span></p>';

      const assetLines=[["Saldo awal tahun",m.open.asset],["Saldo awal portofolio baru",m.newOpening],["Penambahan aset",m.annual.deposits],["Hasil pencairan",m.annual.withdrawals],["Modal / saldo dicairkan",m.annual.removedCost],["Untung / rugi terealisasi",m.annual.gain],["Saldo akhir Desember",m.close.asset]];
      const debtRows=m.now.liabilities.map(o=>[o.name,o.total,o.paid,o.remaining,o.finish||"Fleksibel"]);
      const distRows=m.monthly.map((x,i)=>[months[i],x.allocatedBank,x.transferred,x.allocatedBank-x.transferred,Math.max(0,x.allocated-x.allocatedBank)]);
      const banks=new Map();for(const d of data.dist.filter(x=>x.year===year&&x.month===Number(period.slice(5)))){const b=banks.get(d.account_id)||{name:d.name,amount:0,transferred:0};b.amount+=d.amount;b.transferred+=d.transferred;banks.set(d.account_id,b);}
      const bankRows=Array.from(banks.values()).map(x=>[x.name,x.amount,x.transferred,x.amount-x.transferred]);
      const analysisRows=[["Rasio tabungan & investasi",pc(m.current.savingRatio)],["Rasio alokasi kewajiban",pc(m.current.debtRatio)],["Pertumbuhan aset bulanan",pc(m.assetGrowth)],["Penurunan utang bulanan",pc(m.debtReduction)],["Pertumbuhan rencana pendapatan bulanan",pc(m.incomeGrowth)],["Pertumbuhan rencana pendapatan tahunan",pc(m.yearGrowth)]];
      const exportSheets=[
       {name:"Bulanan",rows:[["Periode",month],["Komponen","Rencana (Rp)"],["Pendapatan",m.current.income],["Dana dibawa",m.current.carry],["Pengeluaran",m.current.expense],["Kewajiban",m.current.obligation],["Tabungan",m.current.saving],["Investasi",m.current.investment],["Sisa anggaran",m.current.remaining],["Rincian subkategori","Nominal"],...data.plans.filter(x=>x.year===year&&x.month===Number(period.slice(5))).map(x=>[x.name,x.amount])]},
       {name:"Tahunan",rows:[["Tahun",year],["Bulan","Pendapatan","Dana dibawa","Pengeluaran dan kewajiban","Tabungan dan investasi","Sisa"],...monthlyRows,["Total tahunan (carry Januari)",m.annual.income,m.annual.carry,m.annual.expense+m.annual.obligation,m.annual.saving+m.annual.investment,m.annual.remaining]]},
       {name:"Aset",rows:[["Tahun",year],["Komponen","Nominal"],...assetLines,["Portofolio","Saldo periode terpilih"],...m.now.assets.map(a=>[a.name,a.balance])]},
       {name:"Kewajiban",rows:[["Periode",month],["Kewajiban","Total","Terbayar","Sisa","Estimasi tenor selesai"],...debtRows]},
       {name:"Distribusi",rows:[["Bulan","Alokasi","Sudah transfer","Belum transfer","Belum dialokasikan"],...distRows,["Rekening periode terpilih","Alokasi","Sudah transfer","Belum transfer"],...bankRows]},
       {name:"Analisis",rows:[["Periode",month],...analysisRows,["Bulan","Aset","Utang","Selisih"],...trendRows]}
      ];
      const exportFile=()=>{const blob=makeWorkbook(exportSheets),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="FinPlan-Laporan-"+period+".xlsx";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
      const print=()=>{const hidden=!reportVisible,closed=[...root.querySelectorAll("[data-module=reports] details:not([open])")];closed.forEach(x=>x.open=true);if(hidden)root.querySelectorAll("[data-report-money]").forEach(e=>e.textContent=e.dataset.reportMoney);try{window.print();}finally{closed.forEach(x=>x.open=false);if(hidden)root.querySelectorAll("[data-report-money]").forEach(e=>e.textContent="Rp ••••••");}};
      let body="";
      if(reportTab==="MONTH"||isYear)body=hero("Rencana pendapatan",v.income,[["Dana dibawa",v.carry],["Pengeluaran",v.expense],["Kewajiban",v.obligation],["Tabungan & investasi",v.saving+v.investment],["Sisa anggaran",v.remaining]],isYear?String(year):month)+donut+(isYear?bars+panel("Rekap 12 bulan",table(["Bulan","Pendapatan","Dana dibawa","Pengeluaran & kewajiban","Tabungan & investasi","Sisa"],monthlyRows)):"")+categoryDetails+panel("Arus transaksi tercatat",line("Pendapatan aktual",v.actualIncome)+line("Pengeluaran biasa",v.actualExpense)+line("Pembayaran kewajiban",v.actualDebt)+line("Penambahan aset",v.deposits)+line("Pencairan aset",v.withdrawals)+line("Pengembalian piutang",v.receivable)+line("Arus bersih tercatat",v.netFlow)+'<p class="muted">Pencairan dan pengembalian piutang bukan pendapatan baru. Distribusi tidak dihitung sebagai pengeluaran.</p>');
      else if(reportTab==="ASSET")body=hero("Saldo aset tercatat",m.now.asset,[["Tabungan",sumLocal(m.now.assets.filter(a=>a.kind==="SAVING"),"balance")],["Investasi (modal)",sumLocal(m.now.assets.filter(a=>a.kind==="INVESTMENT"),"balance")]],month)+panel("Perkembangan aset tahun "+year,assetLines.map(x=>line(...x)).join(""))+panel("Saldo portofolio periode terpilih",m.now.assets.map(a=>line(a.name,a.balance)).join("")||"<p>Belum ada aset.</p>");
      else if(reportTab==="DEBT")body=hero("Sisa kewajiban tercatat",m.now.debt,[["Terbayar",sumLocal(m.now.liabilities,"paid")],["Total kewajiban terjadwal",sumLocal(m.now.liabilities,"total")]],month)+panel("Detail dan proyeksi pelunasan",table(["Kewajiban","Total","Terbayar","Sisa","Akhir tenor"],debtRows)+'<p class="muted">Akhir tenor mengikuti jadwal, bukan prediksi pembayaran aktual. Utang fleksibel tidak memiliki proyeksi.</p>')+panel("Perkembangan kewajiban",table(["Bulan","Aset","Utang","Selisih"],trendRows));
      else if(reportTab==="DIST")body=hero("Distribusi periode terpilih",m.current.allocatedBank,[["Sudah transfer",m.current.transferred],["Belum transfer",m.current.allocatedBank-m.current.transferred],["Belum dialokasikan",Math.max(0,m.current.allocated-m.current.allocatedBank)]],month)+panel("Distribusi per rekening",table(["Rekening","Alokasi","Sudah transfer","Belum transfer"],bankRows))+panel("Rekap distribusi tahunan",table(["Bulan","Alokasi","Sudah transfer","Belum transfer","Belum dialokasikan"],distRows)+'<p class="muted">Konfirmasi transfer tidak mengubah saldo bank atau pengeluaran.</p>');
      else body=hero("Selisih aset dan utang tercatat",m.now.net,[["Aset tercatat",m.now.asset],["Sisa kewajiban",m.now.debt]],month)+panel("Kesehatan keuangan",'<div class="report-ratios">'+analysisRows.map(([label,val])=>'<div><small>'+esc(label)+'</small><strong>'+esc(val)+'</strong></div>').join("")+'</div><p class="muted">Rasio memakai anggaran pendapatan; jika pembagi tidak tersedia, hasil ditampilkan —. Tidak mencakup nilai rumah dan aset lain yang belum dicatat.</p>')+panel("Perkembangan aset dan kewajiban",trendChart+table(["Bulan","Aset","Utang","Selisih"],trendRows));
      function sumLocal(xs,k){return xs.reduce((n,x)=>n+(x[k]||0),0);}
      content=nav+body+'<p class="muted report-footnote">Saldo historis memakai tanggal efektif saldo awal (pembuatan master atau mutasi pertama jika lebih awal) dan transaksi bertanggal. Perubahan master di masa lalu tidak direkonstruksi. Sisa tahunan hanya memakai dana dibawa Januari agar carry-over antarbulan tidak dihitung ganda. Data bulan mendatang dapat mencakup transaksi yang sudah dicatat untuk masa depan.</p>';
    } else {
      content=await renderSettings({settings,api,actions,dialog,field,select,esc,icon,notify});
    }
    if(id==="master")content='<section class="panel editorial-hero soft"><small>Pos anggaran</small><strong class="amount">'+cats.filter(c=>c.active&&!c.parent_id).length+' kategori</strong><p>Kelola pos dan subpos dinamis</p></section>'+content;
    if (ticket !== seq) return;
    const activeMenu=navGroup(id);
    const subMenu=activeMenu==="master"?masterMenu:[];
    if(id==="allocation"||id==="realization"){content='<div class="quick-actions"><a href="#planning">Kembali ke Rencana Bulanan</a></div>'+content;}
    if(subMenu.length){
      const subnav='<div class="debt-nav mobile-subnav" role="group" aria-label="'+(activeMenu==="master"?"Master Data":"Rencana Bulanan")+'" style="grid-template-columns:repeat(3,minmax(0,1fr));margin:0">'+subMenu.map(([k,n])=>{
        const key="nav-sub-"+k;
        actions[key]=()=>{location.hash=k;};
        return '<button type="button" data-action="'+key+'"'+(k===id?' aria-current="page"':"")+' >'+icon(subMenuIcons[k]||menuIcons[k])+'<span>'+esc(n)+'</span></button>';
      }).join("")+'</div>';
      content=subnav+content;
    }
    if(ticket!==seq)return;
    // Preserve the expanded categories and scroll only on a refresh of the same planning period.
    // First visit, navigation from another menu and period changes start fully collapsed.
    const restorePlan=id==="planning"&&root.dataset.renderedKey===renderKey;
    const openPlan=restorePlan?new Set([...root.querySelectorAll("[data-plan-expand][open]")].map(el=>el.dataset.planExpand)):null;
    const oldScroll=restorePlan?{x:window.scrollX,y:window.scrollY,content:root.querySelector(".content")?.scrollTop||0,module:root.querySelector(".dash.module")?.scrollTop||0}:null;
    root.innerHTML=pageShell(id,detailBankId,content);
    root.dataset.renderedKey=renderKey;
    if(openPlan)root.querySelectorAll("[data-plan-expand]").forEach(el=>{el.open=openPlan.has(el.dataset.planExpand);});
    finishPending();
    if(oldScroll){const restore=()=>{if(ticket!==seq||root.dataset.renderedKey!==renderKey)return;const c=root.querySelector(".content"),m=root.querySelector(".dash.module");if(c)c.scrollTop=oldScroll.content;if(m)m.scrollTop=oldScroll.module;window.scrollTo({left:oldScroll.x,top:oldScroll.y,behavior:"instant"});};restore();requestAnimationFrame(restore);}
    if(window.matchMedia("(max-width:760px)").matches)root.querySelectorAll(".mobile-subnav").forEach(nav=>{const active=nav.querySelector('[aria-current="page"]');if(active&&nav.scrollWidth>nav.clientWidth){nav.scrollLeft=Math.max(0,active.offsetLeft-nav.offsetLeft-(nav.clientWidth-active.offsetWidth)/2);}});
    root.querySelectorAll(".mobile-nav a").forEach(a=>{if(a.getAttribute("href")==="#"+id)a.setAttribute("aria-current","page")});
    root.querySelectorAll("[data-ui-eye]").forEach(el=>el.onclick=()=>{const group=el.dataset.uiEye;const visible=!(group==="kpr"?kprVisible:group==="card"?cardVisible:debtVisible);if(group==="kpr")kprVisible=visible;else if(group==="card")cardVisible=visible;else debtVisible=visible;root.querySelectorAll('[data-ui-eye="'+group+'"]').forEach(b=>{b.innerHTML=icon(visible?"eye":"eyeOff");b.setAttribute("aria-pressed",String(visible));b.setAttribute("aria-label",(visible?"Sembunyikan":"Tampilkan")+" nominal");});root.querySelectorAll('[data-ui-money-group="'+group+'"]').forEach(x=>x.textContent=visible?x.dataset.uiMoney:"Rp ••••••");});
    root.querySelectorAll("[data-home-eye]").forEach(el=>el.onclick=()=>{dashboardVisible=!dashboardVisible;el.innerHTML=icon(dashboardVisible?"eye":"eyeOff");el.setAttribute("aria-pressed",String(dashboardVisible));el.setAttribute("aria-label",(dashboardVisible?"Sembunyikan":"Tampilkan")+" nominal Beranda");root.querySelectorAll("[data-home-money]").forEach(x=>x.textContent=dashboardVisible?x.dataset.homeMoney:"Rp ••••••");});
    root.querySelectorAll("[data-report-eye]").forEach(el=>el.onclick=()=>{reportVisible=!reportVisible;el.innerHTML=icon(reportVisible?"eye":"eyeOff");el.setAttribute("aria-pressed",String(reportVisible));el.setAttribute("aria-label",(reportVisible?"Sembunyikan":"Tampilkan")+" nominal laporan");root.querySelectorAll("[data-report-money]").forEach(x=>x.textContent=reportVisible?x.dataset.reportMoney:"Rp ••••••");});
    root.querySelectorAll("[data-dist-eye]").forEach(el=>el.onclick=()=>{distVisible=!distVisible;root.querySelectorAll("[data-dist-eye]").forEach(b=>{b.innerHTML=icon(distVisible?"eye":"eyeOff");b.setAttribute("aria-pressed",String(distVisible));b.setAttribute("aria-label",(distVisible?"Sembunyikan":"Tampilkan")+" nominal");});root.querySelectorAll("[data-dist-money]").forEach(x=>x.textContent=distVisible?x.dataset.distMoney:"Rp ••••••");});
    root.querySelectorAll("[data-asset-eye]").forEach(el=>el.onclick=()=>{assetVisible=!assetVisible;el.innerHTML=icon(assetVisible?"eye":"eyeOff");el.setAttribute("aria-pressed",String(assetVisible));el.setAttribute("aria-label",(assetVisible?"Sembunyikan":"Tampilkan")+" nominal aset");root.querySelectorAll("[data-asset-money]").forEach(x=>x.textContent=assetVisible?x.dataset.assetMoney:"Rp ••••••");});
    root.querySelectorAll("[data-asset-filter]").forEach(el=>el.onchange=()=>{assetFilter=el.value;show();});
    root.querySelectorAll("[data-kpr-settings-open]").forEach(button=>{const popup=button.closest(".kpr-card-tools").nextElementSibling;button.onclick=()=>popup.showModal();popup.querySelector("[data-kpr-settings-close]").onclick=()=>popup.close();popup.addEventListener("click",e=>{if(e.target.closest("[data-action]"))popup.close();},true);});
    root.querySelectorAll("[data-income-toggle]").forEach(button=>{
      button.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();const visible=incomeVisible=!incomeVisible;button.setAttribute("aria-pressed",String(visible));const label=visible?"Sembunyikan nominal pemasukan dan dana tersedia":"Tampilkan nominal pemasukan dan dana tersedia";button.setAttribute("aria-label",label);button.title=label;button.innerHTML=icon(visible?"eye":"eyeOff");button.closest('[data-module="planning"]').querySelectorAll("[data-income-amount]").forEach(el=>{el.textContent=visible?el.dataset.incomeAmount:"Rp ••••••";});});
    });

    const yearly=id==="dashboard"&&dashboardScope==="YEAR"||id==="reports"&&reportTab==="YEAR";
    const applySelected=value=>{if(!validPeriod(value))return;setPeriod(value);if(detailBankId){const hash="#distribution/bank/"+detailBankId+"?period="+value+"&from="+detailFrom;if(location.hash===hash)show();else location.hash=hash;}else show();};
    const periodButton=root.querySelector("#period");if(periodButton)periodButton.onclick=()=>pickPeriod(yearly,applySelected);
    for(const [key,delta] of [["#period-prev",-1],["#period-next",1]]){const el=root.querySelector(key);if(el)el.onclick=()=>applySelected(stepPeriod(period,delta,yearly));}
    const scopeControl=root.querySelector("#dashboard-scope");if(scopeControl)scopeControl.onchange=()=>{dashboardScope=scopeControl.value;show();};
    
    bindMobileMenu();
    root
      .querySelectorAll("[data-action]")
      .forEach((b) => (b.onclick = async () => {try{await actions[b.dataset.action]?.();}catch(err){notify(err.message||"Belum berhasil. Silakan coba lagi.","error");}}));
  } catch (e) {
    if (ticket !== seq) return;
    finishPending();delete root.dataset.renderedKey;
    if (e.status === 401) {
      login();
      return;
    }
    if(e.code==="MAINTENANCE"){displayMaintenance(e.message);return;}
    if(e.status===503){root.innerHTML='<main class="maintenance"><div class="brand">finplan.<small>FINANCIAL PLANNING</small></div><section><small>PEMELIHARAAN SISTEM</small><h1>Kami segera kembali!</h1><p>Kami sedang meningkatkan layanan FinPlan.</p><p>Silakan coba kembali beberapa saat lagi.</p><button id="retry-maintenance">Coba lagi</button><small>Terima kasih sudah menunggu.</small></section><footer class="ui-brand">'+brandCopy()+'</footer></main>';root.querySelector("#retry-maintenance").onclick=show;return;}
    const box=document.createElement("section");box.className="panel fin-page-error";const heading=document.createElement("h2");heading.textContent="Data belum dapat ditampilkan";const message=document.createElement("p");message.textContent=uiMessage(e.message)||"Periksa koneksi internet.";const b=document.createElement("button");b.textContent="Coba lagi";b.onclick=show;box.append(heading,message,b);const module=root.querySelector(".dash.module");if(module){module.replaceChildren(box);}else root.replaceChildren(box);
  }
}
window.addEventListener("hashchange", e=>{historyPage=0;assetHistoryPage=0;if(location.hash.startsWith("#distribution/bank/")||e.oldURL.includes("#distribution/bank/"))window.scrollTo(0,0);show();});
window.addEventListener("finplan-refresh", ()=>{clearReadCache();show();});
window.addEventListener("finplan-maintenance",e=>displayMaintenance(e.detail));
let maintenanceCheckRunning=false;
async function checkMaintenance(force=false){if(document.hidden||maintenanceCheckRunning||!root.querySelector(".shell,.fin-maintenance"))return;if(!force&&!root.querySelector('.fin-maintenance')&&Date.now()-lastServerCheck<60000)return;maintenanceCheckRunning=true;try{if(currentSettings?.profile?.id&&!root.querySelector('.fin-maintenance')){await api('auth/me');return;}const status=await api("system-status");if(status.enabled&&currentSettings?.profile.role!=="ADMIN"&&!root.querySelector(".fin-maintenance"))displayMaintenance(status.message);else if(!status.enabled&&root.querySelector(".fin-maintenance"))show();}catch(e){if(e.status===401)login();}finally{maintenanceCheckRunning=false;}}
document.addEventListener("visibilitychange",()=>{if(!document.hidden)clearReadCache();checkMaintenance(true);});setInterval(checkMaintenance,60000);
show();

