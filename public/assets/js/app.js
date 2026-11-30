import { mountRecovery } from "./recovery.js";
import { bankAllocationBreakdown, bankDonutSegments } from "./distribution-view.js";
import { renderMortgagePage, renderMortgagePlanning, mortgageModel } from "./mortgage-view.js";
import { allocationPanel, exportAnnual } from "./planning-tools.js";
import { default as auth, mount as authMount } from "/modules/auth/index.js";
import { esc, field, select } from "./demo-store.js";
const root = document.querySelector("#app"),
  routes = [
    ["dashboard", "Dashboard"],
    ["planning", "Rencana Bulanan"],
    ["mortgage", "KPR"],
    ["allocation", "Alokasi"],
    ["distribution", "Distribusi Dana"],
    ["debts", "Hutang & Piutang"],
    ["savings", "Tabungan & Investasi"],
    ["reports", "Rekap Tahunan"],
    ["master", "Master Kategori"],
    ["accounts", "Master Rekening"],
    ["settings", "Pengaturan"],
  ];
let period = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).format(new Date()),
  seq = 0;
let debtTab="ALL";
const paths={home:'<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/>',trend:'<path d="m3 17 6-6 4 4 8-9m-6 0h6v6"/>',wallet:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-6 5h6"/>',tx:'<path d="M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4"/>',chart:'<path d="M4 3v18h17M9 16v-5m5 5V6m5 10V9"/>',report:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0"/>',refresh:'<path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5m-4 8a8 8 0 0 0 14 3l3-3m0 5v-5h-5"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3m0-14-3 3m-8 8-3 3"/>',gold:'<path d="m5 8 14 0 3 11H2zM8 8l2-4h4l2 4"/>',logout:'<path d="M10 4h10v16H10m-7-8h12m-4-4 4 4-4 4"/>',plus:'<path d="M12 4v16M4 12h16"/>',minus:'<path d="M4 12h16"/>',chevron:'<path d="m9 5 7 7-7 7"/>',menu:'<path d="M3 6h18M3 12h18M3 18h18"/>'};
Object.assign(paths,{back:'<path d="m12 5-7 7 7 7M5 12h15"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',print:'<path d="M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z"/>',eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',edit:'<path d="m14 5 5 5M4 20l5-1L21 7l-5-5L4 14z"/>'});
const icon=n=>'<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[n]+'</svg>';

Object.assign(paths,{calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',power:'<path d="M12 2v10M6 5a9 9 0 1 0 12 0"/>',restore:'<path d="M3 12a9 9 0 1 1 3 7M3 5v7h7"/>',trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>'});
const monthNames=["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Agu","Sep","Okt","Nov","Des"];
const monthLabelFor=p=>new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(p+"-01T00:00:00Z"));
const currentPeriod=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit"}).format(new Date());
function pickPeriod(){
 const d=document.createElement("dialog");d.className="period-dialog";let y=Number(period.slice(0,4)),m=Number(period.slice(5));
 const draw=()=>{d.innerHTML='<h2>Pilih periode</h2><div class="period-year"><button type="button" data-prev aria-label="Tahun sebelumnya">'+icon("back")+'</button><input aria-label="Tahun" type="number" min="1900" max="9999" value="'+y+'"><button type="button" data-next aria-label="Tahun berikutnya">'+icon("chevron")+'</button></div><div class="period-grid">'+monthNames.map((n,i)=>'<button type="button" data-month="'+(i+1)+'" aria-pressed="'+(m===i+1)+'">'+n+'</button>').join("")+'</div><div class="period-footer"><button type="button" data-now>Bulan ini</button><button type="button" data-apply>Terapkan</button></div><button type="button" data-close>Batal</button>';
 const input=d.querySelector("input");const sync=()=>{if(!input.checkValidity()||!input.value){input.reportValidity();return false}y=Number(input.value);return true};
 d.querySelector("[data-prev]").onclick=()=>{if(sync()){y=Math.max(1900,y-1);draw()}};
 d.querySelector("[data-next]").onclick=()=>{if(sync()){y=Math.min(9999,y+1);draw()}};
 d.querySelectorAll("[data-month]").forEach(b=>b.onclick=()=>{if(sync()){m=Number(b.dataset.month);draw()}});
 d.querySelector("[data-now]").onclick=()=>{const p=currentPeriod();y=Number(p.slice(0,4));m=Number(p.slice(5));draw()};
 d.querySelector("[data-apply]").onclick=()=>{if(sync()){period=String(y)+"-"+String(m).padStart(2,"0");d.close();show()}};
 d.querySelector("[data-close]").onclick=()=>d.close();};
 d.onclose=()=>d.remove();document.body.append(d);draw();d.showModal();
}
const menuIcons={dashboard:"home",planning:"report",mortgage:"home",allocation:"chart",distribution:"wallet",realization:"tx",debts:"wallet",savings:"trend",reports:"chart",master:"database",accounts:"wallet",settings:"settings"};
const menuLink=(k,n,id)=>'<a href="#'+k+'" '+(k===id?'aria-current="page"':'')+'>'+icon(menuIcons[k])+'<span>'+esc(n)+'</span></a>';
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
const summaryCards = items=>'<section class="metrics editorial-metrics">'+items.map(([label,value,note])=>'<div class="metric"><small>'+esc(label)+'</small><strong>'+rp(value)+'</strong><small>'+esc(note)+'</small></div>').join("")+'</section>';
const heroCard=(label,value,note,tone)=>'<section class="panel editorial-hero '+tone+'"><small>'+esc(label)+'</small><strong class="amount">'+rp(value)+'</strong><p>'+esc(note)+'</p></section>';
const opt = (arr) => arr.map((x) => ({ id: x.id, name: x.name }));
const kinds = (arr) => arr.map((x) => ({ id: x, name: x }));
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
 const state=calculatorState(input.value?Number(moneyRaw(input.value)):0);
 d.innerHTML='<div class="calc-head"><h2>Kalkulator</h2><button type="button" data-close aria-label="Tutup">×</button></div><div class="calc-screen"><small data-expression></small><output aria-live="polite" class="calc-display"></output></div><div class="calc-grid">'+["AC","⌫","%","÷","7","8","9","×","4","5","6","−","1","2","3","+","0",",","="].map(k=>'<button type="button" data-key="'+k+'">'+k+'</button>').join("")+'</div><div class="calc-footer"><button type="button" data-cancel>Batal</button><button type="button" data-key="Simpan">Simpan</button></div>';
 const format=v=>{const [whole,frac]=String(v).split(".");return whole.replace(/\B(?=(\d{3})+(?!\d))/g,".")+(frac!==undefined?","+frac:"")};
 const draw=()=>{d.querySelector("output").textContent=format(state.value);d.querySelector("[data-expression]").textContent=state.expression};
 d.querySelectorAll("[data-key]").forEach(b=>b.onclick=()=>{const k=b.dataset.key;state.press(k);draw();if(k==="Simpan"){const n=Number(state.value);if(!Number.isFinite(n)||n<0)return;input.value=state.value.replace(".",",");input.dispatchEvent(new Event("input",{bubbles:true}));d.close()}});
 d.querySelectorAll("[data-close],[data-cancel]").forEach(b=>b.onclick=()=>d.close());d.onclose=()=>d.remove();document.body.append(d);draw();d.showModal();
}

function debtCalculator(input){
 if(!input||input.dataset.debtCalc)return;
 input.dataset.debtCalc="1";mountMoney(input);
 const wrap=document.createElement("div");wrap.className="budget-input";input.before(wrap);wrap.append(input);
 const b=document.createElement("button");b.type="button";b.textContent="▦";b.title="Kalkulator";b.setAttribute("aria-label","Kalkulator");wrap.append(b);b.onclick=()=>budgetCalculator(input);
}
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
  const scanMoney=()=>d.querySelectorAll("input").forEach(el=>{if(moneyNames.has(el.name)||el.hasAttribute("data-amount"))mountMoney(el)});
  scanMoney();const observer=new MutationObserver(scanMoney);observer.observe(d,{childList:true,subtree:true});
  d.onclose = () => {observer.disconnect();d.remove()};
  d.querySelector("[data-cancel]").onclick = () => d.close();
  d.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button:not([type])");
    if (b.disabled) return;
    b.disabled = true;
    try {
      const values=Object.fromEntries(new FormData(e.target));for(const k of moneyNames)if(k in values)values[k]=moneyRaw(values[k]);
      await submit(values);
      await show();
      d.close();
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
  mountRecovery(root, api, login);
  root.querySelector("#demo")?.remove();
  root.querySelector("#logout")?.remove();
  const note = root.querySelector(".login > small");
  if (note) note.textContent = "DEV · Data tersimpan di database akun Anda.";
}
async function show() {
  const ticket = ++seq;
  const detailMatch = /^#distribution\/bank\/([^/?#]+)(?:\?period=(\d{4}-(?:0[1-9]|1[0-2]))&from=(planning|distribution))?$/.exec(location.hash);
  const detailBankId = detailMatch ? detailMatch[1] : null;
  const detailFrom = detailMatch?.[3] || "distribution";
  if(detailMatch?.[2])period=detailMatch[2];
  const id = detailBankId ? "distribution" : routes.some((r) => r[0] === location.hash.slice(1))
    ? location.hash.slice(1)
    : "dashboard";
  try {
    if (location.hash.startsWith("#reset=")) {
      login();
      return;
    }
    const cats = await get("categories");
    if (ticket !== seq) return;
    const actions = {};
    const action = (key, label, fn) => {
      actions[key] = fn;
      const glyph=({"Edit":"edit","Edit kategori":"edit","Nonaktifkan":"power","Aktifkan":"restore","+ Tambah subkategori":"plus","Tambah kategori":"plus","Tambah akun":"plus","Tambah rekening":"plus","+ Isi":"plus","Hapus":"trash"}[label]);
      return glyph?'<button type="button" class="master-icon standard-icon '+glyph+'" data-action="'+esc(key)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'">'+icon(glyph)+'</button>':btn(key,label);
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
    function payDebt(o,positions,plan,selected){
      const receipt=o.kind==="RECEIVABLE",left=remainingDebt(o);
      const eligible=positions.filter(d=>d.obligation_id===o.id||!d.obligation_id&&cats.find(c=>c.id===d.category_id)?.kind==="OBLIGATION");
      const exact=eligible.filter(d=>d.obligation_id===o.id),defaultId=selected?.id||(exact.length===1?exact[0].id:"");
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
    async function distributionPanels(mode){
      const [plans,details,accounts,dist,defaults,audit]=await Promise.all([get("plans"),get("plan-details"),get("accounts"),get("distributions"),get("distribution-defaults"),get("distribution-audit")]);
      const p=plans[0],eligible=details.filter(d=>cats.find(c=>c.id===d.category_id)?.kind!=="INCOME");
      const targets=accounts.filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind));
      const sum=xs=>xs.reduce((n,x)=>n+x.amount,0),budget=eligible.reduce((n,x)=>n+x.planned_amount,0),allocated=sum(dist),sent=sum(dist.filter(x=>x.transferred_on));
      const stamp=t=>t?new Date(t.replace(" ","T")+"Z").toLocaleString("id-ID",{timeZone:"Asia/Jakarta",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})+" WIB":"—";
      const endpoint="distributions?period="+encodeURIComponent(period),itemEndpoint=x=>"distributions/"+x.id+"?period="+encodeURIComponent(period);
      const defaultFor=c=>{const keys=[defaults.find(x=>x.category_id===c?.id)?.account_id,defaults.find(x=>x.category_id===c?.parent_id)?.account_id];return keys.find(key=>targets.some(a=>a.id===key))||"";};
      const setDefault=c=>dialog("Rekening default · "+c.name,select("account_id","Rekening tujuan",[{id:"",name:"Tanpa default"},...targets],defaults.find(x=>x.category_id===c.id)?.account_id||""),v=>api("distribution-defaults","POST",{category_id:c.id,account_id:v.account_id}));
      const add=(d,c)=>dialog("Distribusi "+(d?catName(d.category_id):c.name),select("account_id","Rekening tujuan",[{id:"",name:"Pilih rekening"},...targets],defaultFor(d?cats.find(x=>x.id===d.category_id):c))+(d?'<label>Nominal (kosong = seluruh sisa)<input name="amount" type="number" min="1" step="1"></label>':'<p>Seluruh sisa anggaran kategori dan subkategori akan dialokasikan.</p>'),v=>api(endpoint,"POST",{account_id:v.account_id,amount:v.amount?num(v.amount):null,...(d?{detail_id:d.id}:{category_id:c.id})}));
      const open=p&&p.status!=="CLOSED";
      const editDist=x=>dialog("Edit distribusi",select("account_id","Rekening tujuan",[{id:"",name:"Pilih rekening"},...targets],x.account_id)+field("amount","Nominal","number",x.amount),v=>api(itemEndpoint(x),"PATCH",{account_id:v.account_id,amount:num(v.amount),expected_account_id:x.account_id,expected_amount:x.amount}));
      const groups=cats.filter(c=>!c.parent_id&&c.kind!=="INCOME").map(c=>{
        const ds=eligible.filter(d=>d.category_id===c.id||cats.find(x=>x.id===d.category_id)?.parent_id===c.id).sort((a,b)=>cats.findIndex(x=>x.id===a.category_id)-cats.findIndex(x=>x.id===b.category_id));
        if(!ds.length)return "";
        return '<details class="category-group" open><summary><strong>'+esc(c.name)+'</strong>'+icon("chevron")+'</summary><div class="category-body">'+(targets.length?action("default-"+c.id,"Rekening default",()=>setDefault(c)):"")+(open&&targets.length?action("all-"+c.id,"Distribusi seluruh kategori",()=>add(null,c)):"")+ds.map(d=>{
          const xs=dist.filter(x=>x.plan_detail_id===d.id),left=d.planned_amount-sum(xs);
          return '<div class="plan-line"><div><strong>'+esc(catName(d.category_id))+'</strong><small>Anggaran '+rp(d.planned_amount)+' · Sisa '+rp(left)+'</small>'+(left<0?'<p role="alert">Distribusi melebihi anggaran sebesar '+rp(-left)+'. Histori transfer tetap tersimpan.</p>':'')+(targets.length?action('default-detail-'+d.id,'Rekening default',()=>setDefault(cats.find(x=>x.id===d.category_id))):'')+xs.map(x=>'<div class="distribution-entry"><span>'+esc(x.account_name)+' · '+rp(x.amount)+' · '+(x.transferred_on?'Sudah transfer':'Belum transfer')+'</span>'+(open&&!x.transferred_on?(targets.length?action("edit-dist-"+x.id,"Edit",()=>editDist(x)):"")+action("remove-"+x.id,"Hapus",()=>dialog("Hapus distribusi","<p>Hapus alokasi ini?</p>",()=>api(itemEndpoint(x),"DELETE"))):"")+'</div>').join("")+'</div>'+(open&&left>0&&targets.length?action("add-dist-"+d.id,"+ Distribusi",()=>add(d,null)):"")+'</div>';
        }).join("")+'</div></details>';
      }).join("");
      const bankModel=bankAllocationBreakdown(accounts,dist,budget);
      const bankSegments=bankDonutSegments(bankModel.rows);
      const showBankDetail=bankId=>{
        location.hash="distribution/bank/"+encodeURIComponent(bankId)+"?period="+period+"&from="+(mode==="planning"?"planning":"distribution");
      };
      const percentLabel=n=>n.toLocaleString("id-ID",{maximumFractionDigits:1})+"%";
      const confirmBank=bank=>dialog("Konfirmasi transfer · "+bank.name,
        '<p>Apakah transfer ke <strong>'+esc(bank.name)+'</strong> sebesar <strong>'+rp(bank.pending)+'</strong> sudah dilakukan?</p><p class="muted">Konfirmasi ini mencatat status distribusi per rekening. Saldo bank dan realisasi tidak berubah secara otomatis.</p>',
        ()=>api("distributions/bank?period="+encodeURIComponent(period),"PATCH",{account_id:bank.id,expected_amount:bank.pending}));
      const cancelTransfer=(bank,x)=>dialog("Batalkan konfirmasi transfer",
        '<p>Batalkan konfirmasi '+rp(x.amount)+' pada '+esc(bank.name)+'?</p><p class="muted">Riwayat koreksi tetap disimpan. Jika uang benar-benar sudah ditransfer, catat koreksi saldo secara terpisah.</p>',
        ()=>api(itemEndpoint(x),"PATCH",{cancel_transfer:true,expected_transferred_on:x.transferred_on}));
      const chartRows=bankSegments.map(bank=>
        '<div class="dist-chart-legend"><span class="dist-swatch" style="background:'+bank.color+'"></span>'+action("chart-bank-"+bank.id,
        bank.name,
        ()=>showBankDetail(bank.id))+
        '<div class="dist-legend-value"><strong>'+rp(bank.total)+'</strong><small>'+percentLabel(bank.percentage)+'</small></div></div>'
      ).join("");
      const circumference=2*Math.PI*79;
      const donut=bankSegments.length?
        '<svg class="dist-donut" viewBox="0 0 210 210" role="img" aria-label="Proporsi alokasi per rekening, total '+rp(allocated)+'">'+
        '<circle cx="105" cy="105" r="79" fill="none" stroke="#e8eef6" stroke-width="25"/>'+
        bankSegments.map(bank=>'<circle cx="105" cy="105" r="79" fill="none" stroke="'+bank.color+'" stroke-width="25" stroke-dasharray="'+Math.max(0,bank.fraction*circumference-(bankSegments.length>1?2:0)).toFixed(3)+' '+circumference.toFixed(3)+'" stroke-dashoffset="'+(-bank.start*circumference).toFixed(3)+'" transform="rotate(-90 105 105)"><title>'+esc(bank.name)+' · '+percentLabel(bank.percentage)+'</title></circle>').join("")+
        '<text x="105" y="92" text-anchor="middle" class="dist-donut-caption">Sudah dialokasikan</text><text x="105" y="117" text-anchor="middle" class="dist-donut-total">'+rp(allocated)+'</text><text x="105" y="136" text-anchor="middle" class="dist-donut-sub">'+percentLabel(bankModel.allocationPercentage)+' dari anggaran</text></svg>':
        '<div class="dist-chart-empty"><strong>0%</strong><small>Belum ada alokasi rekening</small></div>';
      const chart=panel("Alokasi Dana per Bank",
        '<p class="dist-chart-intro">Persentase dihitung dari dana yang sudah dialokasikan ke rekening tujuan.</p>'+
        '<div class="dist-chart-layout"><div class="dist-donut-wrap">'+donut+'</div><div class="dist-chart-legends">'+
        (chartRows||'<p class="muted">Alokasikan anggaran melalui Rencana Bulanan agar perbandingan antarbank tampil di sini.</p>')+
        '</div></div>'+
        '<div class="dist-chart-footer"><div><small>Total anggaran</small><strong>'+rp(budget)+'</strong></div><div><small>Sudah dialokasikan</small><strong>'+rp(allocated)+'</strong></div><div><small>Belum dialokasikan</small><strong>'+rp(Math.max(0,budget-allocated))+'</strong></div></div>'
      );
      const recap=bankModel.rows.map(bank=>{
        const stat=bank.pending===0?"Sudah transfer":bank.transferred>0?"Sebagian transfer":"Belum transfer";
        return '<div class="dist-bank-card"><div class="dist-bank-top"><div class="dist-bank-name"><span class="dist-bank-icon">'+icon("wallet")+'</span><div><strong>'+esc(bank.name)+'</strong><small>'+percentLabel(bank.percentage)+' dari dana dialokasikan</small></div></div><span class="dist-bank-status '+(bank.pending===0?"done":bank.transferred>0?"partial":"pending")+'">'+stat+'</span></div>'+
          '<div class="dist-bank-amount"><small>Total alokasi</small><strong>'+rp(bank.total)+'</strong></div>'+
          '<div class="dist-bank-progress" role="progressbar" aria-label="Transfer '+esc(bank.name)+'" aria-valuenow="'+Math.round(bank.transferPercentage)+'" aria-valuemin="0" aria-valuemax="100"><span style="width:'+bank.transferPercentage.toFixed(2)+'%"></span></div>'+
          '<div class="dist-bank-values"><div><small>Sudah transfer</small><strong>'+rp(bank.transferred)+'</strong></div><div><small>Belum transfer</small><strong>'+rp(bank.pending)+'</strong></div></div>'+
          '<div class="dist-bank-actions">'+action("bank-detail-"+bank.id,"Lihat detail",()=>showBankDetail(bank.id))+
          (mode==="transfer"&&open&&bank.pending>0?action("confirm-bank-"+bank.id,"Konfirmasi transfer",()=>confirmBank(bank)):"")+'</div></div>';
      }).join("");
      const detailBlocks=mode==="detail"?bankModel.rows.filter(bank=>encodeURIComponent(bank.id)===detailBankId).map(bank=>{
        const items=bank.entries.map(x=>{
          const c=cats.find(v=>v.id===eligible.find(d=>d.id===x.plan_detail_id)?.category_id);
          const label=c?.parent_id?catName(c.parent_id)+" / "+c.name:c?.name||"Pos anggaran";
          return '<div class="dist-detail-row"><div><strong>'+esc(label)+'</strong><small>'+(x.transferred_on?'Sudah transfer · '+stamp(x.transferred_on):'Belum transfer')+'</small></div><div><strong>'+rp(x.amount)+'</strong>'+
          (open&&x.transferred_on?action("reverse-"+x.id,"Batalkan konfirmasi",()=>cancelTransfer(bank,x)):"")+'</div></div>';
        }).join("");
        const history=audit.filter(v=>v.account_id===bank.id&&bank.entries.some(x=>x.id===v.distribution_id));
        return '<section class="panel dist-bank-detail"><div class="dist-bank-top"><div class="dist-bank-name"><span class="dist-bank-icon">'+icon("wallet")+'</span><div><h2>'+esc(bank.name)+'</h2><small>'+bank.entries.length+' pos · '+percentLabel(bank.percentage)+' dari dana dialokasikan</small></div></div></div>'+
          '<div class="dist-detail-content"><div class="dist-detail-amount"><small>Total distribusi</small><strong>'+rp(bank.total)+'</strong></div>'+
          '<div class="dist-bank-values"><div><small>Sudah transfer</small><strong>'+rp(bank.transferred)+'</strong></div><div><small>Belum transfer</small><strong>'+rp(bank.pending)+'</strong></div></div>'+
          '<h3>Rincian subkategori</h3>'+items+
          '<details class="dist-audit"><summary>Riwayat konfirmasi ('+history.length+')</summary>'+
          (history.map(v=>'<div class="dist-audit-row"><span>'+esc(v.event==="CONFIRMED"?"Dikonfirmasi":"Konfirmasi dibatalkan")+' · '+esc(stamp(v.created_on))+'</span><strong>'+rp(v.amount)+'</strong></div>').join("")||'<p>Belum ada riwayat konfirmasi.</p>')+'</details>'+
          '<div class="dist-bank-actions">'+(open&&bank.pending>0?action("detail-confirm-"+bank.id,"Konfirmasi transfer",()=>confirmBank(bank)):"")+
          (bank.pending>0?action("copy-"+bank.id,"Salin nominal",()=>navigator.clipboard.writeText(String(bank.pending))):"")+'</div>'+
          '<p class="muted">Konfirmasi distribusi tidak otomatis memengaruhi saldo atau realisasi pengeluaran.</p></div></section>';
      }).join(""):"";
      if(mode==="detail")return '<div class="dist-bank-actions"><button type="button" data-action="dist-back">'+icon("back")+' Kembali ke '+(detailFrom==="planning"?"Rencana Bulanan":"Distribusi Dana")+'</button></div>'+ (actions["dist-back"]=()=>{location.hash=detailFrom;},"") +(detailBlocks||panel("Rekening tidak ditemukan","<p>Tidak ada distribusi untuk rekening ini pada periode terpilih.</p>"));
      const distributionLine=(label,value)=>'<div class="split" style="gap:12px;align-items:center;justify-content:space-between;padding:8px 0"><span>'+esc(label)+'</span><strong style="text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums">'+rp(value)+'</strong></div>';
      const percent=budget>0?Math.min(100,Math.max(0,allocated/budget*100)):0;
      const overview=panel("Ringkasan distribusi",distributionLine("Total anggaran",budget)+distributionLine("Sudah dialokasikan",allocated)+distributionLine("Belum dialokasikan",Math.max(0,budget-allocated))+(allocated>budget?'<p role="alert">Distribusi melebihi anggaran '+rp(allocated-budget)+'.</p>':'')+distributionLine("Sudah transfer",sent)+distributionLine("Belum transfer",allocated-sent)+'<progress style="width:100%;accent-color:#18365b" max="100" value="'+percent+'"></progress><small>'+Math.round(percent)+'% anggaran dialokasikan</small>'+(mode==="planning"&&open&&eligible.some(d=>d.planned_amount>sum(dist.filter(x=>x.plan_detail_id===d.id))&&defaultFor(cats.find(c=>c.id===d.category_id)))?action("apply-default-distributions","Terapkan rekening default",()=>dialog("Distribusi sesuai default","<p>Seluruh sisa anggaran yang memiliki rekening default aktif akan dialokasikan. Distribusi lama tidak diubah.</p>",()=>api("distributions/defaults?period="+encodeURIComponent(period),"POST",{}))):""));const allocation=panel("Distribusi Dana",!p?'<p>Buat perencanaan terlebih dahulu.</p>':(!targets.length?'<p>Tambahkan rekening aktif di Master Rekening.</p>':'')+(groups||'<p>Belum ada anggaran.</p>'));const waiting=eligible.map(d=>({...d,remaining:Math.max(0,d.planned_amount-sum(dist.filter(x=>x.plan_detail_id===d.id)))})).filter(d=>d.remaining>0);
      const outstanding=waiting.reduce((n,d)=>n+d.remaining,0);
      const setup=panel("Atur Distribusi ke Rekening",
       !p?'<div class="dist-help"><strong>Belum ada Rencana Bulanan</strong><p>Buat anggaran terlebih dahulu untuk periode ini.</p><a class="dist-link" href="#planning">'+icon("report")+'Buka Rencana Bulanan</a></div>':
       !eligible.length?'<div class="dist-help"><strong>Anggaran belum tersedia</strong><p>Tambahkan anggaran pengeluaran, tabungan, investasi, atau kewajiban di Rencana Bulanan.</p><a class="dist-link" href="#planning">Buka Rencana Bulanan</a></div>':
       !targets.length?'<div class="dist-help"><strong>Belum ada rekening tujuan aktif</strong><p>Tambahkan rekening di Master Rekening sebelum membagi anggaran.</p><a class="dist-link" href="#accounts">Buka Master Rekening</a></div>':
       '<div class="dist-help"><strong>'+(outstanding>0?'Pilih rekening tujuan untuk anggaran':'Semua anggaran sudah dialokasikan')+'</strong><p>'+(outstanding>0?'Sisa '+rp(outstanding)+' siap didistribusikan. Pembagian dana tidak otomatis mencatat transaksi atau mengubah saldo rekening.':'Periksa detail per rekening dan konfirmasi setelah transfer dilakukan.')+'</p></div>'+
       (waiting.length?'<details class="dist-source-list" '+(!dist.length?'open':'')+'><summary>Anggaran belum didistribusikan ('+waiting.length+' pos) '+icon("chevron")+'</summary>'+
        waiting.map(d=>'<div class="dist-source-row"><div><strong>'+esc(catName(d.category_id))+'</strong><small>Belum dialokasikan: '+rp(d.remaining)+'</small></div>'+(open?action("dist-setup-"+d.id,"Pilih rekening",()=>add(d,null)):'<small>Periode terkunci</small>')+'</div>').join('')+'</details>':'')+
       (!open?'<p class="muted">Periode sudah ditutup; distribusi baru tidak dapat dibuat.</p>':'')+
       (waiting.length&&open&&defaults.some(x=>targets.some(a=>a.id===x.account_id))?action("dist-auto","Gunakan rekening default",()=>dialog("Terapkan rekening default","<p>Alokasikan sisa anggaran ke rekening default yang aktif. Alokasi sebelumnya tidak diubah.</p>",()=>api("distributions/defaults?period="+encodeURIComponent(period),"POST",{}))):"")
      );
      const banking=panel("Ringkasan Perbankan",recap||'<div class="dist-empty"><strong>Belum ada distribusi.</strong><p>Gunakan bagian Atur Distribusi ke Rekening untuk membagi anggaran berdasarkan subkategori.</p></div>');
      return mode==="transfer"?chart+banking+(waiting.length?setup:""):overview+allocation+banking;

    }
    if (id === "master") {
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
        const kind=x?.kind||parent?.kind;
        dialog(x?(x.parent_id?"Edit subkategori":"Edit kategori"):parent?"Tambah subkategori":"Tambah kategori",
          field("name",parent||x?.parent_id?"Nama subkategori":"Nama kategori","text",x?.name||"")+field("sort_order","Nomor urut","number",x?.sort_order??(Math.max(0,...cats.filter(c=>(c.parent_id??null)===(parent?.id??null)).map(c=>c.sort_order))+1))+
          (kind?'<p class="muted">'+esc(parent?.name||labels[kind])+'</p>':select("kind","Jenis kategori",choices(["INCOME","EXPENSE","SAVING","INVESTMENT","OBLIGATION"]))),
          v=>api("categories"+(x?"/"+x.id:""),x?"PATCH":"POST",{name:v.name.trim(),sort_order:num(v.sort_order),kind:kind||v.kind,parent_id:x?x.parent_id:parent?.id||null}));
      };
      const statusAction=x=>action("status-"+x.id,x.active?"Nonaktifkan":"Aktifkan",()=>dialog(x.active?"Nonaktifkan kategori":"Aktifkan kategori",'<p>'+esc(x.name)+'</p><p>Riwayat transaksi dan anggaran tetap tersimpan.</p>',()=>api("categories/"+x.id,"PATCH",{name:x.name,kind:x.kind,parent_id:x.parent_id,active:x.active?0:1})));
      const catRow=x=>'<div class="category-child"><div><strong><span class="order-number">'+esc(x.sort_order)+'</span> '+esc(x.name)+'</strong><small class="category-status '+(x.active?'on':'off')+'">'+(x.active?'Aktif':'Nonaktif')+'</small></div><div class="category-actions">'+action("c"+x.id,"Edit",()=>catEdit(x))+statusAction(x)+'</div></div>';
      const categoryCards=cats.filter(x=>!x.parent_id).map(x=>{
        const children=cats.filter(c=>c.parent_id===x.id);
        return '<details class="category-group" open><summary><div><strong><span class="order-number">'+esc(x.sort_order)+'</span> '+esc(x.name)+'</strong><small>'+esc(labels[x.kind])+' · '+children.filter(c=>c.active).length+' aktif / '+children.length+' subkategori'+(x.active?'':' · Nonaktif')+'</small></div>'+icon("chevron")+'</summary><div class="category-body"><div class="category-actions">'+action("c"+x.id,"Edit kategori",()=>catEdit(x))+statusAction(x)+'</div>'+children.map(catRow).join("")+(x.active?action("sub-"+x.id,"+ Tambah subkategori",()=>catEdit(null,x)):"")+'</div></details>';
      }).join("");
      content=panel("Master kategori",action("cat","Tambah kategori",()=>catEdit())+'<div class="category-list">'+(categoryCards||"<p>Belum ada kategori.</p>")+'</div>');
    } else if(id==="accounts"){
      const accounts=await get("accounts");
      const labels={CASH:"Tunai",BANK:"Bank",SAVING:"Tabungan",INVESTMENT:"Investasi",CREDIT_CARD:"Kartu kredit"};
      const choices=Object.entries(labels).map(([id,name])=>({id,name}));
      const accEdit=x=>dialog(x?"Edit rekening":"Tambah rekening",
        field("name","Nama rekening","text",x?.name||"")+(x?'<p class="muted">Jenis: '+esc(labels[x.kind])+'</p>':select("kind","Jenis rekening",choices)),
        v=>api("accounts"+(x?"/"+x.id:""),x?"PATCH":"POST",{name:v.name.trim(),kind:x?.kind||v.kind,opening_balance:x?.opening_balance??0,target_amount:x?.target_amount??null}));
      const status=x=>dialog(x.active?"Nonaktifkan rekening":"Aktifkan rekening","<p>"+esc(x.name)+"</p><p>Riwayat tetap tersimpan.</p>",()=>api("accounts/"+x.id,"PATCH",{name:x.name,kind:x.kind,opening_balance:x.opening_balance,target_amount:x.target_amount,active:x.active?0:1}));
      content=panel("Master Rekening",action("acc","Tambah rekening",()=>accEdit())+
        (accounts.length?'<div class="category-list">'+accounts.map(x=>'<div class="category-child"><div><strong>'+esc(x.name)+'</strong><small>'+esc(labels[x.kind])+' · '+(x.active?"Aktif":"Nonaktif")+'</small></div><div class="category-actions">'+action("a"+x.id,"Edit",()=>accEdit(x))+action("da"+x.id,x.active?"Nonaktifkan":"Aktifkan",()=>status(x))+'</div></div>').join("")+'</div>':'<p>Belum ada rekening.</p>'));
    } else if(id==="distribution"){
      content=await distributionPanels(detailBankId?"detail":"transfer");
    } else if (
      ["planning", "allocation", "realization", "dashboard"].includes(id)
    ) {
      const [plans, details, tx, moves] = await Promise.all([
        get("plans"),
        get("plan-details"),
        get("transactions"),
        id === "allocation" ? get("reallocations") : Promise.resolve([]),
      ]);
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
            '<label>Keterangan<input name="notes" value="' +
            esc(x?.notes || "") +
            '"></label>',
          (v) => ({
            ...v,
            amount: num(v.amount),
            plan_detail_id: v.plan_detail_id || null,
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
      const obligations = id === "planning" ? await get("obligations") : [];
      const planningBillItems=id==="planning"?await get("bill-items"):[];
      const previousPeriod=()=>{const [y,m]=period.split("-").map(Number);return m===1?(y-1)+"-12":y+"-"+String(m-1).padStart(2,"0")};
      const previousDetails=id==="planning"?await api("plan-details?period="+encodeURIComponent(previousPeriod())):[];
      const planningAccounts=id==="planning"?await get("accounts"):[];
      const planningDistributions=id==="planning"?await get("distributions"):[];
      const planningDefaults=id==="planning"?await get("distribution-defaults"):[];

      const planBudgetDialog=(c,x)=>{
        const available=planned("INCOME")+(p?.carry_amount||0);
        const allocated=details.reduce((n,d)=>n+d.planned_amount,0)-planned("INCOME");
        const remaining=available-allocated,old=x?.planned_amount||0,sign=c.kind==="INCOME"?1:-1;
        const prior=previousDetails.find(z=>z.category_id===c.id&&!z.obligation_id);
        const initial=x?.planned_amount??prior?.planned_amount??"";
        const current= x?planningDistributions.filter(t=>t.plan_detail_id===x.id):[];
        const committed=current.reduce((n,t)=>n+t.amount,0);
        const validAccounts=planningAccounts.filter(a=>a.active&&["BANK","CASH","SAVING","INVESTMENT"].includes(a.kind));
        const accountDefault=[c.id,c.parent_id].map(id=>planningDefaults.find(d=>d.category_id===id)?.account_id).find(id=>validAccounts.some(a=>a.id===id))||"";
        let savedDetailId=x?.id||null;const savedPortions=[];
        const bankSection=c.kind==="INCOME"?"":'<section class="plan-bank-box"><div class="plan-bank-heading"><strong>Distribusi ke rekening</strong><small>Opsional · Tetapkan rekening tujuan bersama anggaran</small></div>'+
          (current.length?'<div class="plan-bank-existing"><small>Distribusi yang sudah tersimpan (ubah melalui rincian distribusi):</small>'+current.map(t=>'<div class="split"><span>'+esc(t.account_name)+' '+(t.transferred_on?'· Sudah transfer':'· Belum transfer')+'</span><strong>'+rp(t.amount)+'</strong></div>').join("")+'</div>':'')+
          (validAccounts.length?'<label class="plan-bank-enable"><input type="checkbox" name="assign_account" '+(accountDefault&&!x?'checked':'')+'> Tentukan rekening tujuan sekarang</label><div class="plan-bank-controls" hidden><div class="plan-bank-rows"></div><button type="button" data-add-bank>Pecah ke rekening lain</button><div class="split plan-bank-remainder"><small>Belum didistribusikan</small><strong data-bank-remainder>'+rp(Math.max(0,(Number(initial)||0)-committed))+'</strong></div><small>Nominal dapat dibagi ke beberapa rekening, maksimal sejumlah sisa anggaran. Konfirmasi transfer dilakukan nanti per rekening.</small></div>':
          '<p class="muted">Belum ada rekening tujuan aktif. Anggaran tetap dapat disimpan; tambahkan rekening melalui Master Rekening.</p>')+
          '</section>';
        const d=dialog((x?"Edit rencana ":"Rencana ")+c.name,
          (x?'<p class="muted">Nominal saat ini: '+rp(old)+'</p>':'')+
          '<label>Nominal anggaran (Rp)<div class="budget-input"><input required name="planned_amount" type="text" inputmode="text" autocomplete="off" value="'+esc(initial)+'" placeholder="Masukkan nominal"><button type="button" data-calc aria-label="Kalkulator" title="Kalkulator">▦</button></div></label>'+(!x&&prior?'<small>Nominal dari bulan sebelumnya</small>':'')+
          '<div class="plan-remaining"><div class="plan-balance-row"><small>Saldo tersisa saat ini</small><strong>'+rp(remaining)+'</strong></div><div class="plan-balance-row plan-balance-result"><small>Saldo setelah perubahan</small><strong data-remaining aria-live="polite">'+rp(remaining)+'</strong></div></div>'+bankSection,
          async v=>{
            const newAmount=num(v.planned_amount);
            const selected= d.querySelector('[name="assign_account"]')?.checked;
            let portions=[];
            if(selected){
              portions=[...d.querySelectorAll(".plan-bank-row")].map(row=>({
                account_id:row.querySelector("select").value,
                amount:Number(moneyRaw(row.querySelector("input").value))
              }));
              if(!portions.length||portions.some(z=>!z.account_id||!Number.isSafeInteger(z.amount)||z.amount<=0))throw Error("Pilih rekening dan isi nominal distribusi yang valid.");
              if(new Set(portions.map(z=>z.account_id)).size!==portions.length)throw Error("Satu rekening cukup ditambahkan sekali untuk subkategori ini.");
              if(portions.reduce((n,z)=>n+z.amount,0)+committed>newAmount)throw Error("Total distribusi tidak boleh melebihi anggaran.");
            }
            const payload={plan_id:p.id,category_id:c.id,obligation_id:x?.obligation_id||null,planned_amount:newAmount};
            const result=await api("plan-details"+(savedDetailId?"/"+savedDetailId:""),savedDetailId?"PATCH":"POST",payload);
            savedDetailId=savedDetailId||result.id;
            try {
              for(const portion of portions){
                if(savedPortions.some(z=>z.account_id===portion.account_id&&z.amount===portion.amount))continue;
                await api("distributions?period="+encodeURIComponent(period),"POST",{detail_id:savedDetailId,...portion});
                savedPortions.push(portion);
              }
            }catch(err){
              // The budget and earlier rows may already be committed; never silently retry them.
              throw Error("Anggaran tersimpan, tetapi sebagian distribusi belum berhasil: "+err.message+". Tutup form dan periksa Distribusi Dana sebelum mencoba lagi.");
            }
          });
        const input=d.querySelector('[name="planned_amount"]'),out=d.querySelector('[data-remaining]');
        const toggle=d.querySelector('[name="assign_account"]'),bankControls=d.querySelector(".plan-bank-controls"),bankRows=d.querySelector(".plan-bank-rows");
        const entered=()=>input.value===""?0:Number(moneyRaw(input.value));
        const refresh=()=>{
          const n=input.value===""?old:Number(moneyRaw(input.value));
          out.textContent=rp(remaining+sign*(n-old));
          out.classList.toggle("negative",remaining+sign*(n-old)<0);
          if(bankRows){
            const auto=bankRows.querySelector('input[data-autofill="1"]');
            if(auto){auto.value=String(Math.max(0,entered()-committed));formatMoneyInput(auto);}
            const used=[...bankRows.querySelectorAll(".plan-bank-row input")].reduce((v,i)=>v+(Number(moneyRaw(i.value))||0),0);
            const rest=entered()-committed-used;
            const label=d.querySelector("[data-bank-remainder]");
            label.textContent=rp(rest);
            label.classList.toggle("negative",rest<0);
          }
        };
        const addBank=(first=false)=>{
          if(!bankRows)return;
          const row=document.createElement("div");row.className="plan-bank-row";
          row.innerHTML='<label>Rekening<select aria-label="Rekening tujuan">'+validAccounts.map(a=>'<option value="'+esc(a.id)+'">'+esc(a.name)+'</option>').join("")+'</select></label>'+
            '<label>Nominal distribusi<input data-amount type="text" inputmode="text" aria-label="Nominal distribusi" value="'+(first?String(Math.max(0,entered()-committed)):"0")+'"></label><button type="button" data-remove-bank aria-label="Hapus rekening distribusi" title="Hapus pembagian ini">×</button>';
          bankRows.append(row);
          if(first&&accountDefault)row.querySelector("select").value=accountDefault;
          mountMoney(row.querySelector("input"));
          row.querySelector("input").dataset.autofill=first?"1":"0";
          row.querySelector("input").addEventListener("input",()=>{row.querySelector("input").dataset.autofill="0";refresh();});
          row.querySelector("[data-remove-bank]").onclick=()=>{row.remove();refresh();};
          refresh();
        };
        if(toggle){
          toggle.onchange=()=>{
            bankControls.hidden=!toggle.checked;
            if(toggle.checked&&!bankRows.children.length)addBank(true);
            refresh();
          };
          d.querySelector("[data-add-bank]").onclick=()=>addBank(false);
          toggle.onchange();
        }
        input.addEventListener("input",refresh);
        d.querySelector("[data-calc]").onclick=()=>budgetCalculator(input);
        input.dispatchEvent(new Event("input",{bubbles:true}));input.focus();
        return d;
      };
      const detailEdit=x=>planBudgetDialog(cats.find(c=>c.id===x.category_id),x);
      if (id === "dashboard") {
        const income = planned("INCOME"), carry = p?.carry_amount || 0;
        const allocated = details.reduce((n,d)=>n+d.planned_amount,0)-income;
        const available = income+carry;
        const pct = available > 0 ? Math.max(0,Math.min(100,allocated/available*100)) : 0;
        const [distributions,assetAccounts,obligations,mortgageSchedule]=await Promise.all([get("distributions"),get("accounts"),get("obligations"),api("mortgage-schedule")]);
        const distributed=sum(distributions),transferred=sum(distributions.filter(x=>x.transferred_on));
        const actualIncome = sum(tx.filter(t=>t.kind==="INCOME"));
        const actualExpense = sum(tx.filter(t=>["EXPENSE","KPR_PAYMENT","DEBT_PAYMENT","CREDIT_CARD_PAYMENT"].includes(t.kind)));
        const assetOut=sum(tx.filter(t=>["SAVING_DEPOSIT","INVESTMENT_BUY"].includes(t.kind))),assetIn=sum(tx.filter(t=>["SAVING_WITHDRAWAL","INVESTMENT_SELL"].includes(t.kind)));
        const receivable=sum(tx.filter(t=>t.kind==="RECEIVABLE_PAYMENT"));
        const balanceBy=k=>assetAccounts.filter(a=>a.kind===k).reduce((n,a)=>n+a.balance,0);
        const remainingBy=k=>k==="KPR"?mortgageSchedule.mortgages.reduce((n,m)=>n+mortgageModel(mortgageSchedule,m,period).remaining,0):obligations.filter(o=>o.kind===k).reduce((n,o)=>n+remainingDebt(o),0);
        const monthLabel = new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(period+"-01T00:00:00Z"));
        const metric = (name,value)=>'<div class="metric"><small>'+name+'</small><strong>'+rp(value)+'</strong></div>';
        content = '<section class="balance"><small>RENCANA '+esc(monthLabel.toUpperCase())+'</small><p>Dana belum dialokasikan</p><strong class="amount">'+rp(available-allocated)+'</strong><div class="progress" role="progressbar" aria-label="Anggaran dialokasikan" aria-valuenow="'+pct.toFixed(0)+'"><i style="width:'+pct+'%;background:#c5b9ff"></i></div><small>'+pct.toLocaleString("id-ID",{maximumFractionDigits:1})+'% anggaran telah dialokasikan</small><div class="overview-metrics">'+metric("Pendapatan",income)+metric("Pengeluaran",planned("EXPENSE"))+metric("Tabungan & investasi",planned("SAVING")+planned("INVESTMENT"))+'</div></section>'+
        '<section class="panel"><h2>Akses cepat</h2><div class="quick-actions"><a href="#planning">Rencana bulanan</a><a href="#mortgage">Pantau KPR</a><a href="#allocation">Alokasi otomatis</a><a href="#distribution">Distribusi dana</a><a href="#savings">Tabungan & investasi</a></div></section>'+
        '<section class="panel"><h2>Ringkasan realisasi</h2><div class="metrics">'+metric("Pendapatan aktual",actualIncome)+metric("Pengeluaran aktual",actualExpense)+metric("Dana dibawa",carry)+metric("Rencana alokasi",allocated)+metric("Setoran aset",assetOut)+metric("Pencairan aset",assetIn)+metric("Pengembalian piutang",receivable)+metric("Sisa dana operasional",carry+actualIncome-actualExpense-assetOut)+'</div></section>'+
        summaryCards([["Saldo tabungan",balanceBy("SAVING"),"Akhir periode"],["Modal investasi",balanceBy("INVESTMENT"),"Bukan nilai pasar"],["Sisa hutang & kartu kredit",remainingBy("DEBT")+remainingBy("CREDIT_CARD"),"Keseluruhan"],["Sisa piutang",remainingBy("RECEIVABLE"),"Keseluruhan"],["Sisa cicilan KPR",remainingBy("KPR"),"Keseluruhan"]])+summaryCards([["Dana didistribusikan",distributed,"Bukan pengeluaran"],["Sudah transfer",transferred,"Konfirmasi pencatatan"],["Belum transfer",distributed-transferred,""]])+panel("Alokasi anggaran",rows(details.filter(d=>cats.find(c=>c.id===d.category_id)?.kind!=="INCOME"),d=>'<div><strong>'+esc(catName(d.category_id))+'</strong><small>Realisasi '+rp(actual(d))+'</small></div><strong>'+rp(d.planned_amount)+'</strong>'));
      }
      if (id === "planning") {
        const ordered=cats.filter(c=>!c.parent_id);
        const groups=(p ? ordered : []).map(parent=>{
          const children=cats.filter(c=>c.parent_id===parent.id);
          const ids=new Set([parent.id,...children.map(c=>c.id)]);
          const ds=details.filter(d=>ids.has(d.category_id));
          if(!parent.active&&!ds.length)return "";
          const total=ds.reduce((n,d)=>n+d.planned_amount,0);
          const entries=children.some(c=>c.active||ds.some(d=>d.category_id===c.id))?children:[parent];
          const list=entries.filter(c=>c.active||ds.some(d=>d.category_id===c.id)).map(c=>{
            const existing=ds.filter(d=>d.category_id===c.id);
            const add=()=>planBudgetDialog(c,null);
            return '<div class="plan-line"><div><strong>'+esc(c.name)+'</strong><small>'+(!c.active?'Nonaktif · ':'')+(existing.length?'Sudah direncanakan':'Belum dianggarkan')+'</small></div><div class="plan-values">'+(existing.length?existing.map(x=>'<div><strong>'+rp(x.planned_amount)+'</strong><div class="plan-actions">'+(p.status!=="CLOSED"?action("d"+x.id,"Edit",()=>detailEdit(x))+(p.status==="DRAFT"?action("dd"+x.id,"Hapus",()=>del("plan-details",x)):""):"")+'</div></div>').join(""):'<strong>'+rp(0)+'</strong>'+(p.status!=="CLOSED"&&c.active?action("add-"+c.id,"+ Isi",add):""))+'</div></div>';
          }).join("");
          const legacy=entries!==children?"":children.length?ds.filter(d=>d.category_id===parent.id).map(x=>'<div class="plan-line"><div>'+esc(parent.name)+' (pos induk)</div><div>'+rp(x.planned_amount)+(p.status!=="CLOSED"?action("d"+x.id,"Edit",()=>detailEdit(x)):"")+'</div></div>').join(""):"";
          return '<details class="category-group plan-group" '+(parent.kind==="INCOME"?"open":"")+'><summary><div><strong>'+esc(parent.name)+'</strong><small>'+ds.length+' pos anggaran</small></div><div class="plan-group-total"><strong>'+rp(total)+'</strong>'+icon("chevron")+'</div></summary><div class="category-body">'+list+legacy+'</div></details>';
        });
        content=p?panel("Anggaran per kategori",'<p class="muted">Buka kategori untuk mengisi nominal setiap subkategori.</p><div class="category-list">'+groups.join("")+'</div>'):panel("Mulai perencanaan",'<p>Buat periode '+esc(monthLabelFor(period))+' untuk mulai mengisi anggaran dari Master Data.</p>'+action("plan","Buat periode",()=>dialog("Buat periode","<p>"+esc(monthLabelFor(period))+"</p>",()=>api("plans","POST",{year:Number(period.slice(0,4)),month:Number(period.slice(5))}))));
      }
      if (id === "planning") {
        const available=planned("INCOME")+(p?.carry_amount||0);
        const allocated=details.reduce((n,d)=>n+d.planned_amount,0)-planned("INCOME");
        content=summaryCards([["Dana tersedia",available,"Pendapatan + dana bawaan"],["Total rencana",allocated,"Alokasi bulan ini"],["Belum dialokasikan",available-allocated,"Dana tersedia − rencana"]])+content;
      }
      if (id === "planning" && p) {
        const eligible = cats.filter(
          (c) => c.active && c.kind === "OBLIGATION",
        );
        const due = obligations
          .filter(
            (o) =>
              o.kind !== "RECEIVABLE" &&
              o.status === "ACTIVE" &&
              !details.some((d) => d.obligation_id === o.id) &&
              (!o.start_date || o.start_date <= period + "-31") &&
              (o.kind === "KPR" || (o.installment_amount ? o.due_date?.slice(0,7)<=period : o.due_date?.slice(0, 7) === period)),
          )
          .map((o) => ({
            ...o,
            remaining:
              o.kind === "KPR"
                ? Math.min(
                    o.installment_amount,
                    o.installment_amount *
                      (o.tenor - o.opening_paid_installments) -
                      o.paid_amount,
                  )
                : debtInstallment(o),
          }))
          .filter((o) => o.remaining > 0);
        if (due.length && p.status!=="CLOSED")
          content += panel(
            "Usulan kewajiban",
            rows(
              due,
              (o) =>
                esc(o.name) +
                " · " +
                rp(o.remaining) + splitSummary(planningBillItems.filter(x=>x.obligation_id===o.id),o.remaining) +
                (eligible.length
                  ? action("suggest-" + o.id, "Tambahkan ke rencana", () =>
                      dialog(
                        "Konfirmasi pos kewajiban",
                        select("category_id", "Kategori kewajiban", eligible) +
                          field(
                            "planned_amount",
                            "Anggaran",
                            "number",
                            o.remaining,
                          ),
                        (v) =>
                          api("plan-details", "POST", {
                            plan_id: p.id,
                            category_id: v.category_id,
                            obligation_id: o.id,
                            planned_amount: num(v.planned_amount),
                          }),
                      ),
                    )
                  : '<a href="#master">Tambah kategori kewajiban</a>'),
            ),
          );

        const linkedDebts=details.filter(d=>d.obligation_id).map(d=>({d,o:obligations.find(o=>o.id===d.obligation_id)})).filter(({o})=>o&&o.kind!=="KPR"&&o.kind!=="RECEIVABLE");
        if(linkedDebts.length)content+=panel("Pembayaran kewajiban",rows(linkedDebts,({d,o})=>'<div><strong>'+esc(o.name)+'</strong><small>Rencana '+rp(d.planned_amount)+' · Realisasi '+rp(actual(d))+' · Sisa hutang '+rp(remainingDebt(o))+'</small></div>'+splitSummary(planningBillItems.filter(x=>x.obligation_id===o.id),d.planned_amount)+(p.status!=="CLOSED"&&o.status==="ACTIVE"&&remainingDebt(o)>0?action("plan-pay-"+d.id,"Bayar",()=>payDebt(o,details,p,d)):"")));
        const source = await get("carry");
        content += panel(
          "Sisa bulan sebelumnya",
          p.carry_from_id
            ? "Dana dibawa " + rp(p.carry_amount) + "<p>Nominal dicatat saat konfirmasi, tidak berubah otomatis.</p>"
            : p.status!=="CLOSED" && source.available > 0
              ? "Sisa dana aktual tersedia " +
                rp(source.available) +
                action("carry", "Bawa sisa dana", () =>
                  dialog(
                    "Konfirmasi sisa dana aktual",
                    field(
                      "amount",
                      "Nominal yang dibawa",
                      "number",
                      source.available,
                    ),
                    (v) =>
                      api("carry?period=" + period, "POST", {
                        amount: num(v.amount),
                      }),
                  ),
                )
              : "<p>Belum ada sisa dana yang dapat dibawa.</p>",
        );
      }
      if(id==="planning"&&p){content+=renderMortgagePlanning({schedule:await api("mortgage-schedule"),period,plan:p,action,dialog,api,rp,esc,panel});content+=await distributionPanels("planning");}
      if (id === "allocation") {
        const moveOptions = details
          .filter(
            (d) => cats.find((c) => c.id === d.category_id)?.kind !== "INCOME",
          )
          .map((d) => ({ id: d.id, name: catName(d.category_id) }));
        content = panel(
          "Realokasi anggaran",
          (moveOptions.length > 1
            ? action("move", "Realokasi", () =>
                dialog(
                  "Realokasi",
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
            : "<p>Minimal dua pos.</p>") +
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
        const labels={INCOME:"Pendapatan",EXPENSE:"Pengeluaran",DEBT_PAYMENT:"Bayar hutang",KPR_PAYMENT:"Cicilan KPR",CREDIT_CARD_PAYMENT:"Bayar kartu kredit",RECEIVABLE_PAYMENT:"Pengembalian piutang",SAVING_DEPOSIT:"Setoran tabungan",SAVING_WITHDRAWAL:"Penarikan tabungan",INVESTMENT_BUY:"Pembelian investasi",INVESTMENT_SELL:"Penjualan investasi",TRANSFER:"Transfer",ADJUSTMENT:"Penyesuaian"};
        const editable=x=>p?.status!=="CLOSED"&&["INCOME","EXPENSE"].includes(x.kind)&&!x.obligation_id&&!x.from_account_id&&!x.to_account_id&&!x.related_transaction_id&&!x.has_related&&!x.split_id;
        const item=x=>'<div><strong>'+esc(labels[x.kind]||x.kind)+' · '+rp(x.amount)+'</strong><small>'+esc(x.transaction_date)+' · '+esc(catName(x.category_id))+(x.plan_detail_id?' · Terhubung anggaran':' · Tanpa pos anggaran')+'</small>'+(x.notes?'<p>'+esc(x.notes)+'</p>':'')+'</div>'+(editable(x)?action("t"+x.id,"Edit",()=>txEdit(x))+action("dt"+x.id,"Hapus",()=>dialog("Hapus transaksi","<p>"+esc(labels[x.kind])+" · "+rp(x.amount)+"</p><p>Realisasi periode akan dihitung ulang.</p>",()=>api("transactions/"+x.id,"DELETE"))):"");
        const used=sum(tx.filter(t=>["EXPENSE","KPR_PAYMENT","DEBT_PAYMENT","CREDIT_CARD_PAYMENT"].includes(t.kind)));
        const income=sum(tx.filter(t=>t.kind==="INCOME")),budget=planned("EXPENSE")+planned("OBLIGATION");
        const unlinked=sum(tx.filter(t=>t.kind==="EXPENSE"&&!t.plan_detail_id));
        const linked=details.filter(d=>["EXPENSE","OBLIGATION"].includes(cats.find(c=>c.id===d.category_id)?.kind));
        content=summaryCards([["Pendapatan aktual",income,""],["Anggaran pengeluaran",budget,""],["Realisasi pengeluaran",used,"Tidak termasuk distribusi"],["Sisa anggaran",budget-used,""]])+heroCard("Uang yang sudah kamu pakai",used,budget>0?(used/budget*100).toLocaleString("id-ID",{maximumFractionDigits:1})+"% dari rencana "+rp(budget):"Belum ada rencana pengeluaran","peach")+panel("Rincian per pos",rows(linked,d=>'<div><strong>'+esc(catName(d.category_id))+'</strong><small>Rencana '+rp(d.planned_amount)+' · Sisa '+rp(d.planned_amount-actual(d))+'</small></div><strong>'+rp(actual(d))+'</strong>')+(unlinked?'<p>Pengeluaran tanpa pos anggaran: '+rp(unlinked)+'</p>':""))+panel("Transaksi",(p?.status!=="CLOSED"?action("tx","Tambah transaksi",()=>txEdit()):"<p>Periode terkunci.</p>")+rows(tx,item));
      }
    } else if(id==="mortgage"){
      content=renderMortgagePage({schedule:await api("mortgage-schedule"),period,action,dialog,api,rp,esc,panel});
    } else if(id==="debts") {
      const obs = (await get("obligations")).filter((x) =>
        id === "mortgage" ? x.kind === "KPR" : x.kind !== "KPR",
      );
      const positions = await get("plan-details");
      const debtPlan=(await get("plans"))[0];
      const installments=id==="mortgage"?await get("mortgage-installments"):[];
      const paidInstallments=x=>installments.filter(t=>t.obligation_id===x.id&&t.paid_amount>=x.installment_amount).length+x.opening_paid_installments;
      const nextInstallment=x=>{const done=new Set(installments.filter(t=>t.obligation_id===x.id&&t.paid_amount>=x.installment_amount).map(t=>t.installment_no));let n=x.opening_paid_installments+1;while(n<=x.tenor&&done.has(n))n++;return n<=x.tenor?n:null;};
      const installmentLeft=(x,n)=>Math.max(0,x.installment_amount-(installments.find(t=>t.obligation_id===x.id&&t.installment_no===n)?.paid_amount||0));
      const splits=id==="debts"?await get("obligation-splits"):[];
      const billItems=id==="debts"?await get("bill-items"):[];
      const debtRemaining=remainingDebt;
      const form = (x, preset) => {
        if(id==="debts"){
          const labels={DEBT:"Hutang",CREDIT_CARD:"Kartu kredit",RECEIVABLE:"Piutang"};
          const kind=x?.kind||preset||"DEBT";
          const existing=billItems.filter(r=>r.obligation_id===x?.id);
          const el=dialog(x?"Edit "+labels[kind]:"Tambah "+labels[kind],
            (x||preset?'<p class="muted">'+esc(labels[kind])+'</p>':select("kind","Jenis",Object.entries(labels).map(([id,name])=>({id,name})),kind))+
            field("name","Nama","text",x?.name||"")+
            field("principal","Total cicilan / tagihan (Rp)","number",x?.principal??"")+
            field("tenor","Tenor (bulan, 0 = bayar sekaligus)","number",x?.tenor??0)+
            '<div data-monthly>'+field("installment_amount","Nominal cicilan per bulan (Rp)","number",x?.installment_amount??"")+'<small data-last></small></div>'+
            '<label>Jatuh tempo / cicilan pertama<input required type="date" name="due_date" value="'+esc(x?.due_date||(!x?period+"-01":""))+'"></label>'+
            '<details><summary>Informasi tambahan</summary>'+field("opening_paid_installments","Cicilan awal terbayar","number",x?.opening_paid_installments??0)+'</details>'+
            '<label>Keterangan<textarea name="notes" maxlength="1000">'+esc(x?.notes||"")+'</textarea></label>'+
            (!x?'<fieldset data-bill hidden><legend>Split bill (opsional)</legend><small>Rincian dalam satu tagihan, tidak otomatis menjadi piutang.</small><div data-bill-rows></div><button type="button" data-bill-add>+ Tambah rincian</button><p data-bill-total></p><button type="button" data-use-total>Gunakan total rincian</button></fieldset>':splitSummary(existing,x.principal)),
            v=>{
              const k=x?.kind||preset||v.kind||kind,tenor=num(v.tenor),total=num(v.principal),monthly=tenor?num(v.installment_amount):null,opening=tenor?num(v.opening_paid_installments):0;
              if(total<=0||tenor>600||tenor&&(!monthly||monthly*(tenor-1)>=total||!v.due_date||opening>tenor))throw Error("Periksa total, tenor, cicilan, dan jatuh tempo.");
              const items=!x&&k==="CREDIT_CARD"?Array.from(el.querySelectorAll("[data-bill-row]"),r=>({description:r.querySelector("[data-desc]").value.trim(),name:r.querySelector("[data-person]").value.trim(),amount:num(moneyRaw(r.querySelector("[data-amount]").value))})):[];
              if(items.length&&items.reduce((n,r)=>n+r.amount,0)!==total)throw Error("Total rincian harus sama dengan total tagihan.");
              return api("obligations"+(x?"/"+x.id:""),x?"PATCH":"POST",{kind:k,name:v.name,principal:total,tenor:tenor||null,installment_amount:monthly,opening_paid_installments:opening,start_date:x?.start_date??null,due_date:v.due_date||null,notes:v.notes||"",...(!x&&k==="CREDIT_CARD"?{bill_items:items}:{})});
            });
          const principal=el.querySelector("[name=principal]"),tenor=el.querySelector("[name=tenor]"),monthly=el.querySelector("[name=installment_amount]"),opening=el.querySelector("[name=opening_paid_installments]"),bill=el.querySelector("[data-bill]"),kindField=el.querySelector("[name=kind]");
          let manual=!!x;const value=i=>Number(moneyRaw(i.value))||0;
          const sync=()=>{const t=Number(tenor.value)||0,total=value(principal);const active=t>0;el.querySelector("[data-monthly]").hidden=!active;monthly.disabled=!active;monthly.required=active;opening.disabled=!active;opening.required=active;
            if(active&&!manual){monthly.value=String(Math.floor(total/t));formatMoneyInput(monthly);}
            const last=total-(t-1)*value(monthly);el.querySelector("[data-last]").textContent=active&&total>0?"Cicilan terakhir: "+rp(last)+" · nominal bulanan dapat diubah.":"";
            const current=kindField?.value||kind;if(bill){bill.hidden=bill.disabled=current!=="CREDIT_CARD";const sum=[...bill.querySelectorAll("[data-amount]")].reduce((n,i)=>n+value(i),0);bill.querySelector("[data-bill-total]").textContent="Total rincian "+rp(sum)+" · Selisih "+rp(total-sum);}
          };
          principal.addEventListener("input",sync);tenor.addEventListener("input",()=>{manual=false;sync();});monthly.addEventListener("input",()=>{manual=true;sync();});kindField?.addEventListener("change",sync);
          debtCalculator(principal);debtCalculator(monthly);
          if(x){principal.readOnly=true;tenor.readOnly=true;monthly.readOnly=true;opening.readOnly=true;principal.closest(".budget-input")?.querySelector("button")?.remove();monthly.closest(".budget-input")?.querySelector("button")?.remove();}
          if(bill){
            bill.querySelector("[data-bill-add]").onclick=()=>{const row=document.createElement("div");row.dataset.billRow="";row.className="plan-bank-row";row.innerHTML='<label>Rincian<input data-desc maxlength="200" required placeholder="Contoh: belanja A"></label><label>Nama orang<input data-person maxlength="100" required placeholder="Contoh: Ulil"></label><label>Nominal<input data-amount required inputmode="text"></label><button type="button" aria-label="Hapus rincian">Hapus</button>';bill.querySelector("[data-bill-rows]").append(row);const amt=row.querySelector("[data-amount]");debtCalculator(amt);amt.addEventListener("input",sync);row.querySelector("button[aria-label='Hapus rincian']").onclick=()=>{row.remove();sync();};sync();};
            bill.querySelector("[data-use-total]").onclick=()=>{principal.value=String([...bill.querySelectorAll("[data-amount]")].reduce((n,i)=>n+value(i),0));formatMoneyInput(principal);manual=false;sync();};
          }
          sync();return el;
        }
        const el = edit(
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
              x?.kind || preset,
            ) +
            field(
              "principal",
              id === "mortgage" ? "Pokok" : "Nominal / bagian sendiri",
              "number",
              x?.principal ?? "",
            ) +
            (!x && id === "debts"
              ? '<fieldset hidden data-participants><legend>Bagian pihak lain</legend><div data-rows></div><button type="button" data-add>Tambah peserta</button></fieldset>'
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
              : '<fieldset data-debt-schedule><legend>Metode pembayaran</legend>'+select("payment_method","Metode",[{id:"ONCE",name:"Sekaligus / fleksibel"},{id:"INSTALLMENT",name:"Cicilan berkala"}],x?.installment_amount?"INSTALLMENT":"ONCE")+'<div data-installment-fields>'+field("installment_amount","Cicilan per bulan","number",x?.installment_amount??"")+field("tenor","Tenor (bulan)","number",x?.tenor??"")+field("opening_paid_installments","Cicilan awal terbayar","number",x?.opening_paid_installments??0)+'</div><small>Untuk cicilan, nominal total = tenor × nominal cicilan. Jatuh tempo = cicilan pertama.</small></fieldset>'),
           (v) => ({
            ...v,
            principal: num(v.principal),
            participants:
              v.kind === "CREDIT_CARD"
                ? Array.from(
                    el.querySelectorAll("[data-participant]"),
                    (r) => ({
                      name: r.querySelector("[data-name]").value.trim(),
                      amount: num(moneyRaw(r.querySelector("[data-amount]").value)),
                    }),
                  )
                : [],
            start_date: v.start_date || null,
            due_date: v.due_date || null,
            ...(id === "mortgage"
              ? {
                  installment_amount: num(v.installment_amount),
                  tenor: num(v.tenor),
                  opening_paid_installments: num(v.opening_paid_installments),
                }
              : v.payment_method==="INSTALLMENT"?{installment_amount:num(v.installment_amount),tenor:num(v.tenor),opening_paid_installments:num(v.opening_paid_installments)}:{installment_amount:null,tenor:null,opening_paid_installments:0}),
           }),
         );
         const schedule=el.querySelector("[data-debt-schedule]");
         if(schedule){
           const method=schedule.querySelector("[name=payment_method]"),fields=schedule.querySelector("[data-installment-fields]");
           const sync=()=>{fields.hidden=method.value!=="INSTALLMENT";fields.querySelectorAll("input").forEach(i=>{i.disabled=fields.hidden;i.required=!fields.hidden;});};
           method.addEventListener("change",sync);sync();
         }
         const fs = el.querySelector("[data-participants]");
        if (fs) {
          const kind = el.querySelector("[name=kind]");
          const toggle = () => {
            fs.hidden = fs.disabled = kind.value !== "CREDIT_CARD";
          };
          kind.onchange = toggle;
          toggle();
          fs.querySelector("[data-add]").onclick = () => {
            const row = document.createElement("div");
            row.dataset.participant = "";
            row.innerHTML =
              '<label>Nama peserta<input data-name required maxlength="100"></label><label>Bagian tagihan<input type="number" data-amount required min="1" step="1"></label><button type="button">Hapus peserta</button>';
            row.querySelector("button").onclick = () => row.remove();
            fs.querySelector("[data-rows]").append(row);
          };
        }
      };
      content = panel(
        "Daftar kewajiban",
        action("ob", "Tambah", () => form(undefined, ["DEBT","RECEIVABLE","CREDIT_CARD"].includes(debtTab)?debtTab:undefined)) +
          rows(
            id==="debts" && ["DEBT","RECEIVABLE","CREDIT_CARD"].includes(debtTab)?obs.filter(x=>x.kind===debtTab):obs,
            (x) =>
              esc(x.name) +
              " · " +
              rp(x.principal) +
              " · Dibayar " +
              rp(x.paid_amount+(x.installment_amount||0)*(x.opening_paid_installments||0)) +
              " · Sisa " +
              rp(
                x.kind === "KPR"
                  ? x.installment_amount *
                      (x.tenor - x.opening_paid_installments) -
                      x.paid_amount
                  : debtRemaining(x),
              ) +
              (id==="debts"&&x.installment_amount?' · Cicilan '+rp(x.installment_amount)+' / bulan · '+Math.min(x.tenor,x.opening_paid_installments+Math.floor(x.paid_amount/x.installment_amount))+' dari '+x.tenor:'') +
               (x.notes?'<small>'+esc(x.notes)+'</small>':"")+splitSummary(billItems.filter(r=>r.obligation_id===x.id),x.principal)+action("o" + x.id, "Edit", () => form(x)) +
              (!x.has_links?action("do" + x.id, "Hapus", () => del("obligations", x)):"") +
              (x.kind === "CREDIT_CARD"
                ? " · Bagian pihak lain " +
                  rp(x.other_amount) +
                  " · Total tagihan " +
                  rp(x.other_amount + x.principal)
                : "") +
              ((x.kind==="KPR"?nextInstallment(x)===null:debtRemaining(x)===0)||x.status!=="ACTIVE"||debtPlan?.status==="CLOSED"?((x.kind==="KPR"?nextInstallment(x)===null:debtRemaining(x)===0)?" · Lunas":" · Terkunci"):action("pay" + x.id, x.kind==="RECEIVABLE"?"Catat pengembalian":"Catat pembayaran", () =>
                id==="debts"?payDebt(x,positions,debtPlan):dialog(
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
                    field("amount", "Nominal", "number",id==="debts"?debtRemaining(x):installmentLeft(x,nextInstallment(x))) +
                    field(
                      "transaction_date",
                      "Tanggal",
                      "date",
                      period + "-01",
                    ) +
                    (x.kind === "KPR"
                      ? field("installment_no", "Cicilan ke", "number",nextInstallment(x))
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
              )),
          ),
      );
      if(id==="debts"){
        const tabs=[["ALL","Ringkasan"],["CREDIT_CARD","Kartu kredit"],["DEBT","Hutang"],["RECEIVABLE","Piutang"],["HISTORY","Riwayat"]];
        const tabbar='<div class="debt-tabs">'+tabs.map(([k,label])=>action("debt-tab-"+k,label,()=>{debtTab=k;show()})).join("")+'</div>';
        if(debtTab==="HISTORY"){
          const history=(await get("transactions")).filter(t=>["DEBT_PAYMENT","CREDIT_CARD_PAYMENT","RECEIVABLE_PAYMENT","RECEIVABLE_RECEIPT"].includes(t.kind));
          content=panel("Catatan pembayaran dan pelunasan",rows(history,t=>'<div><strong>'+esc(obs.find(o=>o.id===t.obligation_id)?.name||"Kewajiban")+' · '+rp(t.amount)+'</strong><small>'+esc(t.transaction_date)+' · '+(t.kind==="RECEIVABLE_PAYMENT"?"Pengembalian piutang":"Pembayaran")+'</small></div>'+(debtPlan?.status!=="CLOSED"&&!t.has_related&&!t.related_transaction_id&&!t.split_id&&!t.from_account_id&&!t.to_account_id?action("edit-pay-"+t.id,"Edit",()=>dialog("Koreksi nominal pembayaran",field("amount","Nominal","number",t.amount),v=>api("obligation-payments/"+t.id,"PATCH",{amount:num(v.amount),expected_amount:t.amount})))+action("undo-pay-"+t.id,"Hapus",()=>dialog("Koreksi pembayaran","<p>Hapus pencatatan pembayaran ini? Sisa kewajiban akan dihitung ulang.</p>",()=>api("obligation-payments/"+t.id,"DELETE"))):"")));
        }
        if(debtTab==="CREDIT_CARD"){
          const cards=obs.filter(o=>o.kind==="CREDIT_CARD");
          const own=cards.reduce((n,o)=>n+o.principal,0),other=cards.reduce((n,o)=>n+(o.other_amount||0),0);
          content=summaryCards([["Total tagihan",own+other,""],["Bagian kamu",own,""],["Bagian orang lain",other,""]])+content+panel("Bagi tagihan",action("split-new","Tambah pembagian",()=>form(undefined,"CREDIT_CARD"))+rows(splits,s=>'<div><strong>'+esc(s.participant_name)+' · '+esc(cards.find(c=>c.id===s.obligation_id)?.name||"Kartu kredit")+'</strong><small>Bagian '+rp(s.amount)+' · Dikembalikan '+rp(s.paid_amount)+'</small></div><strong>'+rp(Math.max(0,s.amount-s.paid_amount))+'</strong>'));
        }
        const remaining=k=>obs.filter(o=>o.kind===k).reduce((n,o)=>n+remainingDebt(o),0);
        content=summaryCards([["Sisa hutang",remaining("DEBT"),""],["Sisa piutang",remaining("RECEIVABLE"),""],["Tagihan kartu kredit bagian kamu",remaining("CREDIT_CARD"),""]])+tabbar+content;
      }else{
        const total=obs.reduce((n,o)=>n+o.tenor,0),paid=obs.reduce((n,o)=>n+paidInstallments(o),0);
        content='<section class="panel mortgage-overview"><h2>Perjalanan menuju rumah lunas</h2><strong class="amount">'+(total?100*paid/total:0).toLocaleString("id-ID",{maximumFractionDigits:1})+'%</strong><p>angsuran selesai</p><div class="progress"><i style="width:'+Math.max(0,Math.min(100,total?100*paid/total:0))+'%"></i></div><p>'+paid+' dari '+total+' angsuran</p></section>'+content+panel("Status angsuran",rows(obs,x=>'<div><strong>'+esc(x.name)+'</strong><small>'+paidInstallments(x)+' / '+x.tenor+' lunas · Sisa '+rp(Math.max(0,x.installment_amount*(x.tenor-x.opening_paid_installments)-x.paid_amount))+'</small></div><strong>'+(nextInstallment(x)===null?"Lunas":"Cicilan ke "+nextInstallment(x)+" · "+rp(installmentLeft(x,nextInstallment(x))))+'</strong>'))+panel("Riwayat KPR periode ini",rows((await get("transactions")).filter(t=>t.kind==="KPR_PAYMENT"),t=>'<div><strong>'+esc(obs.find(x=>x.id===t.obligation_id)?.name||"KPR")+' · Cicilan ke '+esc(t.installment_no)+'</strong><small>'+esc(t.transaction_date)+' · '+rp(t.amount)+'</small></div>'+(debtPlan?.status!=="CLOSED"&&!t.has_related&&!t.related_transaction_id&&!t.split_id&&!t.from_account_id&&!t.to_account_id?action("edit-kpr-"+t.id,"Edit",()=>dialog("Koreksi cicilan",field("amount","Nominal","number",t.amount),v=>api("obligation-payments/"+t.id,"PATCH",{amount:num(v.amount),expected_amount:t.amount})))+action("delete-kpr-"+t.id,"Hapus",()=>dialog("Hapus pembayaran KPR","<p>Sisa cicilan akan dihitung ulang.</p>",()=>api("obligation-payments/"+t.id,"DELETE"))):"")));
      }
    } else if (id === "savings") {
      const [positions,allAccounts,tx,plans]=await Promise.all([get("plan-details"),get("accounts"),get("transactions"),get("plans")]);
      const accounts=allAccounts.filter(a=>["SAVING","INVESTMENT"].includes(a.kind)),open=plans[0]?.status!=="CLOSED";
      const labels={SAVING_DEPOSIT:"Setoran tabungan",SAVING_WITHDRAWAL:"Penarikan tabungan",INVESTMENT_BUY:"Pembelian investasi",INVESTMENT_SELL:"Penjualan investasi"};
      const history=tx.filter(t=>Object.hasOwn(labels,t.kind));
      const sum=xs=>xs.reduce((n,x)=>n+x.amount,0);
      const saleProfit=history.filter(t=>t.kind==="INVESTMENT_SELL").reduce((n,t)=>n+t.amount-(t.cost_basis??0),0);
      const mutation=x=>{
        const options=x.kind==="SAVING"?["SAVING_DEPOSIT","SAVING_WITHDRAWAL"]:["INVESTMENT_BUY","INVESTMENT_SELL"];
        const d=dialog("Mutasi · "+x.name,select("kind","Jenis",options.map(k=>({id:k,name:labels[k]})))+field("amount","Nominal","number")+'<div data-allocation>'+select("plan_detail_id","Pos anggaran (opsional)",[{id:"",name:"Tanpa alokasi"},...positions.filter(p=>!p.obligation_id&&cats.find(c=>c.id===p.category_id)?.kind===x.kind).map(p=>({id:p.id,name:catName(p.category_id)}))])+'</div><div data-cost>'+field("cost_basis","Modal investasi yang dijual","number")+'<small>Isi modal yang melekat pada aset yang dijual, bukan harga jual.</small></div>'+field("transaction_date","Tanggal","date",period+"-01"),v=>api("asset-transactions","POST",{kind:v.kind,amount:num(v.amount),cost_basis:v.kind==="INVESTMENT_SELL"?num(v.cost_basis):null,account_id:x.id,transaction_date:v.transaction_date,plan_detail_id:["SAVING_DEPOSIT","INVESTMENT_BUY"].includes(v.kind)?v.plan_detail_id||null:null,idempotency_key:d.dataset.requestId}));
        const k=d.querySelector("[name=kind]"),date=d.querySelector("[name=transaction_date]"),allocation=d.querySelector("[data-allocation]"),cost=d.querySelector("[data-cost]");
        const sync=()=>{const dep=["SAVING_DEPOSIT","INVESTMENT_BUY"].includes(k.value),sell=k.value==="INVESTMENT_SELL";allocation.hidden=!dep||date.value.slice(0,7)!==period;allocation.querySelector("select").disabled=allocation.hidden;if(allocation.hidden)allocation.querySelector("select").value="";cost.hidden=!sell;cost.querySelector("input").disabled=!sell;cost.querySelector("input").required=sell;};
        k.onchange=sync;date.onchange=sync;sync();
      };
      const saving=accounts.filter(a=>a.kind==="SAVING").reduce((n,a)=>n+a.balance,0),investment=accounts.filter(a=>a.kind==="INVESTMENT").reduce((n,a)=>n+a.balance,0);
      content=summaryCards([["Saldo tabungan",saving,"Akumulasi hingga akhir periode"],["Modal investasi tersisa",investment,"Bukan nilai pasar"],["Setoran / pembelian",sum(history.filter(t=>["SAVING_DEPOSIT","INVESTMENT_BUY"].includes(t.kind))),"Periode ini"],["Laba / rugi terealisasi",saleProfit,"Penjualan dikurangi modal"]])+panel("Aset",accounts.length?rows(accounts,x=>'<div><strong>'+esc(x.name)+'</strong><small>'+ (x.kind==="SAVING"?"Saldo tabungan ":"Modal tersisa ")+rp(x.balance)+(x.active?"":" · Nonaktif")+'</small>'+(x.target_amount>0?'<small>Target '+rp(x.target_amount)+' · '+Math.round(x.balance/x.target_amount*100)+'%</small>':'')+'</div>'+(x.active&&open?action("asset"+x.id,"Mutasi",()=>mutation(x)):"")):'<p>Belum ada akun tabungan atau investasi.</p><a href="#master">Tambah akun di Master Data</a>')+panel("Riwayat mutasi periode ini",rows(history,t=>'<div><strong>'+esc(labels[t.kind])+' · '+rp(t.amount)+'</strong><small>'+esc(t.transaction_date)+' · '+esc(accounts.find(a=>a.id===(t.from_account_id||t.to_account_id))?.name||"Aset")+'</small>'+(t.kind==="INVESTMENT_SELL"?'<small>Modal '+rp(t.cost_basis??0)+' · Laba/rugi '+rp(t.amount-(t.cost_basis??0))+'</small>':'')+'</div>'+(open&&!t.has_related&&!t.related_transaction_id&&!t.split_id&&!t.obligation_id?action("delete-asset-"+t.id,"Hapus",()=>dialog("Koreksi mutasi","<p>Hapus pencatatan ini? Hanya mutasi terakhir yang tidak terkunci dapat dihapus.</p>",()=>api("asset-transactions/"+t.id,"DELETE"))):"")));
    } else if (id === "reports") {
      const [annual, plans, accounts, monthlyTx, monthlyPlans,annualDist,monthlyDist] = await Promise.all([
        get("annual"),
        get("annual-plans"),
        api("accounts?period=" + period.slice(0, 4) + "-12"),get("transactions"),get("plan-details"),get("annual-distributions"),get("distributions"),
      ]);
      const assets = accounts.filter((a) =>
        ["SAVING", "INVESTMENT"].includes(a.kind),
      );
      const deposits = annual
        .filter((t) => ["SAVING_DEPOSIT", "INVESTMENT_BUY"].includes(t.kind))
        .reduce((s, t) => s + t.amount, 0);
      const withdrawals = annual.filter((t) =>
        ["SAVING_WITHDRAWAL", "INVESTMENT_SELL"].includes(t.kind),
      );
      const closed = assets.reduce((sum, a) => sum + a.balance, 0);
      const removedCost=withdrawals.reduce((n,t)=>n+(t.kind==="SAVING_WITHDRAWAL"?t.amount:t.cost_basis),0);
      const realizedProfit=withdrawals.filter(t=>t.kind==="INVESTMENT_SELL").reduce((n,t)=>n+t.amount-t.cost_basis,0);
      const annualIncome=annual.filter(t=>t.kind==="INCOME").reduce((n,t)=>n+t.amount,0);
      const annualExpense=annual.filter(t=>["EXPENSE","KPR_PAYMENT","DEBT_PAYMENT","CREDIT_CARD_PAYMENT"].includes(t.kind)).reduce((n,t)=>n+t.amount,0);
      const income=plans.filter(x=>x.kind==="INCOME").reduce((n,x)=>n+x.planned_amount,0);
      const grouped=Object.entries(plans.filter(x=>x.kind!=="INCOME").reduce((m,x)=>(m[x.kind]=(m[x.kind]||0)+x.planned_amount,m),{})).sort((a,b)=>b[1]-a[1]);
      const allocated=grouped.reduce((n,x)=>n+x[1],0);
      const labels={EXPENSE:"Pengeluaran",OBLIGATION:"Kewajiban",SAVING:"Tabungan",INVESTMENT:"Investasi"};
      const bars=grouped.map(([k,v])=>'<div class="report-bar"><div class="split"><span>'+esc(labels[k]||k)+'</span><strong>'+rp(v)+'</strong></div><div class="progress"><i style="width:'+Math.max(0,Math.min(100,allocated?v/allocated*100:0))+'%"></i></div></div>').join("");
      const monthly=Array.from({length:12},(_,i)=>annual.filter(t=>Number(t.period.slice(5,7))===i+1&&["EXPENSE","KPR_PAYMENT","DEBT_PAYMENT","CREDIT_CARD_PAYMENT"].includes(t.kind)).reduce((n,t)=>n+t.amount,0));
      const peak=Math.max(1,...monthly);
      const annualOverview=heroCard("Total rencana pendapatan "+period.slice(0,4),income,rp(allocated)+" dialokasikan · Sisa anggaran "+rp(income-allocated),"soft")+'<div class="report-grid">'+panel("Pos mana yang paling besar?",bars||"<p>Belum ada data.</p>")+panel("Berapa pengeluaranmu tiap bulan?",'<div class="annual-bars">'+monthly.map((v,i)=>'<div><span title="'+rp(v)+'" style="height:'+Math.max(1,v/peak*100)+'%"></span><small>'+"JFMAMJJASOND"[i]+'</small></div>').join("")+'</div><small>Jan–Des '+esc(period.slice(0,4))+'</small>')+'</div>';
      const assetSummary = [
        {
          name: "Saldo awal",
          amount:
            closed -
            deposits +
            removedCost,
        },
        { name: "Setoran / pembelian", amount: deposits },
        {
          name: "Penarikan / hasil penjualan",
          amount: withdrawals.reduce((sum, t) => sum + t.amount, 0),
        },
        { name: "Modal / saldo yang dicairkan", amount: removedCost },
        { name: "Laba / rugi penjualan investasi", amount: realizedProfit },
        { name: "Saldo akhir berdasarkan modal", amount: closed },
      ];
      content = panel("Rekap bulanan · "+monthLabelFor(period),summaryCards([["Pendapatan",monthlyTx.filter(t=>t.kind==="INCOME").reduce((n,t)=>n+t.amount,0),""],["Pengeluaran",monthlyTx.filter(t=>["EXPENSE","KPR_PAYMENT","DEBT_PAYMENT","CREDIT_CARD_PAYMENT"].includes(t.kind)).reduce((n,t)=>n+t.amount,0),""],["Rencana pengeluaran",monthlyPlans.filter(d=>["EXPENSE","OBLIGATION"].includes(cats.find(c=>c.id===d.category_id)?.kind)).reduce((n,d)=>n+d.planned_amount,0),""]]))+summaryCards([["Pendapatan aktual",annual.filter(t=>t.kind==="INCOME").reduce((n,t)=>n+t.amount,0),"Tahun "+period.slice(0,4)],["Pengeluaran aktual",monthly.reduce((n,v)=>n+v,0),"Tidak termasuk distribusi"],["Saldo aset",closed,"Akhir tahun"]])+annualOverview +
        panel("Distribusi dana",summaryCards([["Distribusi bulan ini",monthlyDist.reduce((n,x)=>n+x.amount,0),""],["Sudah transfer bulan ini",monthlyDist.filter(x=>x.transferred_on).reduce((n,x)=>n+x.amount,0),""],["Distribusi tahun ini",annualDist.reduce((n,x)=>n+x.allocated,0),""],["Sudah transfer tahun ini",annualDist.reduce((n,x)=>n+x.transferred,0),"Bukan pengeluaran"]]))+panel("Rekap arus dana tahunan",summaryCards([["Pendapatan aktual",annualIncome,""],["Pengeluaran aktual",annualExpense,""],["Setoran / pembelian aset",deposits,""],["Pencairan aset",withdrawals.reduce((n,t)=>n+t.amount,0),"Tidak dihitung sebagai pendapatan"],["Pengembalian piutang",annual.filter(t=>t.kind==="RECEIVABLE_PAYMENT").reduce((n,t)=>n+t.amount,0),"Tidak dihitung sebagai pendapatan"]]))+panel(
          "Tabungan dan investasi tahunan",
          rows(assetSummary, (x) => esc(x.name) + " · " + rp(x.amount)),
        ) +
        panel(
          "Realisasi tahunan",
          action("print-report","Cetak / Simpan PDF",()=>window.print())+action("csv", "Ekspor CSV (Excel)", () =>
            exportAnnual(period, annual, plans, assetSummary, annualDist),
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
      content = '<section class="panel editorial-hero soft"><small>Akun pribadi</small><h2>'+esc(profile.name)+'</h2><p>Preferensi aplikasi</p></section>' +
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
    if(id==="master")content='<section class="panel editorial-hero soft"><small>Pos anggaran</small><strong class="amount">'+cats.filter(c=>c.active&&!c.parent_id).length+' kategori</strong><p>Kelola pos dan subpos dinamis</p></section>'+content;
    if (ticket !== seq) return;
    const nav = routes.map(([k,n])=>menuLink(k,n,id)).join("");
    const bottom = [["dashboard","Beranda"],["planning","Rencana"],["mortgage","KPR"],["reports","Rekap"]].map(([k,n])=>menuLink(k,n,id)).join("");
    root.innerHTML =
      '<div class="shell"><nav><div class="brand">finplan.<small>PERSONAL FINANCE</small></div><small class="nav-label">MENU UTAMA</small>' +
      nav +
      '</nav><main class="content"><div class="dash module" data-module="' + id + '"><header><div><h1>' +
      (detailBankId ? "Detail Distribusi Dana" : id === "dashboard" ? "Ringkasan keuangan" : id === "reports" ? "Setahun bersama uangmu" : routes.find((x) => x[0] === id)[1]) +
      '</h1><p class="muted">'+(id === 'dashboard' ? 'Kelola rencana sebelum hari gajian.' : 'Kelola keuangan Anda.')+'</p></div><button type="button" class="period period-trigger" id="period" aria-label="Pilih periode">'+icon("calendar")+'<span>'+esc(new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(period+"-01T00:00:00Z")))+'</span>'+icon("chevron")+'</button></header>' +
      content +
      '</div></main><div class="menu-overlay" id="menu-overlay" hidden></div><div class="menu-sheet" id="menu-sheet" hidden><div class="menu-sheet-heading"><strong>Menu utama</strong><button id="menu-close" aria-label="Tutup menu">×</button></div>' + nav + '</div><div class="mobile-nav" aria-label="Navigasi utama">'+bottom+'<button id="menu-toggle" aria-controls="menu-sheet" aria-expanded="false" '+(!["dashboard","planning","mortgage","reports"].includes(id)?'aria-current="page"':'')+'>'+icon("menu")+'<span>Menu</span></button></div></div>';
    root.querySelectorAll(".mobile-nav a").forEach(a=>{if(a.getAttribute("href")==="#"+id)a.setAttribute("aria-current","page")});
    root.querySelector('[data-action="debt-tab-'+debtTab+'"]')?.setAttribute("aria-current","page");
    root.querySelector("#period").onclick = detailBankId ? ()=>{location.hash=detailFrom;} : pickPeriod;
    if(detailBankId){root.querySelector("#period").disabled=true;root.querySelector("#period").title="Ubah periode melalui halaman ringkasan";}
    const toggle=root.querySelector("#menu-toggle"),sheet=root.querySelector("#menu-sheet"),overlay=root.querySelector("#menu-overlay");
    const setMenu=open=>{sheet.hidden=overlay.hidden=!open;toggle.setAttribute("aria-expanded",String(open));};
    toggle.onclick=()=>setMenu(sheet.hidden);
    overlay.onclick=root.querySelector("#menu-close").onclick=()=>setMenu(false);
    sheet.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>setMenu(false)));
    root
      .querySelectorAll("[data-action]")
      .forEach((b) => (b.onclick = () => actions[b.dataset.action]()));
  } catch (e) {
    if (ticket !== seq) return;
    if (e.status === 401) {
      login();
      return;
    }
    if(e.status===503){root.innerHTML='<main class="maintenance"><div class="brand">finplan.<small>FINANCIAL PLANNING</small></div><section><small>SEDANG MAINTENANCE</small><h1>Kami segera kembali!</h1><p>Kami sedang meningkatkan layanan finplan.</p><p>Silakan coba kembali beberapa saat lagi.</p><button id="retry-maintenance">Coba lagi</button><small>Terima kasih sudah menunggu.</small></section><footer>ALBAB APPS · © '+new Date().getFullYear()+' Albab Apps. All rights reserved.</footer></main>';root.querySelector("#retry-maintenance").onclick=show;return;}
    root.textContent = "Gagal memuat data: " + e.message;
    const b = document.createElement("button");
    b.textContent = "Coba lagi";
    b.onclick = show;
    root.append(b);
  }
}
window.addEventListener("hashchange", e=>{if(location.hash.startsWith("#distribution/bank/")||e.oldURL.includes("#distribution/bank/"))window.scrollTo(0,0);show();});
window.addEventListener("finplan-refresh", show);
show();
