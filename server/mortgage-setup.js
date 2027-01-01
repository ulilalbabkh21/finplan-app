import {paymentCategoryAllowed} from '../public/assets/js/payment-category.js';
import {isCarryProtected,carryProtectedMessage} from './carry-protection.js';
export const HISTORICAL_KPR='Histori KPR · realisasi pembayaran tercatat';
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v&&Number(v.slice(0,4))>=1900;
const positive=v=>Number.isSafeInteger(v)&&v>0;
const dateToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function validateMortgageSetup(b,today=dateToday()){
 if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.trim().length>120||!validDate(b.start_date)||!positive(b.tenor)||b.tenor>600)return {error:'Nama, tanggal mulai, dan tenor tidak valid.'};
 if(Number(b.start_date.slice(0,4))*12+Number(b.start_date.slice(5,7))-1+b.tenor-1>9999*12+11)return {error:'Akhir tenor melebihi tahun yang didukung.'};
 const years=Math.ceil(b.tenor/12),ranges=b.ranges??[{start_year:1,end_year:years,monthly_amount:b.monthly_amount}];
 if(!Array.isArray(ranges)||!ranges.length||ranges.length>50||ranges.some((r,i)=>!r||!positive(r.start_year)||!positive(r.end_year)||r.end_year<r.start_year||r.start_year!==(i?ranges[i-1].end_year+1:1)||r.end_year>years||!positive(r.monthly_amount))||ranges.at(-1)?.end_year!==years)return {error:'Rentang cicilan wajib berurutan dari tahun 1 sampai akhir tenor.'};
 const amounts=Array.from({length:b.tenor},(_,i)=>ranges.find(r=>r.start_year<=Math.floor(i/12)+1&&r.end_year>=Math.floor(i/12)+1).monthly_amount);
 if(!Number.isSafeInteger(amounts.reduce((n,x)=>n+x,0)))return {error:'Total cicilan terlalu besar.'};
 const history=b.history??[];
 if(!Array.isArray(history)||history.length>b.tenor||history.some(x=>!x||!positive(x.installment_no)||x.installment_no>b.tenor||!positive(x.amount)||x.amount>amounts[x.installment_no-1]||!validDate(x.transaction_date)||x.transaction_date<b.start_date||x.transaction_date>today)||new Set(history.map(x=>x.installment_no)).size!==history.length)return {error:'Histori memiliki tanggal, nomor cicilan, atau nominal yang tidak valid / berulang.'};
 if(history.length&&(typeof b.category_id!=='string'||!b.category_id||b.history_verified!==true))return {error:'Pilih subkategori KPR dan konfirmasi histori pembayaran.'};
 if(b.request_id!==undefined&&(typeof b.request_id!=='string'||! /^[A-Za-z0-9_-]{16,128}$/.test(b.request_id)))return {error:'Token penyimpanan tidak valid.'};
 return {name:b.name.trim(),start:b.start_date,tenor:b.tenor,ranges,history,category:history.length?b.category_id:null};
}
export async function createMortgageSetup({db,uid,b,json}){
 const v=validateMortgageSetup(b);
 if(v.error)return json({error:v.error},400);
 const key=b.request_id?uid+':kpr:'+b.request_id:crypto.randomUUID();
 if(b.request_id&&await db.prepare("SELECT id FROM t_obligation WHERE user_id=? AND id=?").bind(uid,key).first())return json({error:'Pengaturan KPR ini sudah pernah disimpan. Muat ulang halaman sebelum mengulang.'},409);
 if(v.history.length){
  const c=await db.prepare("SELECT c.name FROM m_category c JOIN m_category p ON p.user_id=c.user_id AND p.id=c.parent_id WHERE c.user_id=? AND c.id=? AND c.kind='OBLIGATION' AND c.active=1 AND p.active=1").bind(uid,v.category).first();
  if(!c||!paymentCategoryAllowed(c.name,'KPR'))return json({error:'Subkategori KPR tidak aktif atau tidak sesuai.'},409);
 }
 const payload=JSON.stringify(v.history.map(x=>({...x,id:crypto.randomUUID(),token:crypto.randomUUID(),year:Number(x.transaction_date.slice(0,4)),month:Number(x.transaction_date.slice(5,7))})));
 const rangeData=JSON.stringify(v.ranges.slice(1).map(x=>({start_installment:(x.start_year-1)*12+1,monthly_amount:x.monthly_amount})));
 const stmts=[db.prepare("INSERT INTO t_obligation(id,user_id,kind,name,principal,start_date,installment_amount,tenor,opening_paid_installments,created_by,changed_by) VALUES (CASE WHEN NOT EXISTS(SELECT 1 FROM t_monthly_plan p JOIN json_each(?) j ON p.year=json_extract(j.value,'$.year') AND p.month=json_extract(j.value,'$.month') WHERE p.user_id=? AND p.status='CLOSED') AND (? IS NULL OR EXISTS(SELECT 1 FROM m_category c JOIN m_category p ON p.user_id=c.user_id AND p.id=c.parent_id WHERE c.user_id=? AND c.id=? AND c.kind='OBLIGATION' AND c.active=1 AND p.active=1)) THEN ? ELSE NULL END,?,'KPR',?,0,?,?,?,0,?,?)").bind(payload,uid,v.category,uid,v.category,key,uid,v.name,v.start,v.ranges[0].monthly_amount,v.tenor,uid,uid)];
 if(v.ranges.length>1)stmts.push(db.prepare("INSERT INTO t_mortgage_rate(id,user_id,obligation_id,start_installment,monthly_amount,created_by,changed_by) SELECT lower(hex(randomblob(16))),?,?,json_extract(value,'$.start_installment'),json_extract(value,'$.monthly_amount'),?,? FROM json_each(?)").bind(uid,key,uid,uid,rangeData));
 if(v.history.length){
  stmts.push(db.prepare("INSERT INTO t_monthly_plan(id,user_id,year,month,created_by,changed_by) SELECT lower(hex(randomblob(16))),?,json_extract(value,'$.year'),json_extract(value,'$.month'),?,? FROM json_each(?) GROUP BY json_extract(value,'$.year'),json_extract(value,'$.month') ON CONFLICT(user_id,year,month) DO NOTHING").bind(uid,uid,uid,payload));
  stmts.push(db.prepare("INSERT INTO t_monthly_plan_detail(id,user_id,plan_id,category_id,obligation_id,original_amount,planned_amount,notes,created_by,changed_by) SELECT lower(hex(randomblob(16))),?,p.id,?,?,SUM(json_extract(j.value,'$.amount')),SUM(json_extract(j.value,'$.amount')),?,?,? FROM json_each(?) j JOIN t_monthly_plan p ON p.user_id=? AND p.year=json_extract(j.value,'$.year') AND p.month=json_extract(j.value,'$.month') AND p.status!='CLOSED' GROUP BY p.id").bind(uid,v.category,key,HISTORICAL_KPR,uid,uid,payload,uid));
  stmts.push(db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,category_id,plan_detail_id,obligation_id,installment_no,idempotency_key,notes,created_by,changed_by) SELECT CASE WHEN d.id IS NOT NULL THEN json_extract(j.value,'$.id') ELSE NULL END,?,json_extract(j.value,'$.transaction_date'),'KPR_PAYMENT',json_extract(j.value,'$.amount'),?,d.id,?,json_extract(j.value,'$.installment_no'),json_extract(j.value,'$.token'),?,?,? FROM json_each(?) j LEFT JOIN t_monthly_plan p ON p.user_id=? AND p.year=json_extract(j.value,'$.year') AND p.month=json_extract(j.value,'$.month') AND p.status!='CLOSED' LEFT JOIN t_monthly_plan_detail d ON d.user_id=p.user_id AND d.plan_id=p.id AND d.obligation_id=? AND d.notes=?").bind(uid,v.category,key,HISTORICAL_KPR,uid,uid,payload,uid,key,HISTORICAL_KPR));
 }
 try{await db.batch(stmts);return json({id:key,history_count:v.history.length},201)}catch(e){return json({error:isCarryProtected(e)?carryProtectedMessage:'KPR tidak tersimpan. Periksa periode terkunci, subkategori, atau penyimpanan yang sudah dilakukan. Tidak ada data parsial.'},409)}
}
