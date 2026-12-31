import { mortgageModel,monthFor } from "./mortgage-view.js?v=20261130-reconcile-v2";
export const months=["Jan","Feb","Mar","Apr","Mei","Jun","Jul","Ags","Sep","Okt","Nov","Des"];
const sum=(xs,key="amount")=>xs.reduce((n,x)=>n+Number(x[key]||0),0);
const pct=(a,b)=>b>0?a/b*100:null;
const change=(a,b)=>b>0?(a-b)/b*100:null;
export function reportModel(data){
 const year=Number(data.period.slice(0,4)),period=data.period,periodOf=x=>x.year+"-"+String(x.month).padStart(2,"0"),selectedMonth=Number(period.slice(5));
 const periods=Array.from({length:24},(_,i)=>(year-1+Math.floor(i/12))+"-"+String(i%12+1).padStart(2,"0"));
 const accountMoves=new Map(),paid=new Map(),snapshots=new Map();
 const add=(map,key,n)=>map.set(key,(map.get(key)||0)+n);
 for(const x of data.moves.filter(x=>x.period==="OPEN"))add(accountMoves,x.account_id,x.delta);
 for(const x of data.payments.filter(x=>x.period==="OPEN"))add(paid,x.obligation_id+":"+x.installment_no,x.amount);
 const snapshot=p=>{
  const assets=data.accounts.filter(a=>!(a.effective_date||a.created_on)||(a.effective_date||a.created_on).slice(0,7)<=p).map(a=>({...a,balance:Number(a.opening_balance||0)+(accountMoves.get(a.id)||0)}));
  const liabilities=data.obligations.filter(o=>!(o.start_date||o.effective_date||o.created_on)||(o.start_date||o.effective_date||o.created_on).slice(0,7)<=p).map(o=>{
   if(o.kind==="KPR"){
    const payments=Array.from({length:o.tenor},(_,i)=>({obligation_id:o.id,installment_no:i+1,paid_amount:paid.get(o.id+":"+(i+1))||0}));
    const m=mortgageModel({rates:data.rates,payments},o,p);
    return {...o,remaining:m.remaining,paid:m.paid,total:m.total,finish:monthFor(o.start_date,o.tenor)};
   }
   const opening=Math.min(o.principal,(o.opening_paid_installments||0)*(o.installment_amount||0)),totalPaid=opening+(paid.get(o.id+":0")||0),remaining=Math.max(0,o.principal-totalPaid);
   const finish=o.tenor&&o.due_date?monthFor(o.due_date,o.tenor):null;
   return {...o,remaining,paid:Math.min(o.principal,totalPaid),total:o.principal,finish};
  });
  const receivables=liabilities.filter(o=>o.kind==="RECEIVABLE"),debts=liabilities.filter(o=>o.kind!=="RECEIVABLE");
  const asset=sum(assets,"balance"),debt=sum(debts,"remaining");
  return {period:p,asset,debt,net:asset-debt,assets,liabilities:debts,receivables};
 };
 const allTrend=[];
 if(data.scope==="ALL"){
  const earlier=new Set([...data.moves,...data.payments,...data.flows].map(x=>x.period).concat(data.plans.map(periodOf)).filter(p=>/^\d{4}-\d{2}$/.test(p)&&p<periods[0]));
  for(const p of [...earlier])earlier.add(p.slice(0,4)+"-12");
  for(const p of [...earlier].sort()){
   for(const x of data.moves.filter(x=>x.period===p))add(accountMoves,x.account_id,x.delta);
   for(const x of data.payments.filter(x=>x.period===p))add(paid,x.obligation_id+":"+x.installment_no,x.amount);
   if(p.endsWith("-12"))allTrend.push(snapshot(p));
  }
 }
 const initial=snapshot((year-2)+"-12");
 for(const p of periods){
  for(const x of data.moves.filter(x=>x.period===p))add(accountMoves,x.account_id,x.delta);
  for(const x of data.payments.filter(x=>x.period===p))add(paid,x.obligation_id+":"+x.installment_no,x.amount);
  snapshots.set(p,snapshot(p));
 }
 const totals=(ps,fs,ds,carry=0)=>{
  const plan=k=>sum(ps.filter(x=>x.kind===k)),actual=ks=>sum(fs.filter(x=>ks.includes(x.kind)));
  const income=plan("INCOME"),expense=plan("EXPENSE"),obligation=plan("OBLIGATION"),saving=plan("SAVING"),investment=plan("INVESTMENT"),allocated=expense+obligation+saving+investment;
  const deposits=actual(["SAVING_DEPOSIT","INVESTMENT_BUY","INVESTMENT_INSTALLMENT"]),withdrawals=fs.filter(x=>["SAVING_WITHDRAWAL","INVESTMENT_SELL"].includes(x.kind)),sold=fs.filter(x=>x.kind==="INVESTMENT_SELL");
  const actualIncome=actual(["INCOME"]),actualExpense=actual(["EXPENSE"]),actualDebt=actual(["KPR_PAYMENT","DEBT_PAYMENT","CREDIT_CARD_PAYMENT"]),receivable=actual(["RECEIVABLE_PAYMENT","RECEIVABLE_RECEIPT"]),withdrawal=sum(withdrawals);
  return {income,expense,obligation,saving,investment,allocated,carry,available:income+carry,remaining:income+carry-allocated,actualIncome,actualExpense,actualDebt,deposits,withdrawals:withdrawal,removedCost:sum(withdrawals,"cost"),gain:sum(sold)-sum(sold,"cost"),receivable,netFlow:actualIncome+withdrawal+receivable-actualExpense-actualDebt-deposits,allocatedBank:sum(ds),transferred:sum(ds,"transferred"),savingRatio:pct(saving+investment,income),debtRatio:pct(obligation,income)};
 };
 const by=(p)=>totals(data.plans.filter(x=>periodOf(x)===p),data.flows.filter(x=>x.period===p),data.dist.filter(x=>periodOf(x)===p),sum((data.carries||[]).filter(x=>periodOf(x)===p),"carry_amount"));
 const yearly=y=>totals(data.plans.filter(x=>x.year===y),data.flows.filter(x=>x.period.startsWith(y+"-")),data.dist.filter(x=>x.year===y),sum((data.carries||[]).filter(x=>x.year===y&&x.month===1),"carry_amount"));
 const monthly=periods.slice(12).map(p=>({...by(p),...snapshots.get(p)}));
 const prior=selectedMonth===1?(year-1)+"-12":year+"-"+String(selectedMonth-1).padStart(2,"0");
 const firstCarry=(data.carries||[]).slice().sort((a,b)=>a.year-b.year||a.month-b.month)[0]?.carry_amount||0;
 const all=totals(data.plans,data.flows,data.dist,firstCarry);
 const current=by(period),annual=yearly(year),previous=by(prior),previousYear=yearly(year-1),now=snapshots.get(period),before=snapshots.get(prior),close=snapshots.get(year+"-12"),open=snapshots.get((year-1)+"-12")||initial;
 const newOpening=sum(data.accounts.filter(a=>(a.effective_date||a.created_on||"").slice(0,4)===String(year)),"opening_balance");
 if(data.scope==="ALL"){const prevClose=snapshots.get((year-1)+"-12");if(prevClose)allTrend.push(prevClose);allTrend.push(now);}
 return {year,period,current,annual,all,allTrend,previous,previousYear,now,before,close,open,monthly,newOpening,recentMonths:periods.slice(12+selectedMonth-6,12+selectedMonth).map(p=>({...by(p),...snapshots.get(p)})),assetGrowth:change(now.asset,before.asset),debtReduction:before.debt>0?(before.debt-now.debt)/before.debt*100:null,incomeGrowth:change(current.income,previous.income),yearGrowth:change(annual.income,previousYear.income)};
}
export function makeWorkbook(sheets){
 const encoder=new TextEncoder(),enc=s=>encoder.encode(s),xml=s=>String(s??"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
 const head='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main",rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships",pkg="http://schemas.openxmlformats.org/package/2006/relationships";
 const files=[["[Content_Types].xml",head+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>'],["_rels/.rels",head+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],["xl/workbook.xml",head+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name.slice(0,31))+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>'],["xl/_rels/workbook.xml.rels",head+'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+'</Relationships>']];
 const col=n=>{let s="";for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
 sheets.forEach((s,i)=>files.push(["xl/worksheets/sheet"+(i+1)+".xml",head+'<worksheet xmlns="'+ns+'"><sheetData>'+s.rows.map((row,j)=>'<row r="'+(j+1)+'">'+row.map((v,k)=>typeof v==="number"&&Number.isFinite(v)?'<c r="'+col(k)+(j+1)+'"><v>'+v+'</v></c>':'<c r="'+col(k)+(j+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>').join("")+'</row>').join("")+'</sheetData></worksheet>']));
 const crc=b=>{let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const bytes=(size,entries)=>{const a=new Uint8Array(size),d=new DataView(a.buffer);for(const [o,n,v] of entries)n===2?d.setUint16(o,v,true):d.setUint32(o,v,true);return a;};
 const local=[],central=[];let offset=0,cs=0;
 for(const [name,content] of files){const n=enc(name),b=enc(content),c=crc(b),l=bytes(30,[[0,4,0x04034b50],[4,2,20],[6,2,2048],[14,4,c],[18,4,b.length],[22,4,b.length],[26,2,n.length]]),d=bytes(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[8,2,2048],[16,4,c],[20,4,b.length],[24,4,b.length],[28,2,n.length],[42,4,offset]]);local.push(l,n,b);central.push(d,n);offset+=l.length+n.length+b.length;cs+=d.length+n.length;}
 return new Blob([...local,...central,bytes(22,[[0,4,0x06054b50],[8,2,files.length],[10,2,files.length],[12,4,cs],[16,4,offset]])],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
