// Compute recommendations from recorded free funds, never from category order.
export function distributionNetting(banks, pool, instructions=[]){
 const incoming=new Map(),reserved=new Map();
 for(const i of instructions){incoming.set(i.target_account_id,(incoming.get(i.target_account_id)||0)+i.amount);reserved.set(i.account_id,(reserved.get(i.account_id)||0)+i.amount);}
 const rows=banks.map(b=>{
  const free=Math.max(0,(pool.get(b.id)||0)-(reserved.get(b.id)||0));
  const local=Math.min(b.pending,free),arriving=Math.min(b.pending-local,incoming.get(b.id)||0);
  return {...b,local,arriving,excess:Math.max(0,free-local),regular:Math.max(0,b.pending-local-arriving),suggested:0};
 });
 const sources=rows.filter(b=>b.excess>0).sort((a,b)=>b.excess-a.excess||a.id.localeCompare(b.id));
 // Prefer topping up already funded accounts, then the smallest unmet need.
 const targets=rows.filter(b=>b.regular>0&&b.active!==false).sort((a,b)=>Number(b.transferred>0)-Number(a.transferred>0)||a.regular-b.regular||a.id.localeCompare(b.id));
 const routes=[];
 for(const t of targets)for(const s of sources){
  if(s.id===t.id||!t.regular||!s.excess)continue;
  const amount=Math.min(t.regular,s.excess);
  routes.push({source:s.id,target:t.id,amount});s.excess-=amount;t.regular-=amount;t.suggested+=amount;
 }
 return {rows,routes,regular:rows.reduce((n,b)=>n+b.regular,0),local:rows.reduce((n,b)=>n+b.local,0)};
}

// Presentation only: split the allocated amount into mutually exclusive stages.
export function distributionSummary(allocated,sent,net){
 const confirmed=Number(sent),total=Number(allocated);
 const local=net.rows.reduce((sum,b)=>sum+b.local,0);
 const cross=net.rows.reduce((sum,b)=>sum+b.arriving+b.suggested,0);
 const regular=Number(net.regular);
 const difference=total-confirmed-local-cross-regular;
 const pct=value=>total>0?Math.max(0,Math.min(100,value/total*100)):0;
 return {confirmed,local,cross,regular,difference,confirmedPct:pct(confirmed),adjustmentPct:pct(local+cross),segments:[{key:"confirmed",amount:confirmed},{key:"local",amount:local},{key:"cross",amount:cross},{key:"regular",amount:regular}].map(s=>({...s,percent:pct(s.amount)}))};
}
