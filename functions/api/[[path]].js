import {createMortgageSetup,HISTORICAL_KPR} from '../../server/mortgage-setup.js';
import {resolvePaymentMethod} from '../../server/payment-method.js';
import {paymentCategoryAllowed} from '../../public/assets/js/payment-category.js';
import {distributionAdjustment} from '../../server/distribution-adjustment.js';
import {editPlanDistribution} from '../../server/plan-distribution-edit.js';
import {isCarryProtected,carryProtectedMessage} from '../../server/carry-protection.js';
import {paymentFingerprint} from '../../server/payment-fingerprint.js';
import { portfolios } from '../../server/portfolios.js';
import { masterUsage,deleteMaster } from '../../server/master-data.js';
import { assetAllocation } from '../../server/asset-allocation.js';
import { allocation } from '../../server/allocation.js';
import { debtPay } from '../../server/debt-pay.js';
import { assetDeposit } from '../../server/asset-deposit.js';
import { reportData } from '../../server/report-data.js';
import {readSystem,maintenanceResponse,settingsRoute} from '../../server/settings.js';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function onRequest({request,env,params}){
 if(!env.DB)return json({error:'Unavailable'},503);
 const route=Array.isArray(params.path)?params.path.join('/'):(params.path||''),url=new URL(request.url);
 try{
 if(route==='system-status'&&request.method==='GET'){const s=await readSystem(env.DB);return json({data:{enabled:!!s.maintenance_enabled,message:s.maintenance_message}});}
 const cookie=request.headers.get('Cookie')||'',token=cookie.match(/(?:^|;\s*)finplan_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];
 if(!token){const s=await readSystem(env.DB);return s.maintenance_enabled?maintenanceResponse(json,s):json({error:'Authentication required'},401);}
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
 const session=await env.DB.prepare("SELECT t.user_id,u.role,s.maintenance_enabled,s.maintenance_message,s.changed_on FROM s_auth_token t JOIN m_user u ON u.id=t.user_id CROSS JOIN s_system_setting s WHERE s.id=1 AND t.token_hash=? AND t.kind='SESSION' AND t.revoked_on IS NULL AND t.expires_on>CURRENT_TIMESTAMP AND u.status='ACTIVE' AND (?=0 OR u.email_verified_on IS NOT NULL)").bind(hash,env.REQUIRE_EMAIL_VERIFICATION==='true'?1:0).first();
 if(!session){const s=await readSystem(env.DB);return s.maintenance_enabled?maintenanceResponse(json,s):json({error:'Authentication required'},401);}
 if(session.maintenance_enabled&&session.role!=='ADMIN')return maintenanceResponse(json,session);
 const uid=session.user_id;
 const expectedUser=request.headers.get('X-FinPlan-User');
 if(expectedUser&&expectedUser!==uid)return json({code:'SESSION_CHANGED',error:'Akun pada browser telah berganti. Silakan masuk kembali.'},409);
 if(request.method!=='GET'){
 if(request.headers.get('Origin')!==url.origin)return json({error:'Invalid origin'},403);
 if(!['POST','PATCH','DELETE'].includes(request.method))return json({error:'Method not allowed'},405);
 }



 if(route==='settings'||route.startsWith('settings/'))return await settingsRoute({request,db:env.DB,uid,role:session.role,hash,route,json,system:{maintenance_enabled:session.maintenance_enabled,maintenance_message:session.maintenance_message,changed_on:session.changed_on}});
 if(request.method==='GET'&&/^master-usage\/(categories|accounts|portfolios)$/.test(route))return await masterUsage({db:env.DB,uid,resource:route.split('/')[1],json});
 if(/^portfolios(?:\/[^/]+)?$/.test(route))return await portfolios({request,env,uid,json,route});
 if(route==='report-data')return await reportData({request,env,uid,json});
 if(route==='asset-deposit')return await assetDeposit({request,env,uid,json});
 if(route==='asset-allocation')return await assetAllocation({request,env,uid,json});
 if(route==='mortgage-schedule'){
  if(request.method==='GET'){
   const selected=url.searchParams.get("period");if(selected&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(selected))return json({error:"Periode tidak valid"},400);
   const [mortgages,rates,payments,periodPayments,paymentRows]=await Promise.all([
    env.DB.prepare("SELECT id,name,start_date,tenor,installment_amount,opening_paid_installments,principal,status,created_on FROM t_obligation WHERE user_id=? AND kind='KPR' ORDER BY created_on,id").bind(uid).all(),
    env.DB.prepare("SELECT r.obligation_id,r.start_installment,r.monthly_amount,r.created_on FROM t_mortgage_rate r JOIN t_obligation o ON o.user_id=r.user_id AND o.id=r.obligation_id AND o.kind='KPR' WHERE r.user_id=? ORDER BY r.obligation_id,r.start_installment").bind(uid).all(),
    env.DB.prepare("SELECT t.obligation_id,t.installment_no,SUM(t.amount) AS paid_amount,MAX(t.transaction_date) AS last_payment_date FROM t_transaction t JOIN t_obligation o ON o.user_id=t.user_id AND o.id=t.obligation_id AND o.kind='KPR' WHERE t.user_id=? AND t.kind='KPR_PAYMENT' GROUP BY t.obligation_id,t.installment_no ORDER BY t.obligation_id,t.installment_no").bind(uid).all(),
    selected?env.DB.prepare("SELECT t.obligation_id,t.installment_no,SUM(t.amount) AS paid_amount,MAX(t.transaction_date) AS last_payment_date FROM t_transaction t JOIN t_obligation o ON o.user_id=t.user_id AND o.id=t.obligation_id AND o.kind='KPR' WHERE t.user_id=? AND t.kind='KPR_PAYMENT' AND t.transaction_date<=? GROUP BY t.obligation_id,t.installment_no ORDER BY t.obligation_id,t.installment_no").bind(uid,selected+"-31").all():Promise.resolve(null),
    env.DB.prepare("SELECT t.id,t.obligation_id,t.installment_no,t.amount,t.transaction_date FROM t_transaction t WHERE t.user_id=? AND t.kind='KPR_PAYMENT' AND t.from_account_id IS NULL AND t.to_account_id IS NULL AND t.split_id IS NULL AND t.related_transaction_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t.user_id AND printf('%04d-%02d',p.year,p.month)=substr(t.transaction_date,1,7) AND p.status='CLOSED') ORDER BY t.transaction_date,t.id").bind(uid).all()
   ]);
   return json({data:{mortgages:mortgages.results,rates:rates.results,payments:payments.results,periodPayments:periodPayments?.results??payments.results,paymentRows:paymentRows.results}});
  }
  if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
  const b=await request.json().catch(()=>null);
  return await createMortgageSetup({db:env.DB,uid,b,json});
 }

 if(route==='debt-pay'||route==='card-pay')return await debtPay({request,env,uid,json,card:route==='card-pay'});
 if(route==='mortgage-pay'){
  if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
  if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON diperlukan'},415);
  const b=await request.json().catch(()=>null);
  const date=b?.transaction_date,amount=b?.amount,inst=b?.installment_no,token=b?.idempotency_key;
  if(typeof b?.obligation_id!=='string'||typeof b?.category_id!=='string'||
   !Number.isSafeInteger(inst)||inst<1||!Number.isSafeInteger(amount)||amount<=0||
   typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
   new Date(date).toISOString().slice(0,10)!==date||typeof token!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(token))
   return json({error:'Nomor cicilan, nominal, tanggal, atau token tidak valid'},400);
  const db=env.DB,year=Number(date.slice(0,4)),month=Number(date.slice(5,7));
  if(b.account_id!=null&&typeof b.account_id!=='string')return json({error:'Rekening tujuan tidak valid'},400);
  const fingerprint=await paymentFingerprint(['KPR',b.obligation_id,b.category_id,b.account_id??null,inst,date,amount]);
  const existing=await db.prepare("SELECT id,request_fingerprint FROM t_transaction WHERE user_id=? AND idempotency_key=?").bind(uid,token).first();
  if(existing)return existing.request_fingerprint===fingerprint?json({id:existing.id,already_saved:true}):json({error:'Token pembayaran sudah digunakan'},409);
  const account=b.account_id?await db.prepare("SELECT id,account_number FROM m_account WHERE id=? AND user_id=? AND active=1 AND kind IN ('BANK','CASH','SAVING','INVESTMENT')").bind(b.account_id,uid).first():null;
  if(b.account_id&&!account)return json({error:'Rekening tujuan tidak aktif atau tidak ditemukan'},409);
  const o=await db.prepare("SELECT id,kind,status,start_date,tenor,opening_paid_installments,installment_amount FROM t_obligation WHERE user_id=? AND id=?").bind(uid,b.obligation_id).first();
  if(!o||o.kind!=='KPR'||o.status!=='ACTIVE'||!o.start_date||date<o.start_date||inst<=o.opening_paid_installments||inst>o.tenor)return json({error:'KPR atau nomor cicilan tidak valid'},409);
  const category=await db.prepare("SELECT id,name FROM m_category WHERE user_id=? AND id=? AND kind='OBLIGATION' AND active=1").bind(uid,b.category_id).first();
  if(!category||!paymentCategoryAllowed(category.name,'KPR'))return json({error:'Pilih subkategori kewajiban KPR yang aktif di Master Kategori'},409);
  const plan=await db.prepare("SELECT id,status FROM t_monthly_plan WHERE user_id=? AND year=? AND month=?").bind(uid,year,month).first();
  if(plan?.status==='CLOSED')return json({error:'Rencana Bulanan periode pembayaran sudah ditutup'},409);
  const oldDetail=plan?await db.prepare("SELECT id,category_id,obligation_id FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND COALESCE(notes,'')<>'Histori KPR · realisasi pembayaran tercatat' AND (obligation_id=? OR (obligation_id IS NULL AND category_id=? AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=t_monthly_plan_detail.user_id AND t.plan_detail_id=t_monthly_plan_detail.id))) ORDER BY CASE WHEN obligation_id=? THEN 0 ELSE 1 END LIMIT 1").bind(uid,plan.id,o.id,b.category_id,o.id).first():null;
  if(oldDetail&&account){
   const linked=await db.prepare("SELECT DISTINCT account_id FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=?").bind(uid,oldDetail.id).all();
   if(linked.results.some(a=>a.account_id!==account.id))return json({error:'Pos KPR bulan ini sudah memiliki distribusi ke rekening berbeda. Ubah dahulu di Distribusi Dana.'},409);
  }
  if(oldDetail&&oldDetail.category_id!==b.category_id)return json({error:'Pos KPR bulan tersebut sudah terhubung ke subkategori lain; gunakan subkategori yang sama'},409);
  const rate=await db.prepare("SELECT monthly_amount FROM t_mortgage_rate WHERE user_id=? AND obligation_id=? AND start_installment<=? ORDER BY start_installment DESC LIMIT 1").bind(uid,o.id,inst).first();
  const due=rate?.monthly_amount??o.installment_amount;
  const already=await db.prepare("SELECT COALESCE(SUM(amount),0) AS n FROM t_transaction WHERE user_id=? AND obligation_id=? AND kind='KPR_PAYMENT' AND installment_no=?").bind(uid,o.id,inst).first();
  if(amount>due-already.n)return json({error:'Nominal pembayaran melebihi sisa cicilan ke-'+inst},409);
  const historical=await db.prepare("SELECT COALESCE(SUM(t.amount),0) AS n FROM t_transaction t JOIN t_monthly_plan_detail d ON d.user_id=t.user_id AND d.id=t.plan_detail_id WHERE t.user_id=? AND t.obligation_id=? AND t.kind='KPR_PAYMENT' AND t.installment_no=? AND d.notes=?").bind(uid,o.id,inst,HISTORICAL_KPR).first();
  const budgetDue=Math.max(amount,due-historical.n);
  const planId=plan?.id??crypto.randomUUID(),detailId=oldDetail?.id??crypto.randomUUID(),transactionId=crypto.randomUUID();
  const statements=[];
  const planGuard="NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=? AND p.year=? AND p.month=? AND p.status='CLOSED')";
  statements.push(db.prepare("INSERT INTO t_monthly_plan(id,user_id,year,month,created_by,changed_by) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,year,month) DO NOTHING").bind(planId,uid,year,month,uid,uid));
  // Claim an unused legacy generic budget, retaining its bank allocation.
  if(oldDetail&&oldDetail.obligation_id===null)statements.push(db.prepare("UPDATE t_monthly_plan_detail SET obligation_id=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND obligation_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=t_monthly_plan_detail.user_id AND t.plan_detail_id=t_monthly_plan_detail.id) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE d.user_id=t_monthly_plan_detail.user_id AND d.plan_id=t_monthly_plan_detail.plan_id AND d.obligation_id=? AND COALESCE(d.notes,'')<>'Histori KPR · realisasi pembayaran tercatat')").bind(o.id,uid,uid,oldDetail.id,o.id));
  // Protect against two simultaneous first-time payments using the same month/obligation.
  statements.push(db.prepare("INSERT INTO t_monthly_plan_detail(id,user_id,plan_id,category_id,obligation_id,original_amount,planned_amount,notes,created_by,changed_by) SELECT ?,?,p.id,?,?,?,?,?,?,? FROM t_monthly_plan p WHERE p.user_id=? AND p.year=? AND p.month=? AND p.status!='CLOSED' AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE d.user_id=p.user_id AND d.plan_id=p.id AND d.obligation_id=? AND COALESCE(d.notes,'')<>'Histori KPR · realisasi pembayaran tercatat') ON CONFLICT DO NOTHING")
    .bind(detailId,uid,b.category_id,o.id,budgetDue,budgetDue,'Cicilan KPR · otomatis dari pembayaran',uid,uid,uid,year,month,o.id));
  // Existing budget may be lower than the newly confirmed payment, but never lower than its committed distributions.
  statements.push(db.prepare("UPDATE t_monthly_plan_detail SET planned_amount=MAX(planned_amount,?,COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=t_monthly_plan_detail.user_id AND t.plan_detail_id=t_monthly_plan_detail.id),0)+?),changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND obligation_id=? AND plan_id=(SELECT id FROM t_monthly_plan WHERE user_id=? AND year=? AND month=? AND status!='CLOSED') AND category_id=? AND COALESCE(notes,'')<>'Histori KPR · realisasi pembayaran tercatat'")
   .bind(budgetDue,amount,uid,uid,o.id,uid,year,month,b.category_id));
  const guard="EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=? AND o.id=? AND o.kind='KPR' AND o.status='ACTIVE' AND o.start_date<=? AND o.opening_paid_installments<? AND o.tenor>=? AND ?>0 AND ?<=COALESCE((SELECT r.monthly_amount FROM t_mortgage_rate r WHERE r.user_id=o.user_id AND r.obligation_id=o.id AND r.start_installment<=? ORDER BY r.start_installment DESC LIMIT 1),o.installment_amount)-COALESCE((SELECT SUM(z.amount) FROM t_transaction z WHERE z.user_id=o.user_id AND z.obligation_id=o.id AND z.kind='KPR_PAYMENT' AND z.installment_no=?),0)) AND "+planGuard+" AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND d.obligation_id=? AND d.category_id=? AND COALESCE(d.notes,'')<>'Histori KPR · realisasi pembayaran tercatat' AND p.year=? AND p.month=? AND p.status!='CLOSED' AND d.planned_amount>=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id),0)+?) AND NOT EXISTS(SELECT 1 FROM t_transaction WHERE user_id=? AND idempotency_key=?) AND (? IS NULL OR (EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=? AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND NOT EXISTS(SELECT 1 FROM t_fund_distribution f JOIN t_monthly_plan_detail d ON d.user_id=f.user_id AND d.id=f.plan_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE f.user_id=? AND d.obligation_id=? AND p.year=? AND p.month=? AND f.account_id<>?)))";
  // A failed guard yields NULL id: NOT NULL aborts the batch, so no orphan plan/detail or duplicate payment remains.
  statements.push(db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,category_id,plan_detail_id,obligation_id,installment_no,idempotency_key,notes,created_by,changed_by,request_fingerprint) SELECT CASE WHEN "+guard+" THEN ? ELSE NULL END,?,?,'KPR_PAYMENT',?,?,(SELECT d.id FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND d.obligation_id=? AND COALESCE(d.notes,'')<>'Histori KPR · realisasi pembayaran tercatat' AND p.year=? AND p.month=? LIMIT 1),?,?,?,'Pembayaran KPR dari menu KPR',?,?,?")
   .bind(uid,o.id,date,inst,inst,amount,amount,inst,inst,uid,year,month,uid,o.id,b.category_id,year,month,amount,uid,token,account?.id??null,uid,account?.id??null,uid,o.id,year,month,account?.id??null,
    transactionId,uid,date,amount,b.category_id,uid,o.id,year,month,o.id,inst,token,uid,uid,fingerprint));
  if(account){
   // Add only the missing amount; confirmed transfers stay unchanged.
   statements.push(db.prepare("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) SELECT ?,d.user_id,d.id,?,MAX(?,COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id),0))-COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id),0),?,? FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=d.user_id WHERE d.user_id=? AND d.obligation_id=? AND d.category_id=? AND COALESCE(d.notes,'')<>'Histori KPR · realisasi pembayaran tercatat' AND p.year=? AND p.month=? AND p.status!='CLOSED' AND MAX(?,COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id),0))>COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id),0) ON CONFLICT(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL DO UPDATE SET amount=t_fund_distribution.amount+excluded.amount,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP")
    .bind(crypto.randomUUID(),account.id,budgetDue,uid,uid,uid,o.id,b.category_id,year,month,budgetDue));
  }
  try{await db.batch(statements)}catch(e){return json({error:isCarryProtected(e)?carryProtectedMessage:'Pembayaran tidak tersimpan. Periksa rekening tujuan, saldo cicilan, subkategori, dan status periode; tidak ada perubahan parsial.'},409)}
  return json({id:transactionId,period:date.slice(0,7),plan_id:planId,account_id:account?.id??null},201);
 }
 if(route==='mortgage-history'){
  if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
  const b=await request.json().catch(()=>null);
  if(typeof b?.obligation_id!=='string'||!Array.isArray(b.rows)||b.rows.length<1||b.rows.length>24||
     b.rows.some(x=>!Number.isSafeInteger(x.installment_no)||x.installment_no<1||
       !Number.isSafeInteger(x.amount)||x.amount<=0||
       typeof x.transaction_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.transaction_date)||
       !Number.isFinite(Date.parse(x.transaction_date))||new Date(x.transaction_date).toISOString().slice(0,10)!==x.transaction_date)||
     new Set(b.rows.map(x=>x.installment_no)).size!==b.rows.length)
    return json({error:'Data histori tidak valid. Maksimal 24 cicilan per penyimpanan tanpa nomor berulang.'},400);
  const m=await env.DB.prepare("SELECT id,start_date,tenor,installment_amount,opening_paid_installments,status FROM t_obligation WHERE user_id=? AND id=? AND kind='KPR'").bind(uid,b.obligation_id).first();
  if(!m||m.status!=='ACTIVE'||!m.start_date)return json({error:'KPR tidak aktif atau tanggal mulai belum diatur'},409);
  const rateResult=await env.DB.prepare("SELECT start_installment,monthly_amount FROM t_mortgage_rate WHERE user_id=? AND obligation_id=? ORDER BY start_installment").bind(uid,m.id).all();
  const rates=rateResult.results,all=[];
  const existingRows=await env.DB.prepare("SELECT installment_no FROM t_transaction WHERE user_id=? AND obligation_id=? AND kind='KPR_PAYMENT' AND installment_no IN (SELECT value FROM json_each(?))").bind(uid,m.id,JSON.stringify(b.rows.map(x=>x.installment_no))).all();
  const closedRows=await env.DB.prepare("SELECT year,month FROM t_monthly_plan WHERE user_id=? AND status='CLOSED' AND EXISTS(SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.year')=year AND json_extract(j.value,'$.month')=month)").bind(uid,JSON.stringify(b.rows.map(x=>({year:Number(x.transaction_date.slice(0,4)),month:Number(x.transaction_date.slice(5,7))})))).all();
  const existingSet=new Set(existingRows.results.map(x=>x.installment_no)),closedSet=new Set(closedRows.results.map(x=>x.year+'-'+String(x.month).padStart(2,'0')));
  for(const row of b.rows){
   if(row.installment_no>m.tenor||row.installment_no<=m.opening_paid_installments||row.transaction_date<m.start_date||row.transaction_date>new Date().toISOString().slice(0,10))
    return json({error:'Nomor angsuran atau tanggal pembayaran di luar histori yang valid'},400);
   const applicable=rates.filter(x=>x.start_installment<=row.installment_no).at(-1);
   const due=applicable?.monthly_amount??m.installment_amount;
   if(row.amount>due)return json({error:'Pembayaran histori melebihi nominal cicilan ke-'+row.installment_no},409);
   if(existingSet.has(row.installment_no))return json({error:'Cicilan ke-'+row.installment_no+' sudah memiliki pembayaran; histori tidak boleh digandakan'},409);
   if(closedSet.has(row.transaction_date.slice(0,7)))return json({error:'Periode '+row.transaction_date.slice(0,7)+' sudah ditutup, histori tidak boleh dimasukkan'},409);
   all.push({...row,due});
  }
  // A single INSERT statement is atomic; any invalid row aborts the entire import.
  const payload=JSON.stringify(all.map(x=>({...x,id:crypto.randomUUID(),token:crypto.randomUUID().replace(/-/g,''),year:Number(x.transaction_date.slice(0,4)),month:Number(x.transaction_date.slice(5,7))})));
  const sql="WITH input AS (SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.token') AS token,json_extract(value,'$.installment_no') AS inst,json_extract(value,'$.transaction_date') AS dt,json_extract(value,'$.amount') AS amt,json_extract(value,'$.due') AS due,json_extract(value,'$.year') AS yr,json_extract(value,'$.month') AS mo FROM json_each(?)), eligible AS MATERIALIZED (SELECT i.*,EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=? AND o.id=? AND o.status='ACTIVE' AND o.kind='KPR' AND o.start_date<=i.dt AND o.opening_paid_installments<i.inst AND o.tenor>=i.inst AND i.due=COALESCE((SELECT monthly_amount FROM t_mortgage_rate WHERE user_id=o.user_id AND obligation_id=o.id AND start_installment<=i.inst ORDER BY start_installment DESC LIMIT 1),o.installment_amount)) AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=? AND t.obligation_id=? AND t.kind='KPR_PAYMENT' AND t.installment_no=i.inst) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=? AND p.year=i.yr AND p.month=i.mo AND p.status='CLOSED') AS valid FROM input i) INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,obligation_id,installment_no,idempotency_key,created_by,changed_by) SELECT CASE WHEN valid THEN id ELSE NULL END,?,dt,'KPR_PAYMENT',amt,?,inst,token,?,? FROM eligible";
  try{
   const result=await env.DB.prepare(sql).bind(payload,uid,m.id,uid,m.id,uid,uid,m.id,uid,uid).run();
   return result.meta.changes===all.length?json({ok:true,inserted:all.length},201):json({error:'Terdapat perubahan data bersamaan; periksa histori sebelum mencoba lagi'},409);
  }catch(e){return json({error:isCarryProtected(e)?carryProtectedMessage:'Gagal menyimpan histori. Tidak ada data parsial yang disimpan.'},409)}
 }
 if(route==='mortgage-rate-years'){
  if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
  const b=await request.json().catch(()=>null);
  if(typeof b?.obligation_id!=='string'||!Array.isArray(b.ranges)||b.ranges.length<1||b.ranges.length>50||
     b.ranges.some(r=>!Number.isSafeInteger(r.start_year)||r.start_year<1||!Number.isSafeInteger(r.end_year)||r.end_year<r.start_year||!Number.isSafeInteger(r.monthly_amount)||r.monthly_amount<=0))
   return json({error:'Rentang tahun dan nominal cicilan tidak valid'},400);
  const mortgage=await env.DB.prepare("SELECT id,tenor,opening_paid_installments,installment_amount FROM t_obligation WHERE user_id=? AND id=? AND kind='KPR' AND status='ACTIVE'").bind(uid,b.obligation_id).first();
  if(!mortgage)return json({error:'KPR tidak ditemukan atau tidak aktif'},404);
  const ordered=[...b.ranges].sort((a,z)=>a.start_year-z.start_year);
  if(ordered[0].start_year!==1||ordered[0].monthly_amount!==mortgage.installment_amount||
     ordered.some((r,i)=>r.start_year!==(i===0?1:ordered[i-1].end_year+1)||r.start_year*12-11>mortgage.tenor||
       r.end_year*12-11>mortgage.tenor+11)||ordered[ordered.length-1].end_year!==Math.ceil(mortgage.tenor/12))
   return json({error:'Rentang tahun harus berurutan dari tahun 1 hingga akhir tenor, tanpa tumpang tindih. Nominal tahun pertama mengikuti cicilan awal.'},400);
  const hasPaid=await env.DB.prepare("SELECT 1 AS found FROM t_transaction WHERE user_id=? AND obligation_id=? AND kind='KPR_PAYMENT' LIMIT 1").bind(uid,mortgage.id).first();
  if(hasPaid||mortgage.opening_paid_installments>0)return json({error:'Jadwal penuh tidak dapat diubah setelah pembayaran atau histori awal tercatat. Gunakan perubahan cicilan berikutnya.'},409);
  const base="SELECT 1 FROM t_obligation o WHERE o.user_id=? AND o.id=? AND o.kind='KPR' AND o.status='ACTIVE' AND o.opening_paid_installments=0 AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=o.user_id AND t.obligation_id=o.id AND t.kind='KPR_PAYMENT')";
  const guard=[uid,mortgage.id];
  const statements=[env.DB.prepare("DELETE FROM t_mortgage_rate WHERE user_id=? AND obligation_id=? AND EXISTS("+base+")").bind(uid,mortgage.id,...guard)];
  for(const r of ordered.slice(1))statements.push(env.DB.prepare("INSERT INTO t_mortgage_rate(id,user_id,obligation_id,start_installment,monthly_amount,created_by,changed_by) SELECT ?,?,?,?,?,?,? WHERE EXISTS("+base+")").bind(crypto.randomUUID(),uid,mortgage.id,(r.start_year-1)*12+1,r.monthly_amount,uid,uid,...guard));
  try{await env.DB.batch(statements)}catch{return json({error:'Gagal menyimpan jadwal; tidak ada perubahan diterapkan'},409)}
  return json({ok:true,years:ordered.length});
 }
 if(route==='mortgage-rates'){
  if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
  const b=await request.json().catch(()=>null);
  if(typeof b?.obligation_id!=='string'||!Number.isSafeInteger(b.start_installment)||b.start_installment<2||
   !Number.isSafeInteger(b.monthly_amount)||b.monthly_amount<=0)return json({error:'Data perubahan cicilan tidak valid'},400);
  const sql="INSERT INTO t_mortgage_rate(id,user_id,obligation_id,start_installment,monthly_amount,created_by,changed_by) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM t_obligation o WHERE o.id=? AND o.user_id=? AND o.kind='KPR' AND o.status='ACTIVE' AND ?<=o.tenor AND ?>o.opening_paid_installments AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=o.user_id AND t.obligation_id=o.id AND t.kind='KPR_PAYMENT' AND t.installment_no>=?)) ON CONFLICT(user_id,obligation_id,start_installment) DO NOTHING";
  const id=crypto.randomUUID();
  const result=await env.DB.prepare(sql).bind(id,uid,b.obligation_id,b.start_installment,b.monthly_amount,uid,uid,b.obligation_id,uid,b.start_installment,b.start_installment,b.start_installment).run();
  return result.meta.changes?json({id},201):json({error:'Periode cicilan sudah tercatat, sudah dibayar, atau KPR tidak ditemukan'},409);
 }
 if(route==='distribution-defaults'){
 const db=env.DB;
 if(request.method==='GET'){const x=await db.prepare('SELECT category_id,account_id FROM m_distribution_default WHERE user_id=?').bind(uid).all();return json({data:x.results});}
 const raw=await request.text();if(raw.length>16000)return json({error:'Payload terlalu besar'},413);let b;try{b=JSON.parse(raw)}catch{return json({error:'JSON tidak valid'},400);}
 if(request.method!=='POST'||typeof b?.category_id!=='string')return json({error:'Data tidak valid'},400);
 if(b.account_id!=null&&typeof b.account_id!=='string')return json({error:'Rekening tidak valid'},400);
 if(!b.account_id){await db.prepare('DELETE FROM m_distribution_default WHERE user_id=? AND category_id=?').bind(uid,b.category_id).run();return json({ok:true});}
 const x=await db.prepare("INSERT INTO m_distribution_default(user_id,category_id,account_id,created_by,changed_by) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM m_category WHERE user_id=? AND id=? AND active=1 AND kind!='INCOME') AND EXISTS(SELECT 1 FROM m_account WHERE user_id=? AND id=? AND active=1 AND kind IN ('BANK','CASH','SAVING','INVESTMENT')) ON CONFLICT(user_id,category_id) DO UPDATE SET account_id=excluded.account_id,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP").bind(uid,b.category_id,b.account_id,uid,uid,uid,b.category_id,uid,b.account_id).run();
 return x.meta.changes?json({ok:true}):json({error:'Kategori atau rekening tidak aktif'},409);
 }
 if(route==='distribution-adjustments'){
 const period=url.searchParams.get('period');
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||''))return json({error:'Periode tidak valid'},400);
 const [year,month]=period.split('-').map(Number);
 return await distributionAdjustment({db:env.DB,uid,request,year,month,json});
 }
 if(route==='distribution-audit'){
  if(request.method!=='GET')return json({error:'Metode tidak tersedia'},405);
  const period=url.searchParams.get('period');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||''))return json({error:'Periode tidak valid'},400);
  const [year,month]=period.split('-').map(Number);
  const result=await env.DB.prepare("SELECT a.id,a.distribution_id,a.account_id,a.amount,a.event,a.previous_transferred_on,a.transferred_on,a.created_on,d.id AS plan_detail_id FROM t_fund_transfer_audit a LEFT JOIN t_fund_distribution f ON f.id=a.distribution_id AND f.user_id=a.user_id JOIN t_monthly_plan_detail d ON d.id=COALESCE(f.plan_detail_id,(SELECT j.plan_detail_id FROM t_distribution_adjustment j WHERE j.user_id=a.user_id AND j.distribution_id=a.distribution_id LIMIT 1)) AND d.user_id=a.user_id JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=d.user_id WHERE a.user_id=? AND p.year=? AND p.month=? ORDER BY a.created_on DESC,a.id DESC").bind(uid,year,month).all();
  return json({data:result.results});
 }
 if(route==='distributions'||route.startsWith('distributions/')){
 const db=env.DB,period=url.searchParams.get('period'),id=route.split('/')[1];
 if(route.split('/').length>2||request.method==='GET'&&id)return json({error:'Endpoint tidak ditemukan'},404);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||''))return json({error:'Periode tidak valid'},400);
 const [year,month]=period.split('-').map(Number);
 const scope="SELECT d.id,d.planned_amount,c.id AS category_id,c.parent_id FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=d.user_id JOIN m_category c ON c.id=d.category_id AND c.user_id=d.user_id WHERE d.user_id=? AND p.year=? AND p.month=? AND c.kind!='INCOME' AND NOT (COALESCE(d.notes,'')='Histori KPR · realisasi pembayaran tercatat' AND EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=d.user_id AND o.id=d.obligation_id AND o.kind='KPR'))";
 if(request.method==='GET'){const result=await db.prepare("SELECT f.id,f.user_id,f.plan_detail_id,f.account_id,f.amount,f.transferred_on,f.created_on,f.created_by,f.changed_on,f.changed_by,a.name AS account_name,a.account_number,EXISTS(SELECT 1 FROM t_distribution_adjustment j WHERE j.user_id=f.user_id AND j.distribution_id=f.id) AS adjusted FROM t_fund_distribution f JOIN m_account a ON a.id=f.account_id AND a.user_id=f.user_id WHERE f.user_id=? AND f.plan_detail_id IN (SELECT id FROM ("+scope+")) ORDER BY f.created_on,f.id").bind(uid,uid,year,month).all();return json({data:result.results});}
 const open=" AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=d.user_id WHERE d.id=t_fund_distribution.plan_detail_id AND d.user_id=t_fund_distribution.user_id AND p.status!='CLOSED')";
 if(request.method==='DELETE'&&id){const x=await db.prepare("DELETE FROM t_fund_distribution WHERE user_id=? AND id=? AND transferred_on IS NULL AND plan_detail_id IN (SELECT id FROM ("+scope+"))"+open).bind(uid,id,uid,year,month).run();return x.meta.changes?json({ok:true}):json({error:'Distribusi terkunci'},409);}
 const raw=await request.text();if(raw.length>16000)return json({error:'Payload terlalu besar'},413);let b;try{b=JSON.parse(raw)}catch{return json({error:'JSON tidak valid'},400);}
 if(request.method==='POST'&&id==='defaults'){
 const sql="WITH eligible AS MATERIALIZED (SELECT s.id,s.planned_amount-COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=? AND f.plan_detail_id=s.id),0) AS remaining,COALESCE(a.id,pa.id) AS account_id FROM ("+scope+") s JOIN t_monthly_plan_detail d ON d.id=s.id AND d.user_id=? JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=d.user_id AND p.status!='CLOSED' LEFT JOIN m_distribution_default md ON md.user_id=d.user_id AND md.category_id=s.category_id LEFT JOIN m_account a ON a.user_id=d.user_id AND a.id=md.account_id AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT') LEFT JOIN m_distribution_default pd ON pd.user_id=d.user_id AND pd.category_id=s.parent_id LEFT JOIN m_account pa ON pa.user_id=d.user_id AND pa.id=pd.account_id AND pa.active=1 AND pa.kind IN ('BANK','CASH','SAVING','INVESTMENT')) INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) SELECT lower(hex(randomblob(16))),?,id,account_id,remaining,?,? FROM eligible WHERE remaining>0 AND account_id IS NOT NULL ON CONFLICT(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL DO UPDATE SET amount=t_fund_distribution.amount+excluded.amount,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP";
 const r=await db.prepare(sql).bind(uid,uid,year,month,uid,uid,uid,uid).run();
 return r.meta.changes?json({ok:true,count:r.meta.changes}):json({error:'Tidak ada sisa anggaran dengan rekening default aktif'},409);
 }
 if(request.method==='PATCH'&&id==='bank'&&typeof b?.account_id==='string'&&Number.isSafeInteger(b.expected_amount)&&b.expected_amount>0){
 const eligible="user_id=? AND account_id=? AND transferred_on IS NULL AND plan_detail_id IN (SELECT id FROM ("+scope+"))"+open;
 const x=await db.prepare("WITH pending AS MATERIALIZED (SELECT id,amount FROM t_fund_distribution WHERE "+eligible+") UPDATE t_fund_distribution SET transferred_on=strftime('%Y-%m-%d %H:%M:%f','now'),changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE id IN (SELECT id FROM pending) AND ?=(SELECT COALESCE(SUM(amount),0) FROM pending)").bind(uid,b.account_id,uid,year,month,uid,b.expected_amount).run();
 return x.meta.changes?json({ok:true}):json({error:'Nominal berubah atau periode terkunci. Refresh dahulu.'},409);
 }
 if(request.method==='PATCH'&&id&&id!=='bank'&&id!=='defaults'&&b?.cancel_transfer===true){
  if(typeof b.expected_transferred_on!=='string'||b.expected_transferred_on.length>40||!b.expected_transferred_on.trim())return json({error:'Tanggal konfirmasi tidak valid'},400);
  const sql="UPDATE t_fund_distribution SET transferred_on=NULL,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE user_id=? AND id=? AND transferred_on=? AND plan_detail_id IN (SELECT id FROM ("+scope+"))"+open+" AND NOT EXISTS(SELECT 1 FROM t_fund_distribution z WHERE z.user_id=t_fund_distribution.user_id AND z.plan_detail_id=t_fund_distribution.plan_detail_id AND z.account_id=t_fund_distribution.account_id AND z.transferred_on IS NULL AND z.id<>t_fund_distribution.id) AND NOT EXISTS(SELECT 1 FROM t_distribution_adjustment j WHERE j.user_id=t_fund_distribution.user_id AND j.distribution_id=t_fund_distribution.id)";
  const x=await db.prepare(sql).bind(uid,uid,id,b.expected_transferred_on,uid,year,month).run();
  return x.meta.changes?json({ok:true}):json({error:'Transfer sudah berubah, ada alokasi belum transfer ke rekening yang sama, atau periode terkunci. Periksa rincian terlebih dahulu.'},409);
 }
 if(request.method==='PATCH'&&id&&b?.confirm===true)return json({error:'Konfirmasi transfer hanya per rekening'},400);
 if(request.method==='PATCH'&&id&&id!=='bank'){
 if(typeof b?.account_id!=='string'||!Number.isSafeInteger(b.amount)||b.amount<=0||typeof b.expected_account_id!=='string'||!Number.isSafeInteger(b.expected_amount)||b.expected_amount<=0)return json({error:'Nominal atau rekening tidak valid'},400);
 const sql="UPDATE t_fund_distribution SET account_id=?,amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND account_id=? AND amount=? AND transferred_on IS NULL AND plan_detail_id IN (SELECT id FROM ("+scope+"))"+open+" AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=t_fund_distribution.user_id AND a.id=? AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND NOT EXISTS(SELECT 1 FROM t_fund_distribution z WHERE z.user_id=t_fund_distribution.user_id AND z.plan_detail_id=t_fund_distribution.plan_detail_id AND z.account_id=? AND z.transferred_on IS NULL AND z.id<>t_fund_distribution.id) AND ?<=(SELECT d.planned_amount-COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id AND f.id<>t_fund_distribution.id),0) FROM t_monthly_plan_detail d WHERE d.user_id=t_fund_distribution.user_id AND d.id=t_fund_distribution.plan_detail_id)";
 const r=await db.prepare(sql).bind(b.account_id,b.amount,uid,uid,id,b.expected_account_id,b.expected_amount,uid,year,month,b.account_id,b.account_id,b.amount).run();
 return r.meta.changes?json({ok:true}):json({error:'Sisa anggaran tidak cukup, rekening tidak aktif, atau data berubah / terkunci'},409);
 }
 if(request.method!=='POST'||id||typeof b?.account_id!=='string'||(b.amount!=null&&(!Number.isSafeInteger(b.amount)||b.amount<=0))||(typeof b.detail_id!=='string'&&typeof b.category_id!=='string')||(b.detail_id!=null&&b.category_id!=null))return json({error:'Distribusi tidak valid'},400);
 const filter=b.detail_id?'s.id=?':'(s.category_id=? OR s.parent_id=?)',args=b.detail_id?[b.detail_id]:[b.category_id,b.category_id];
 if(!b.detail_id&&b.amount!=null)return json({error:'Distribusi kategori menggunakan seluruh sisa'},400);
 const remaining="s.planned_amount-COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=? AND f.plan_detail_id=s.id),0)";
 const sql="INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) SELECT lower(hex(randomblob(16))),?,s.id,?,COALESCE(?,("+remaining+")),?,? FROM ("+scope+") s WHERE "+filter+" AND ("+remaining+")>=COALESCE(?,1) AND EXISTS(SELECT 1 FROM m_account WHERE user_id=? AND id=? AND active=1 AND kind IN ('BANK','CASH','SAVING','INVESTMENT')) AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=d.user_id WHERE d.id=s.id AND d.user_id=? AND p.status!='CLOSED') ON CONFLICT(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL DO UPDATE SET amount=t_fund_distribution.amount+excluded.amount,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP";
 const x=await db.prepare(sql).bind(uid,b.account_id,b.amount??null,uid,uid,uid,uid,year,month,...args,uid,b.amount??null,uid,b.account_id,uid).run();
 return x.meta.changes?json({ok:true}):json({error:'Sisa anggaran tidak cukup, rekening tidak aktif, atau periode terkunci'},409);
 }
 if(['allocation-rules','allocation-preview'].includes(route.split('/')[0]))return await allocation(request,env.DB,uid,route);
 if(route==='carry'){
   const period=url.searchParams.get('period');
   if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period||''))return json({error:'Periode tidak valid'},400);
   const prev="SELECT p.id,p.carry_amount+COALESCE((SELECT SUM(CASE WHEN t.kind='INCOME' THEN t.amount WHEN t.kind IN ('EXPENSE','DEBT_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT','SAVING_DEPOSIT','INVESTMENT_BUY') THEN -t.amount ELSE 0 END) FROM t_transaction t WHERE t.user_id=p.user_id AND t.transaction_date>=date(?,'-1 month') AND t.transaction_date<?),0) AS available FROM t_monthly_plan p WHERE p.user_id=? AND p.year=? AND p.month=?";
   const [year,month]=period.split('-').map(Number),day=period+'-01',args=[day,day,uid,month===1?year-1:year,month===1?12:month-1];
   if(request.method==='GET')return json({data:await env.DB.prepare(prev).bind(...args).first()||{available:0}});
   if(request.method!=='POST')return json({error:'Metode tidak tersedia'},405);
   const b=await request.json().catch(()=>null);
   if(!Number.isSafeInteger(b?.amount)||b.amount<=0)return json({error:'Nominal tidak valid'},400);
   const r=await env.DB.prepare("UPDATE t_monthly_plan SET carry_from_id=src.id,carry_amount=?,changed_on=CURRENT_TIMESTAMP,changed_by=? FROM ("+prev+") src WHERE t_monthly_plan.user_id=? AND year=? AND month=? AND carry_from_id IS NULL AND status!='CLOSED' AND src.available>=?").bind(b.amount,uid,...args,uid,year,month,b.amount).run();
   return r.meta.changes?json({ok:true}):json({error:'Sisa dana tidak tersedia atau sudah dibawa'},409);
 }
 if(route==='profile'){
   if(request.method==='GET')return json({data:await env.DB.prepare('SELECT u.name,s.timezone FROM m_user u JOIN m_user_setting s ON s.user_id=u.id WHERE u.id=?').bind(uid).first()});
   if(request.method!=='PATCH')return json({error:'Metode tidak tersedia'},405);
   const b=await request.json().catch(()=>null);
   if(typeof b?.name!=='string'||!b.name.trim()||b.name.trim().length>120||!['Asia/Jakarta','Asia/Makassar','Asia/Jayapura'].includes(b.timezone))return json({error:'Nama atau zona waktu tidak valid'},400);
   await env.DB.batch([env.DB.prepare('UPDATE m_user SET name=?,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE id=?').bind(b.name.trim(),uid,uid),env.DB.prepare('UPDATE m_user_setting SET timezone=?,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE user_id=?').bind(b.timezone,uid,uid)]);
   return json({ok:true});
 }
 if(request.method!=='GET'){
 const [resource,id,...rest]=route.split('/');
 if(!rest.length&&resource==='asset-transactions'){
 if(request.method==='DELETE'&&id){
 const sql="DELETE FROM t_transaction WHERE user_id=? AND id=? AND kind IN ('SAVING_DEPOSIT','SAVING_WITHDRAWAL','INVESTMENT_BUY','INVESTMENT_SELL') AND obligation_id IS NULL AND split_id IS NULL AND related_transaction_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.related_transaction_id=t_transaction.id) AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.id<>t_transaction.id AND (z.from_account_id=COALESCE(t_transaction.from_account_id,t_transaction.to_account_id) OR z.to_account_id=COALESCE(t_transaction.from_account_id,t_transaction.to_account_id)) AND z.transaction_date>=t_transaction.transaction_date) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t_transaction.user_id AND p.year=CAST(substr(t_transaction.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(t_transaction.transaction_date,6,2) AS INTEGER) AND p.status='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=t_transaction.user_id AND d.id=t_transaction.plan_detail_id AND p.status='CLOSED')";
 const r=await env.DB.prepare(sql).bind(uid,id).run();
 return r.meta.changes?json({ok:true}):json({error:'Mutasi terkunci atau masih memiliki mutasi sesudahnya / pada tanggal sama'},409);
 }
 if(request.method!=='POST'||id)return json({error:'Method not allowed'},405);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{b=await request.json()}catch{return json({error:'Invalid JSON'},400)}
 if(!b||!['SAVING_DEPOSIT','SAVING_WITHDRAWAL','INVESTMENT_BUY','INVESTMENT_SELL'].includes(b.kind)||typeof b.account_id!=='string'||!Number.isSafeInteger(b.amount)||b.amount<=0||typeof b.idempotency_key!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(b.idempotency_key)||typeof b.transaction_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.transaction_date)||!Number.isFinite(Date.parse(b.transaction_date))||new Date(b.transaction_date).toISOString().slice(0,10)!==b.transaction_date)return json({error:'Invalid asset transaction'},400);
 const db=env.DB,deposit=['SAVING_DEPOSIT','INVESTMENT_BUY'].includes(b.kind),accountKind=b.kind.startsWith('SAVING')?'SAVING':'INVESTMENT',cost=b.kind==='INVESTMENT_SELL'?(b.cost_basis??b.amount):b.amount,detail=b.plan_detail_id??null,date=b.transaction_date;
 if(!Number.isSafeInteger(cost)||cost<=0||!deposit&&detail!==null||detail!==null&&typeof detail!=='string')return json({error:'Invalid cost or allocation'},400);
 const notes=b.notes??null;if(notes!==null&&(typeof notes!=='string'||notes.length>1000))return json({error:'Keterangan tidak valid'},400);
 const from=deposit?null:b.account_id,to=deposit?b.account_id:null,key=crypto.randomUUID();
 const old=await db.prepare('SELECT id,kind,amount,transaction_date,from_account_id,to_account_id,cost_basis,plan_detail_id,notes FROM t_transaction WHERE user_id=? AND idempotency_key=?').bind(uid,b.idempotency_key).first();
 if(old)return old.kind===b.kind&&old.amount===b.amount&&old.transaction_date===date&&old.from_account_id===from&&old.to_account_id===to&&old.cost_basis===cost&&old.plan_detail_id===detail&&old.notes===notes?json({id:old.id}):json({error:'Conflicting key'},409);
 const r=await db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,from_account_id,to_account_id,cost_basis,plan_detail_id,idempotency_key,created_by,changed_by,notes) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=? AND a.kind=? AND a.active=1 AND (?=1 OR (NOT EXISTS(SELECT 1 FROM t_transaction x WHERE x.user_id=a.user_id AND (x.from_account_id=a.id OR x.to_account_id=a.id) AND x.transaction_date>?) AND a.opening_balance+COALESCE((SELECT SUM(CASE WHEN t.to_account_id=a.id THEN t.amount ELSE -COALESCE(t.cost_basis,t.amount) END) FROM t_transaction t WHERE t.user_id=a.user_id AND (t.from_account_id=a.id OR t.to_account_id=a.id)),0)>=?))) AND (? IS NULL OR EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE d.user_id=? AND d.id=? AND d.obligation_id IS NULL AND c.kind IN ('SAVING','INVESTMENT') AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=d.user_id AND a.id=? AND (a.portfolio_category_id=d.category_id OR (a.portfolio_category_id IS NULL AND c.kind=a.kind))) AND p.status!='CLOSED' AND p.year=? AND p.month=?)) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND year=? AND month=? AND status='CLOSED') ON CONFLICT(user_id,idempotency_key) DO NOTHING").bind(key,uid,date,b.kind,b.amount,from,to,cost,detail,b.idempotency_key,uid,uid,notes,uid,b.account_id,accountKind,deposit?1:0,date,cost,detail,uid,detail,b.account_id,Number(date.slice(0,4)),Number(date.slice(5,7)),uid,Number(date.slice(0,4)),Number(date.slice(5,7))).run();
 if(r.meta.changes)return json({id:key},201);
 const retry=await db.prepare('SELECT id,kind,amount,transaction_date,from_account_id,to_account_id,cost_basis,plan_detail_id,notes FROM t_transaction WHERE user_id=? AND idempotency_key=?').bind(uid,b.idempotency_key).first();
 return retry&&retry.kind===b.kind&&retry.amount===b.amount&&retry.transaction_date===date&&retry.from_account_id===from&&retry.to_account_id===to&&retry.cost_basis===cost&&retry.plan_detail_id===detail&&retry.notes===notes?json({id:retry.id}):json({error:'Rekening, saldo, tanggal atau pos anggaran tidak valid; penarikan historis tidak boleh mendahului mutasi yang sudah tercatat'},409);
 }
 if(!rest.length&&resource==='obligation-payments'){
 if(request.method==='DELETE'&&id){
 const db=env.DB;
 const target=await db.prepare("SELECT t.plan_detail_id,d.notes FROM t_transaction t LEFT JOIN t_monthly_plan_detail d ON d.user_id=t.user_id AND d.id=t.plan_detail_id WHERE t.user_id=? AND t.id=?").bind(uid,id).first();
 const automatic=target?.plan_detail_id&&['Cicilan KPR · otomatis dari pembayaran',HISTORICAL_KPR,'Otomatis dari pembayaran hutang','Otomatis dari pembayaran kartu kredit; koreksi pos anggaran'].includes(target.notes);
 const remove=env.DB.prepare("DELETE FROM t_transaction WHERE user_id=? AND id=? AND kind IN ('DEBT_PAYMENT','CREDIT_CARD_PAYMENT','RECEIVABLE_PAYMENT','KPR_PAYMENT') AND obligation_id IS NOT NULL AND from_account_id IS NULL AND (to_account_id IS NULL OR (kind='DEBT_PAYMENT' AND EXISTS(SELECT 1 FROM t_obligation o JOIN m_account a ON a.user_id=o.user_id AND a.id=o.account_id WHERE o.user_id=t_transaction.user_id AND o.id=t_transaction.obligation_id AND a.id=t_transaction.to_account_id AND a.kind='INVESTMENT') AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.from_account_id=t_transaction.to_account_id AND z.transaction_date>=t_transaction.transaction_date))) AND split_id IS NULL AND related_transaction_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.related_transaction_id=t_transaction.id) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t_transaction.user_id AND p.year=CAST(substr(t_transaction.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(t_transaction.transaction_date,6,2) AS INTEGER) AND p.status='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=t_transaction.user_id AND d.id=t_transaction.plan_detail_id AND p.status='CLOSED')").bind(uid,id);
 let r;
 if(automatic){
 const detail=target.plan_detail_id;
 const protectedRow=await db.prepare("SELECT 1 FROM t_fund_distribution f WHERE f.user_id=? AND f.plan_detail_id=? AND f.transferred_on IS NOT NULL UNION ALL SELECT 1 FROM t_budget_reallocation WHERE user_id=? AND (from_detail_id=? OR to_detail_id=?) LIMIT 1").bind(uid,detail,uid,detail,detail).first();
 if(protectedRow)return json({error:'Anggaran masih memiliki transfer aktif atau perpindahan. Batalkan konfirmasi transfer terlebih dahulu.'},409);
 const remaining=await db.prepare("SELECT COALESCE(SUM(amount),0) n FROM t_transaction WHERE user_id=? AND plan_detail_id=? AND id<>?").bind(uid,detail,id).first();
 const distributions=await db.prepare("SELECT id,amount FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=?").bind(uid,detail).all();
 if(remaining.n>0&&distributions.results.length>1)return json({error:'Pembayaran sebagian memiliki beberapa rekening. Sesuaikan distribusi terlebih dahulu.'},409);
 const guard="COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id),0)=? AND NOT EXISTS(SELECT 1 FROM t_budget_reallocation z WHERE z.user_id=d.user_id AND (z.from_detail_id=d.id OR z.to_detail_id=d.id)) AND NOT EXISTS(SELECT 1 FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id AND f.transferred_on IS NOT NULL) AND (SELECT COUNT(*) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id)=? AND EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=d.user_id AND p.id=d.plan_id AND p.status!='CLOSED')";
 const sync=remaining.n===0?db.prepare("DELETE FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=? AND transferred_on IS NULL AND changes()=1").bind(uid,detail):db.prepare("UPDATE t_fund_distribution SET amount=MIN(amount,?),changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND plan_detail_id=? AND transferred_on IS NULL AND changes()=1").bind(remaining.n,uid,uid,detail);
 try{const result=await db.batch([remove,db.prepare("UPDATE t_monthly_plan_detail AS d SET planned_amount=CASE WHEN changes()=1 AND notes=? AND "+guard+" THEN ? ELSE NULL END,original_amount=?,changed_on=CURRENT_TIMESTAMP,changed_by=? WHERE user_id=? AND id=?").bind(target.notes,remaining.n,distributions.results.length,remaining.n,remaining.n,uid,uid,detail),sync]);r=result[0];}catch{return json({error:'Pembayaran dan anggaran tidak berubah. Periksa relasi atau periode.'},409);}
 }else r=await remove.run();

 return r.meta.changes?json({ok:true}):json({error:'Pembayaran tidak ditemukan atau terkunci'},409);
 }
 if(request.method==='PATCH'&&id){
 const db=env.DB,b=await request.json().catch(()=>null);
 if(!b||!Number.isSafeInteger(b.amount)||b.amount<=0||!Number.isSafeInteger(b.expected_amount)||b.expected_amount<=0)return json({error:'Nominal koreksi tidak valid'},400);
 const sql="UPDATE t_transaction SET amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND amount=? AND kind IN ('DEBT_PAYMENT','CREDIT_CARD_PAYMENT','RECEIVABLE_PAYMENT','KPR_PAYMENT') AND from_account_id IS NULL AND (to_account_id IS NULL OR (kind='DEBT_PAYMENT' AND EXISTS(SELECT 1 FROM t_obligation o JOIN m_account a ON a.user_id=o.user_id AND a.id=o.account_id WHERE o.user_id=t_transaction.user_id AND o.id=t_transaction.obligation_id AND a.id=t_transaction.to_account_id AND a.kind='INVESTMENT') AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.from_account_id=t_transaction.to_account_id AND z.transaction_date>=t_transaction.transaction_date))) AND split_id IS NULL AND related_transaction_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.related_transaction_id=t_transaction.id) AND EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=t_transaction.user_id AND o.id=t_transaction.obligation_id AND o.status='ACTIVE' AND ?>0 AND ?<=CASE WHEN o.kind='KPR' THEN COALESCE((SELECT r.monthly_amount FROM t_mortgage_rate r WHERE r.user_id=o.user_id AND r.obligation_id=o.id AND r.start_installment<=t_transaction.installment_no ORDER BY r.start_installment DESC LIMIT 1),o.installment_amount)-COALESCE((SELECT SUM(z.amount) FROM t_transaction z WHERE z.user_id=o.user_id AND z.obligation_id=o.id AND z.kind='KPR_PAYMENT' AND z.installment_no=t_transaction.installment_no AND z.id<>t_transaction.id),0) ELSE o.principal-COALESCE(o.installment_amount,0)*o.opening_paid_installments-COALESCE((SELECT SUM(z.amount) FROM t_transaction z WHERE z.user_id=o.user_id AND z.obligation_id=o.id AND z.kind=t_transaction.kind AND z.id<>t_transaction.id),0) END) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t_transaction.user_id AND p.year=CAST(substr(t_transaction.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(t_transaction.transaction_date,6,2) AS INTEGER) AND p.status='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=t_transaction.user_id AND d.id=t_transaction.plan_detail_id AND p.status='CLOSED')";
 const budgetGuard=" AND (kind NOT IN ('DEBT_PAYMENT','CREDIT_CARD_PAYMENT') OR plan_detail_id IS NULL OR EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE d.user_id=t_transaction.user_id AND d.id=t_transaction.plan_detail_id AND d.planned_amount>=?+COALESCE((SELECT SUM(z.amount) FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.plan_detail_id=d.id AND z.id<>t_transaction.id),0)))";
 const r=await db.prepare(sql+budgetGuard).bind(b.amount,uid,uid,id,b.expected_amount,b.amount,b.amount,b.amount).run();
 return r.meta.changes?json({ok:true}):json({error:'Nominal melebihi sisa, transaksi berubah, atau periode terkunci'},409);
 }
 if(request.method!=='POST'||id)return json({error:'Method not allowed'},405);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{b=await request.json()}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b.obligation_id!=='string'||!Number.isSafeInteger(b.amount)||b.amount<=0||typeof b.idempotency_key!=='string'||!/^[A-Za-z0-9_-]{16,128}$/.test(b.idempotency_key)||typeof b.transaction_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.transaction_date)||!Number.isFinite(Date.parse(b.transaction_date))||new Date(b.transaction_date).toISOString().slice(0,10)!==b.transaction_date)return json({error:'Invalid payment'},400);
 const db=env.DB,o=await db.prepare('SELECT id,kind,status,account_id,start_date,tenor,opening_paid_installments,installment_amount,principal FROM t_obligation WHERE user_id=? AND id=?').bind(uid,b.obligation_id).first();
 if(!o)return json({error:'Not found'},404);
 const kind={KPR:'KPR_PAYMENT',DEBT:'DEBT_PAYMENT',RECEIVABLE:'RECEIVABLE_PAYMENT',CREDIT_CARD:'CREDIT_CARD_PAYMENT'}[o.kind],detail=b.plan_detail_id??null,date=b.transaction_date,amount=b.amount,inst=b.installment_no??null;

 if(detail!==null&&typeof detail!=='string')return json({error:'Pos anggaran tidak valid'},400);
 if(o.kind==='RECEIVABLE'&&detail!==null||o.kind==='KPR'&&(!Number.isSafeInteger(inst)||inst<=o.opening_paid_installments||inst>o.tenor)||o.kind!=='KPR'&&inst!==null)return json({error:'Invalid payment allocation'},400);
 const old=await db.prepare('SELECT id,obligation_id,kind,amount,transaction_date,plan_detail_id,installment_no,request_fingerprint FROM t_transaction WHERE user_id=? AND idempotency_key=?').bind(uid,b.idempotency_key).first();
 if(old)return old.request_fingerprint==null&&old.obligation_id===o.id&&old.kind===kind&&old.amount===amount&&old.transaction_date===date&&old.plan_detail_id===detail&&old.installment_no===inst?json({id:old.id}):json({error:'Conflicting key'},409);
 const asset=o.kind==='DEBT'&&o.account_id?await db.prepare("SELECT id,portfolio_category_id,active FROM m_account WHERE user_id=? AND id=? AND kind='INVESTMENT' AND portfolio_type IS NOT NULL").bind(uid,o.account_id).first():null;
 if(o.kind==='DEBT'&&o.account_id&&(!asset||!asset.active))return json({error:'Portofolio cicilan tidak aktif'},409);
 const installmentDue=o.kind==='KPR'?(await db.prepare("SELECT COALESCE((SELECT monthly_amount FROM t_mortgage_rate WHERE user_id=? AND obligation_id=? AND start_installment<=? ORDER BY start_installment DESC LIMIT 1),?) AS amount").bind(uid,o.id,inst,o.installment_amount).first()).amount:0;
 const key=crypto.randomUUID();
 const r=await db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,plan_detail_id,obligation_id,installment_no,idempotency_key,created_by,changed_by,to_account_id) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=? AND o.id=? AND o.status='ACTIVE' AND (o.start_date IS NULL OR o.start_date<=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=o.user_id AND a.id=o.account_id AND a.id=? AND a.active=1 AND a.kind='INVESTMENT')) AND ?>0 AND ?<=CASE WHEN o.kind='KPR' THEN ?-COALESCE((SELECT SUM(amount) FROM t_transaction WHERE user_id=o.user_id AND obligation_id=o.id AND kind='KPR_PAYMENT' AND installment_no=?),0) ELSE o.principal-COALESCE(o.installment_amount,0)*o.opening_paid_installments-COALESCE((SELECT SUM(amount) FROM t_transaction WHERE user_id=o.user_id AND obligation_id=o.id AND kind=?),0) END) AND (? IS NULL OR EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND d.id=? AND ((? IS NOT NULL AND d.obligation_id IS NULL AND d.category_id=?) OR (? IS NULL AND (d.obligation_id=? OR (d.obligation_id IS NULL AND EXISTS(SELECT 1 FROM m_category c WHERE c.user_id=d.user_id AND c.id=d.category_id AND c.kind='OBLIGATION'))))) AND p.status!='CLOSED' AND p.year=? AND p.month=?)) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND year=? AND month=? AND status='CLOSED') ON CONFLICT(user_id,idempotency_key) DO NOTHING").bind(key,uid,date,kind,amount,detail,o.id,inst,b.idempotency_key,uid,uid,asset?.id??null,uid,o.id,date,asset?.id??null,asset?.id??null,amount,amount,installmentDue,inst,kind,detail,uid,detail,asset?.id??null,asset?.portfolio_category_id??null,asset?.id??null,o.id,Number(date.slice(0,4)),Number(date.slice(5,7)),uid,Number(date.slice(0,4)),Number(date.slice(5,7))).run();
 if(r.meta.changes)return json({id:key},201);
 const retry=await db.prepare('SELECT id,obligation_id,kind,amount,transaction_date,plan_detail_id,installment_no,request_fingerprint FROM t_transaction WHERE user_id=? AND idempotency_key=?').bind(uid,b.idempotency_key).first();
 return retry&&retry.request_fingerprint==null&&retry.obligation_id===o.id&&retry.kind===kind&&retry.amount===amount&&retry.transaction_date===date&&retry.plan_detail_id===detail&&retry.installment_no===inst?json({id:retry.id}):json({error:'Pembayaran melebihi sisa, pos tidak sesuai, atau periode terkunci'},409);
 }
 if(!rest.length&&resource==='obligations'){
 const db=env.DB,method=request.method;
 if(method==='DELETE'){
 if(!id)return json({error:'ID required'},400);
 const r=await db.prepare("DELETE FROM t_obligation WHERE user_id=? AND id=? AND NOT EXISTS(SELECT 1 FROM t_transaction WHERE user_id=? AND obligation_id=?) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail WHERE user_id=? AND obligation_id=?) AND NOT EXISTS(SELECT 1 FROM t_obligation_split WHERE user_id=? AND (obligation_id=? OR receivable_id=?))").bind(uid,id,uid,id,uid,id,uid,id,id).run();return r.meta.changes?json({ok:true}):json({error:'Linked or missing obligation'},409);
 }
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{b=await request.json()}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.length>120||!['KPR','DEBT','RECEIVABLE','CREDIT_CARD'].includes(b.kind)||!Number.isSafeInteger(b.principal)||b.principal<=0)return json({error:'Invalid obligation'},400);
 const validDate=v=>v==null||typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 if(!validDate(b.start_date)||!validDate(b.due_date)||b.start_date&&b.due_date&&b.start_date>b.due_date)return json({error:'Invalid dates'},400);
 const installment=b.installment_amount??null,tenor=b.tenor??null,opening=b.opening_paid_installments??0;
 if(!Number.isSafeInteger(opening)||opening<0||b.kind==='KPR'&&(!Number.isSafeInteger(installment)||installment<=0||!Number.isSafeInteger(tenor)||tenor<=0||opening>tenor)||b.kind!=='KPR'&&((installment===null)!==(tenor===null)||installment===null&&opening!==0||installment!==null&&(!Number.isSafeInteger(installment)||installment<=0||!Number.isSafeInteger(tenor)||tenor<=0||tenor>600||opening>tenor||!Number.isSafeInteger(installment*tenor)||(installment*(tenor-1)>=b.principal||opening===tenor&&installment*tenor!==b.principal)||!b.due_date)))return json({error:'Invalid installment'},400);
 if(method==='POST'&&id||method==='PATCH'&&!id)return json({error:'Invalid route'},400);
 const notes=b.notes??null;
 if(notes!==null&&(typeof notes!=='string'||notes.length>1000))return json({error:'Keterangan tidak valid'},400);
 const bill=b.bill_items;
 if(bill!==undefined&&(!Array.isArray(bill)||bill.length>50||b.kind!=='CREDIT_CARD'||bill.some(x=>!x||typeof x.name!=='string'||!x.name.trim()||x.name.length>100||typeof x.description!=='string'||!x.description.trim()||x.description.length>200||!Number.isSafeInteger(x.amount)||x.amount<=0)||bill.length&&bill.reduce((n,x)=>n+x.amount,0)!==b.principal))return json({error:'Total rincian harus sama dengan total tagihan'},400);
 const key=id||crypto.randomUUID();
 const portfolio=b.portfolio_id??null;
 if(portfolio!==null&&(typeof portfolio!=='string'||b.kind!=='DEBT'||!tenor||opening!==0))return json({error:'Cicilan investasi harus hutang bert tenor, tanpa cicilan awal terbayar'},400);
 if(method==='POST'&&portfolio&&!await db.prepare("SELECT a.id FROM m_account a JOIN m_category c ON c.user_id=a.user_id AND c.id=a.portfolio_category_id WHERE a.user_id=? AND a.id=? AND a.kind='INVESTMENT' AND a.active=1 AND a.portfolio_type IS NOT NULL AND c.active=1 AND c.kind IN ('SAVING','INVESTMENT')").bind(uid,portfolio).first())return json({error:'Portofolio investasi tidak valid'},409);
 if(method==='POST'){
 const other=b.other_amount??0;
 if(!Number.isSafeInteger(other)||other<0||other>0&&b.kind!=='CREDIT_CARD')return json({error:'Bagian pihak lain tidak valid'},400);
 const participants=b.participants??(other?[{name:'Pihak lain',amount:other}]:[]);
 if(!Array.isArray(participants)||participants.length>30||participants.length&&b.kind!=='CREDIT_CARD'||participants.some(p=>!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>100||!Number.isSafeInteger(p.amount)||p.amount<=0)||!Number.isSafeInteger(participants.reduce((s,p)=>s+p.amount,b.principal)))return json({error:'Nama atau bagian peserta tidak valid'},400);
 if(bill?.length&&participants.length)return json({error:'Jangan gabungkan rincian tagihan dengan split piutang lama'},400);
 const insert=db.prepare("INSERT INTO t_obligation(id,user_id,kind,name,principal,start_date,due_date,installment_amount,tenor,opening_paid_installments,notes,created_by,changed_by,account_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(key,uid,b.kind,b.name.trim(),b.principal,b.start_date??null,b.due_date??null,installment,tenor,opening,notes,uid,uid,portfolio);
 const writes=[insert];
 for(const x of bill||[])writes.push(db.prepare("INSERT INTO t_obligation_split(id,user_id,obligation_id,participant_name,is_self,amount,description,created_by,changed_by) VALUES(?,?,?,?,1,?,?,?,?)").bind(crypto.randomUUID(),uid,key,x.name.trim(),x.amount,x.description.trim(),uid,uid));
 for(const participant of participants){
   const rid=crypto.randomUUID(),name=participant.name.trim();
   writes.push(db.prepare("INSERT INTO t_obligation(id,user_id,kind,name,principal,start_date,due_date,created_by,changed_by) VALUES(?,?,'RECEIVABLE',?,?,?,?,?,?)").bind(rid,uid,name+' · '+b.name.trim(),participant.amount,b.start_date??null,b.due_date??null,uid,uid));
   writes.push(db.prepare("INSERT INTO t_obligation_split(id,user_id,obligation_id,participant_name,amount,receivable_id,created_by,changed_by) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),uid,key,name,participant.amount,rid,uid,uid));
 }
 await db.batch(writes);
 }
 else if(method==='PATCH'&&b.kind==='CREDIT_CARD'&&Number.isSafeInteger(b.expected_principal)&&b.expected_principal>0&&b.expected_principal!==b.principal){
 if(tenor!==null||installment!==null||opening!==0)return json({error:'Nominal tagihan cicilan terkunci.'},409);
 const r=await db.prepare("UPDATE t_obligation SET principal=?,name=?,due_date=?,notes=COALESCE(?,notes),changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND kind='CREDIT_CARD' AND status='ACTIVE' AND principal=? AND installment_amount IS NULL AND tenor IS NULL AND opening_paid_installments=0 AND start_date IS ? AND ?>=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=t_obligation.user_id AND t.obligation_id=t_obligation.id AND t.kind='CREDIT_CARD_PAYMENT'),0) AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=t_obligation.user_id AND t.obligation_id=t_obligation.id AND t.kind!='CREDIT_CARD_PAYMENT') AND ?>=COALESCE((SELECT SUM(d.planned_amount) FROM t_monthly_plan_detail d WHERE d.user_id=t_obligation.user_id AND d.obligation_id=t_obligation.id),0) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.id=d.plan_id AND p.user_id=d.user_id WHERE d.user_id=t_obligation.user_id AND d.obligation_id=t_obligation.id AND p.status='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_obligation_split s WHERE s.user_id=t_obligation.user_id AND (s.obligation_id=t_obligation.id OR s.receivable_id=t_obligation.id))").bind(b.principal,b.name.trim(),b.due_date??null,notes,uid,uid,key,b.expected_principal,b.start_date??null,b.principal,b.principal).run();
 if(!r.meta.changes)return json({error:'Total tidak boleh lebih kecil dari pembayaran atau anggaran tercatat. Periksa pembagian tagihan, periode terkunci, atau perubahan data. Muat ulang.'},409);
 }
 else {const r=await db.prepare("UPDATE t_obligation SET name=?,due_date=?,notes=COALESCE(?,notes),changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND kind=? AND principal=? AND installment_amount IS ? AND tenor IS ? AND opening_paid_installments=? AND start_date IS ?").bind(b.name.trim(),b.due_date??null,notes,uid,uid,key,b.kind,b.principal,installment,tenor,opening,b.start_date??null).run();if(!r.meta.changes)return json({error:'Missing or structural change prohibited'},409);}
 return json({id:key},method==='POST'?201:200);
 }
 if(!rest.length&&resource==='reallocations'){
 if(request.method!=='POST'||id)return json({error:'Method not allowed'},405);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{b=await request.json()}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b.from_detail_id!=='string'||typeof b.to_detail_id!=='string'||b.from_detail_id===b.to_detail_id||!Number.isSafeInteger(b.amount)||b.amount<=0||typeof b.id!=='string'||! /^[A-Za-z0-9_-]{16,128}$/.test(b.id)||b.reason!=null&&(typeof b.reason!=='string'||b.reason.length>1000))return json({error:'Invalid reallocation'},400);
 const db=env.DB,from=b.from_detail_id,to=b.to_detail_id,amount=b.amount,key=b.id,reason=b.reason??null;
 const old=await db.prepare('SELECT id,from_detail_id,to_detail_id,amount,reason FROM t_budget_reallocation WHERE user_id=? AND id=?').bind(uid,key).first();
 if(old)return old.from_detail_id===from&&old.to_detail_id===to&&old.amount===amount&&old.reason===reason?json({id:key}):json({error:'Conflicting key'},409);
 const insert=db.prepare("INSERT INTO t_budget_reallocation(id,user_id,from_detail_id,to_detail_id,amount,reason,created_by,changed_by) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM t_monthly_plan_detail f JOIN t_monthly_plan_detail t ON t.user_id=f.user_id AND t.plan_id=f.plan_id JOIN t_monthly_plan p ON p.user_id=f.user_id AND p.id=f.plan_id JOIN m_category c ON c.user_id=f.user_id AND c.id=f.category_id JOIN m_category z ON z.user_id=t.user_id AND z.id=t.category_id WHERE f.user_id=? AND f.id=? AND t.id=? AND p.status!='CLOSED' AND c.kind='EXPENSE' AND z.kind='EXPENSE' AND f.planned_amount-MAX(COALESCE((SELECT SUM(amount) FROM t_transaction WHERE user_id=f.user_id AND plan_detail_id=f.id),0),COALESCE((SELECT SUM(amount) FROM t_fund_distribution WHERE user_id=f.user_id AND plan_detail_id=f.id),0))>=?)").bind(key,uid,from,to,amount,reason,uid,uid,uid,from,to,amount);
 const debit=db.prepare("UPDATE t_monthly_plan_detail SET planned_amount=planned_amount-?,portfolio_allocation_json=NULL,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND changes()=1").bind(amount,uid,uid,from);
 const credit=db.prepare("UPDATE t_monthly_plan_detail SET planned_amount=planned_amount+?,portfolio_allocation_json=NULL,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND changes()=1").bind(amount,uid,uid,to);
 const r=await db.batch([insert,debit,credit]);
 return r[0].meta.changes===1&&r[1].meta.changes===1&&r[2].meta.changes===1?json({id:key},201):json({error:'Invalid relation or insufficient budget'},409);
 }
 if(!rest.length&&resource==='transactions'){
 const db=env.DB,method=request.method;
 if(method==='DELETE'){
 if(!id)return json({error:'ID required'},400);
 const r=await db.prepare("DELETE FROM t_transaction WHERE user_id=? AND id=? AND kind IN ('INCOME','EXPENSE') AND obligation_id IS NULL AND from_account_id IS NULL AND to_account_id IS NULL AND related_transaction_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_transaction x WHERE x.user_id=? AND x.related_transaction_id=?) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t_transaction.user_id AND p.year=CAST(substr(t_transaction.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(t_transaction.transaction_date,6,2) AS INTEGER) AND p.status='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=t_transaction.user_id AND d.id=t_transaction.plan_detail_id AND p.status='CLOSED')").bind(uid,id,uid,id).run();
 return r.meta.changes?json({ok:true}):json({error:'Not found or protected transaction'},409);
 }
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{const raw=await request.text();if(raw.length>16000)return json({error:'Too large'},413);b=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 if(!b||!['INCOME','EXPENSE'].includes(b.kind)||!Number.isSafeInteger(b.amount)||b.amount<=0||typeof b.transaction_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.transaction_date)||!Number.isFinite(Date.parse(b.transaction_date))||new Date(b.transaction_date).toISOString().slice(0,10)!==b.transaction_date||typeof b.category_id!=='string'||b.notes!=null&&(typeof b.notes!=='string'||b.notes.length>1000))return json({error:'Invalid transaction'},400);
 if(method==='POST'&&id||method==='PATCH'&&!id)return json({error:'Invalid route'},400);
 if(b.plan_detail_id!=null&&typeof b.plan_detail_id!=='string')return json({error:'Pos anggaran tidak valid'},400);
 const detail=b.plan_detail_id??null,category=b.category_id,date=b.transaction_date,kind=b.kind,amount=b.amount,notes=b.notes??null;
 if(method==='POST'&&(typeof b.idempotency_key!=='string'||! /^[A-Za-z0-9_-]{16,128}$/.test(b.idempotency_key)))return json({error:'Invalid idempotency key'},400);
 const payment=await resolvePaymentMethod({db,uid,method,id,body:b});
 if(payment.error)return json({error:payment.error},payment.status);
 const guard=" EXISTS(SELECT 1 FROM m_category WHERE user_id=? AND id=? AND kind=? AND (active=1 OR EXISTS(SELECT 1 FROM t_transaction old WHERE old.user_id=m_category.user_id AND old.id=? AND old.category_id=m_category.id AND old.kind=m_category.kind))) AND (? IS NULL OR EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND d.id=? AND d.category_id=? AND d.obligation_id IS NULL AND p.status!='CLOSED' AND p.year=? AND p.month=?)) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND year=? AND month=? AND status='CLOSED')"+payment.guard;
 const args=[uid,category,kind,method==='PATCH'?id:null,detail,uid,detail,category,Number(date.slice(0,4)),Number(date.slice(5,7)),uid,Number(date.slice(0,4)),Number(date.slice(5,7)),...payment.args];
 if(method==='POST'){
 if(typeof b.idempotency_key!=='string'||! /^[A-Za-z0-9_-]{16,128}$/.test(b.idempotency_key))return json({error:'Invalid idempotency key'},400);
 const key=crypto.randomUUID();
 const r=await db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,category_id,plan_detail_id,idempotency_key,notes,created_by,changed_by,payment_method_id,payment_method_name) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE "+guard+" ON CONFLICT(user_id,idempotency_key) DO NOTHING").bind(key,uid,date,kind,amount,category,detail,b.idempotency_key,notes,uid,uid,payment.id,payment.name,...args).run();
 if(r.meta.changes)return json({id:key},201);
 const old=await db.prepare("SELECT id,transaction_date,kind,amount,category_id,plan_detail_id,notes,payment_method_id FROM t_transaction WHERE user_id=? AND idempotency_key=?").bind(uid,b.idempotency_key).first();
 return old&&old.transaction_date===date&&old.kind===kind&&old.amount===amount&&old.category_id===category&&old.plan_detail_id===detail&&old.notes===notes&&old.payment_method_id===payment.id?json({id:old.id}):json({error:'Invalid relation or conflicting key'},409);
 }
 const r=await db.prepare("UPDATE t_transaction SET transaction_date=?,kind=?,amount=?,category_id=?,plan_detail_id=?,notes=?,payment_method_id=?,payment_method_name=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND kind IN ('INCOME','EXPENSE') AND obligation_id IS NULL AND from_account_id IS NULL AND to_account_id IS NULL AND related_transaction_id IS NULL AND NOT EXISTS(SELECT 1 FROM t_transaction x WHERE x.user_id=? AND x.related_transaction_id=?) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t_transaction.user_id AND p.year=CAST(substr(t_transaction.transaction_date,1,4) AS INTEGER) AND p.month=CAST(substr(t_transaction.transaction_date,6,2) AS INTEGER) AND p.status='CLOSED') AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=t_transaction.user_id AND d.id=t_transaction.plan_detail_id AND p.status='CLOSED') AND "+guard) .bind(date,kind,amount,category,detail,notes,payment.id,payment.name,uid,uid,id,uid,id,...args).run();
 return r.meta.changes?json({id}):json({error:'Invalid or protected transaction'},409);
 }
 if(!rest.length&&['plans','plan-details'].includes(resource)){
 const db=env.DB,method=request.method;
 if(method==='DELETE'){
 if(!id)return json({error:'ID required'},400);
 if(resource==='plans'){
 const r=await db.prepare("DELETE FROM t_monthly_plan WHERE user_id=? AND id=? AND status='DRAFT' AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=?) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND carry_from_id=?)").bind(uid,id,uid,id,uid,id).run();
 return r.meta.changes?json({ok:true}):json({error:'Periode masih memiliki anggaran atau saldo bawaan'},409);
 }
 const guard="d.user_id=? AND d.id=? AND EXISTS(SELECT 1 FROM m_category c WHERE c.user_id=d.user_id AND c.id=d.category_id AND c.kind IN (\'INCOME\',\'EXPENSE\')) AND EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=d.user_id AND p.id=d.plan_id AND p.status='DRAFT') AND NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id) AND NOT EXISTS(SELECT 1 FROM t_budget_reallocation r WHERE r.user_id=d.user_id AND (r.from_detail_id=d.id OR r.to_detail_id=d.id)) AND NOT EXISTS(SELECT 1 FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id AND (f.transferred_on IS NOT NULL OR EXISTS(SELECT 1 FROM t_fund_transfer_audit a WHERE a.user_id=f.user_id AND a.distribution_id=f.id)))";
 try{
 const [,removed]=await db.batch([
 db.prepare("DELETE FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=? AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE "+guard+")").bind(uid,id,uid,id),
 db.prepare("DELETE FROM t_monthly_plan_detail AS d WHERE "+guard+" AND NOT EXISTS(SELECT 1 FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id)").bind(uid,id)
 ]);
 return removed.meta.changes?json({ok:true}):json({error:'Anggaran tidak dapat dihapus karena periode bukan draft, sudah ada realisasi, perpindahan anggaran, atau histori transfer.'},409);
 }catch{return json({error:'Anggaran dan distribusi tidak terhapus. Periksa relasi data.'},409);}

 }
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{const raw=await request.text();if(raw.length>16000)return json({error:'Too large'},413);b=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b!=='object'||Array.isArray(b)||b.notes!=null&&(typeof b.notes!=='string'||b.notes.length>1000))return json({error:'Invalid body'},400);
 if(method==='POST'&&id||method==='PATCH'&&!id)return json({error:'Invalid route'},400);
 const key=id||crypto.randomUUID(),notes=b.notes??null;
 if(resource==='plans'){
 if(method==='POST'){
 if(!Number.isInteger(b.year)||b.year<1900||b.year>9999||!Number.isInteger(b.month)||b.month<1||b.month>12)return json({error:'Invalid period'},400);
 const r=await db.prepare("INSERT INTO t_monthly_plan(id,user_id,year,month,notes,created_by,changed_by) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,year,month) DO NOTHING").bind(key,uid,b.year,b.month,notes,uid,uid).run();
 if(!r.meta.changes)return json({error:'Period already exists'},409);
 }else{const r=await db.prepare("UPDATE t_monthly_plan SET notes=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND status!='CLOSED'").bind(notes,uid,uid,key).run();if(!r.meta.changes)return json({error:'Not found or closed'},409);}
 }else{
 const amount=b.planned_amount;if(!Number.isSafeInteger(amount)||amount<0)return json({error:'Invalid amount'},400);
 const parts=b.distributions??[];if(!Array.isArray(parts)||parts.length>30||parts.some(x=>!x||typeof x.account_id!=='string'||!Number.isSafeInteger(x.amount)||x.amount<=0)||new Set(parts.map(x=>x.account_id)).size!==parts.length||!Number.isSafeInteger(parts.reduce((n,x)=>n+x.amount,0)))return json({error:'Distribusi tidak valid'},400);
 const saveDetail=async(stmt)=>{if(!parts.length)return await stmt.run();const sql="WITH input AS (SELECT json_extract(value,'$.account_id') AS account_id,json_extract(value,'$.amount') AS amount FROM json_each(?)), guard AS MATERIALIZED (SELECT changes()=1 AND EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE d.user_id=? AND d.id=? AND p.status!='CLOSED' AND c.kind!='INCOME' AND d.planned_amount>=COALESCE((SELECT SUM(f.amount) FROM t_fund_distribution f WHERE f.user_id=d.user_id AND f.plan_detail_id=d.id),0)+(SELECT SUM(amount) FROM input)) AND NOT EXISTS(SELECT 1 FROM input i WHERE NOT EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=? AND a.id=i.account_id AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT'))) AS ok) INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) SELECT CASE WHEN guard.ok THEN lower(hex(randomblob(16))) ELSE NULL END,?,?,input.account_id,input.amount,?,? FROM input CROSS JOIN guard WHERE 1=1 ON CONFLICT(user_id,plan_detail_id,account_id) WHERE transferred_on IS NULL DO UPDATE SET amount=t_fund_distribution.amount+excluded.amount,changed_by=excluded.changed_by,changed_on=CURRENT_TIMESTAMP";try{const [saved]=await db.batch([stmt,db.prepare(sql).bind(JSON.stringify(parts),uid,key,uid,uid,key,uid,uid)]);return saved}catch{return {meta:{changes:0}}}};
 if(method==='POST'){
 if(typeof b.plan_id!=='string'||typeof b.category_id!=='string'||b.obligation_id!=null&&typeof b.obligation_id!=='string')return json({error:'Invalid detail'},400);
 const sourceCat=await db.prepare("SELECT kind FROM m_category WHERE user_id=? AND id=?").bind(uid,b.category_id).first();
 if(["OBLIGATION","SAVING","INVESTMENT"].includes(sourceCat?.kind))return json({error:"Isi data melalui menu KPR, Utang & Piutang, Kartu Kredit atau Tabungan & Investasi."},409);
 const r=await saveDetail(db.prepare("INSERT INTO t_monthly_plan_detail(id,user_id,plan_id,category_id,original_amount,planned_amount,notes,created_by,changed_by,obligation_id) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM t_monthly_plan WHERE user_id=? AND id=? AND status!='CLOSED') AND EXISTS(SELECT 1 FROM m_category WHERE user_id=? AND id=? AND active=1 AND (? IS NULL OR kind='OBLIGATION')) AND (? IS NULL OR EXISTS(SELECT 1 FROM t_obligation WHERE user_id=? AND id=? AND kind!='RECEIVABLE' AND status='ACTIVE')) AND NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail WHERE user_id=? AND plan_id=? AND ((category_id=? AND obligation_id IS ?) OR (? IS NOT NULL AND obligation_id=?)))").bind(key,uid,b.plan_id,b.category_id,amount,amount,notes,uid,uid,b.obligation_id??null,uid,b.plan_id,uid,b.category_id,b.obligation_id??null,b.obligation_id??null,uid,b.obligation_id??null,uid,b.plan_id,b.category_id,b.obligation_id??null,b.obligation_id??null,b.obligation_id??null));if(!r.meta.changes)return json({error:parts.length?'Anggaran dan distribusi tidak tersimpan. Periksa rekening, sisa anggaran dan status periode.':'Kategori, kewajiban, atau periode tidak valid / sudah direncanakan'},409);
 }else{
 // Only a single, entirely allocated, unconfirmed distribution to an active account follows the budget.
 // Explicit additional allocations, partial and multi-account allocations retain their existing amounts.
 const sourceDetail=await db.prepare("SELECT c.kind FROM t_monthly_plan_detail d JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE d.user_id=? AND d.id=?").bind(uid,key).first();
 if(["OBLIGATION","SAVING","INVESTMENT"].includes(sourceDetail?.kind))return json({error:"Anggaran ini mengikuti transaksi atau alokasi dari menu terkait."},409);
 if(b.distribution_rows!==undefined)return await editPlanDistribution({db,uid,key,b,json});
 const expected=b.expected_planned_amount;
 if(expected!==undefined&&(!Number.isSafeInteger(expected)||expected<0))return json({error:'Nominal anggaran sebelumnya tidak valid'},400);
 const choice=b.sync_distribution;
 if(choice!==undefined&&(!choice||typeof choice.id!=='string'||!Number.isSafeInteger(choice.amount)||choice.amount<=0||parts.length))return json({error:'Pilihan sinkronisasi distribusi tidak valid'},400);
 const eligible="f.user_id=d.user_id AND f.plan_detail_id=d.id AND f.transferred_on IS NULL AND a.active=1 AND a.kind IN ('BANK','CASH','SAVING','INVESTMENT') AND c.kind!='INCOME' AND NOT EXISTS(SELECT 1 FROM t_fund_distribution z WHERE z.user_id=f.user_id AND z.plan_detail_id=f.plan_detail_id AND z.id<>f.id)";
 const full=!parts.length?await db.prepare("SELECT f.id,f.amount AS distribution_amount,d.planned_amount FROM t_monthly_plan_detail d JOIN t_fund_distribution f ON f.user_id=d.user_id AND f.plan_detail_id=d.id JOIN m_account a ON a.user_id=f.user_id AND a.id=f.account_id JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE d.user_id=? AND d.id=? AND "+eligible+(choice?" AND f.id=? AND f.amount=?":" AND d.planned_amount=f.amount")).bind(uid,key,...(choice?[choice.id,choice.amount]:[])).first():null;
 if(choice&&!full)return json({error:'Distribusi berubah atau sudah ditransfer. Muat ulang dan coba lagi.'},409);
 const updateBase="UPDATE t_monthly_plan_detail SET planned_amount=?,portfolio_allocation_json=CASE WHEN planned_amount=? THEN portfolio_allocation_json ELSE NULL END,notes=CASE WHEN ?=1 THEN ? ELSE notes END,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND (? IS NULL OR planned_amount=?) AND EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=t_monthly_plan_detail.user_id AND p.id=t_monthly_plan_detail.plan_id AND p.status!='CLOSED') AND ?>=COALESCE((SELECT SUM(amount) FROM t_transaction WHERE user_id=? AND plan_detail_id=?),0)";
 const baseArgs=[amount,amount,Object.hasOwn(b,'notes')?1:0,notes,uid,uid,key,expected??null,expected??null,amount,uid,key];
 let r;
 if(full&&(amount!==full.planned_amount||amount!==full.distribution_amount)){
  // Abort the entire batch on a stale snapshot; do not depend on cross-statement changes().
  const guard="d.planned_amount=? AND (? IS NULL OR d.planned_amount=?) AND EXISTS(SELECT 1 FROM t_monthly_plan p WHERE p.user_id=d.user_id AND p.id=d.plan_id AND p.status!='CLOSED') AND ?>=COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=d.user_id AND t.plan_detail_id=d.id),0) AND EXISTS(SELECT 1 FROM t_fund_distribution f JOIN m_account a ON a.user_id=f.user_id AND a.id=f.account_id JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE "+eligible+" AND f.id=? AND f.amount=?"+(amount===0?" AND NOT EXISTS(SELECT 1 FROM t_fund_transfer_audit au WHERE au.user_id=f.user_id AND au.distribution_id=f.id)":"")+")";
  const save=db.prepare("UPDATE t_monthly_plan_detail AS d SET planned_amount=CASE WHEN "+guard+" THEN ? ELSE NULL END,portfolio_allocation_json=CASE WHEN planned_amount=? THEN portfolio_allocation_json ELSE NULL END,notes=CASE WHEN ?=1 THEN ? ELSE notes END,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE d.user_id=? AND d.id=?").bind(full.planned_amount,expected??null,expected??null,amount,full.id,full.distribution_amount,amount,amount,Object.hasOwn(b,'notes')?1:0,notes,uid,uid,key);
  const sync=amount===0?db.prepare("DELETE FROM t_fund_distribution WHERE user_id=? AND id=? AND plan_detail_id=? AND transferred_on IS NULL AND amount=?").bind(uid,full.id,key,full.distribution_amount):db.prepare("UPDATE t_fund_distribution SET amount=?,changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND plan_detail_id=? AND transferred_on IS NULL AND amount=?").bind(amount,uid,uid,full.id,key,full.distribution_amount);
  try{const [a,z]=await db.batch([save,sync]);r=a;if(a.meta.changes!==1||z.meta.changes!==1)return json({error:'Anggaran atau distribusi berubah. Muat ulang dan coba lagi.'},409);}catch{return json({error:'Anggaran dan distribusi tidak tersimpan. Periksa realisasi, status transfer, atau periode.'},409);}
 }else{
  r=await saveDetail(db.prepare(updateBase+" AND ?>=COALESCE((SELECT SUM(amount) FROM t_fund_distribution WHERE user_id=? AND plan_detail_id=?),0)").bind(...baseArgs,amount,uid,key));
 }
 if(!r.meta.changes)return json({error:parts.length?'Anggaran dan distribusi tidak tersimpan. Periksa rekening, sisa anggaran dan status periode.':'Anggaran tidak boleh di bawah realisasi atau distribusi; data mungkin berubah atau terkunci'},409);
 }
 }
 return json({id:key},method==='POST'?201:200);
 }
 if(rest.length||!['categories','accounts'].includes(resource))return json({error:'Not found'},404);
 const table=resource==='categories'?'m_category':'m_account';
 if(request.method==='DELETE'){
 return await deleteMaster({db:env.DB,uid,resource,id,json});
 }
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'JSON required'},415);
 let b;try{const raw=await request.text();if(raw.length>16000)return json({error:'Too large'},413);b=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}
 if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.length>120)return json({error:'Invalid name'},400);
 const kinds=resource==='categories'?['INCOME','EXPENSE','SAVING','INVESTMENT','OBLIGATION']:['CASH','BANK','SAVING','INVESTMENT','CREDIT_CARD'];
 if(!kinds.includes(b.kind))return json({error:'Invalid kind'},400);
 if(request.method==='POST'&&id||request.method==='PATCH'&&!id)return json({error:'Invalid route'},400);
 const key=id||crypto.randomUUID();
 if(b.active!==undefined&&![0,1].includes(b.active))return json({error:'Status tidak valid'},400);
 const db=env.DB,name=b.name.trim();
 if(resource==='categories'){
 if(b.sort_order!==undefined&&(!Number.isSafeInteger(b.sort_order)||b.sort_order<1||b.sort_order>999999))return json({error:'Nomor urut harus 1–999999'},400);
 if(b.parent_id!=null&&typeof b.parent_id!=='string')return json({error:'Induk tidak valid'},400);
 const parent=b.parent_id||null;
 if(parent===key)return json({error:'Induk tidak valid'},400);
 const duplicate="NOT EXISTS(SELECT 1 FROM m_category d WHERE d.user_id=? AND d.kind=? AND d.parent_id IS ? AND lower(trim(d.name))=lower(?) AND d.id<>?)";
 const uniqueArgs=[uid,b.kind,parent,name,key];
 if(request.method==='POST'){
 const r=await db.prepare("INSERT INTO m_category(id,user_id,name,kind,parent_id,sort_order,created_by,changed_by) SELECT ?,?,?,?,?,?,?,? WHERE "+duplicate+" AND (? IS NULL OR EXISTS(SELECT 1 FROM m_category p WHERE p.user_id=? AND p.id=? AND p.parent_id IS NULL AND (p.kind=? OR (p.kind IN ('SAVING','INVESTMENT') AND ? IN ('SAVING','INVESTMENT'))) AND p.active=1))").bind(key,uid,name,b.kind,parent,b.sort_order??1,uid,uid,...uniqueArgs,parent,uid,parent,b.kind,b.kind).run();
 if(!r.meta.changes)return json({error:'Nama kategori sudah ada atau induk tidak aktif / tidak valid'},409);
 }else{
 const r=await db.prepare("UPDATE m_category SET name=?,active=COALESCE(?,active),sort_order=COALESCE(?,sort_order),changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND kind=? AND parent_id IS ? AND "+duplicate+" AND (COALESCE(?,active)=0 OR parent_id IS NULL OR EXISTS(SELECT 1 FROM m_category p WHERE p.user_id=m_category.user_id AND p.id=m_category.parent_id AND p.parent_id IS NULL AND (p.kind=m_category.kind OR (p.kind IN ('SAVING','INVESTMENT') AND m_category.kind IN ('SAVING','INVESTMENT'))) AND p.active=1)) AND (COALESCE(?,active)!=0 OR NOT EXISTS(SELECT 1 FROM m_category c WHERE c.user_id=m_category.user_id AND c.parent_id=m_category.id AND c.active=1))").bind(name,b.active??null,b.sort_order??null,uid,uid,key,b.kind,parent,...uniqueArgs,b.active??null,b.active??null).run();
 if(!r.meta.changes)return json({error:'Nama sudah ada, induk tidak aktif, subkategori masih aktif, atau perubahan struktur tidak diizinkan'},409);
 }
 }else{
 const opening=b.opening_balance??0,target=b.target_amount??null;
 const accountNumber=b.account_number===undefined?undefined:(b.account_number===null?'':String(b.account_number).trim());
 if(accountNumber!==undefined&&(accountNumber.length>40||!/^[0-9 -]*$/.test(accountNumber)))return json({error:'Nomor rekening maksimal 40 karakter dan hanya boleh angka, spasi, atau tanda hubung'},400);
 if(!Number.isSafeInteger(opening)||target!==null&&(!Number.isSafeInteger(target)||target<0))return json({error:'Nominal tidak valid'},400);
 const duplicate="NOT EXISTS(SELECT 1 FROM m_account d WHERE d.user_id=? AND d.kind=? AND lower(trim(d.name))=lower(?) AND d.id<>?)";
 const uniqueArgs=[uid,b.kind,name,key];
 if(request.method==='POST'){
 const r=await db.prepare("INSERT INTO m_account(id,user_id,name,kind,opening_balance,target_amount,account_number,created_by,changed_by) SELECT ?,?,?,?,?,?,?,?,? WHERE "+duplicate).bind(key,uid,name,b.kind,opening,target,accountNumber||null,uid,uid,...uniqueArgs).run();
 if(!r.meta.changes)return json({error:'Nama akun sudah ada untuk jenis ini'},409);
 }else{
 const r=await db.prepare("UPDATE m_account SET name=?,target_amount=?,account_number=COALESCE(?,account_number),active=COALESCE(?,active),changed_by=?,changed_on=CURRENT_TIMESTAMP WHERE user_id=? AND id=? AND kind=? AND opening_balance=? AND "+duplicate).bind(name,target,accountNumber===undefined?null:(accountNumber||''),b.active??null,uid,uid,key,b.kind,opening,...uniqueArgs).run();
 if(!r.meta.changes)return json({error:'Nama akun sudah ada atau perubahan struktur tidak diizinkan'},409);
 }
 }
 return json({id:key},request.method==='POST'?201:200);
 }
 const period=url.searchParams.get('period')||new Date().toISOString().slice(0,7);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return json({error:'Invalid period'},400);
 const [year,month]=period.split('-').map(Number);
 const end=year+'-'+String(month).padStart(2,'0')+'-31';
 const queries={annual:["SELECT substr(transaction_date,1,7) AS period,CASE WHEN kind='DEBT_PAYMENT' AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=t_transaction.user_id AND a.id=t_transaction.to_account_id AND a.kind='INVESTMENT') THEN 'INVESTMENT_INSTALLMENT' ELSE kind END AS kind,SUM(amount) AS amount,SUM(COALESCE(cost_basis,0)) AS cost_basis FROM t_transaction WHERE user_id=? AND transaction_date>=? AND transaction_date<=? GROUP BY period,2 ORDER BY period,2",[uid,year+'-01-01',year+'-12-31']], 'annual-plans':["SELECT p.month,c.kind,SUM(d.original_amount) AS original_amount,SUM(d.planned_amount) AS planned_amount FROM t_monthly_plan p JOIN t_monthly_plan_detail d ON d.user_id=p.user_id AND d.plan_id=p.id JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE p.user_id=? AND p.year=? AND NOT (COALESCE(d.notes,'')='Histori KPR · realisasi pembayaran tercatat' AND EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=d.user_id AND o.id=d.obligation_id AND o.kind='KPR')) GROUP BY p.month,c.kind ORDER BY p.month,c.kind",[uid,year]],reallocations:["SELECT r.id,r.from_detail_id,r.to_detail_id,r.amount,r.reason,r.created_on FROM t_budget_reallocation r JOIN t_monthly_plan_detail d ON d.user_id=r.user_id AND d.id=r.from_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE r.user_id=? AND p.year=? AND p.month=? ORDER BY r.created_on DESC,r.id",[uid,year,month]],'plan-details':["SELECT d.id,d.plan_id,d.category_id,d.obligation_id,d.original_amount,d.planned_amount,d.notes,d.portfolio_allocation_json FROM t_monthly_plan_detail d JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE d.user_id=? AND p.year=? AND p.month=? ORDER BY d.id",[uid,year,month]],plans:["SELECT id,year,month,status,carry_from_id,carry_amount,notes FROM t_monthly_plan WHERE user_id=? AND year=? AND month=?",[uid,year,month]],categories:["SELECT id,parent_id,name,kind,active,sort_order FROM m_category WHERE user_id=? ORDER BY sort_order,name,id",[uid]],accounts:["WITH incoming AS (SELECT to_account_id AS aid,MIN(transaction_date) AS first_date,SUM(CASE WHEN transaction_date<=? THEN amount ELSE 0 END) AS total FROM t_transaction WHERE user_id=? AND to_account_id IS NOT NULL GROUP BY to_account_id), outgoing AS (SELECT from_account_id AS aid,MIN(transaction_date) AS first_date,SUM(CASE WHEN transaction_date<=? THEN COALESCE(cost_basis,amount) ELSE 0 END) AS total FROM t_transaction WHERE user_id=? AND from_account_id IS NOT NULL GROUP BY from_account_id) SELECT a.id,a.name,a.kind,a.account_number,a.portfolio_type,a.portfolio_category_id,a.portfolio_notes,a.opening_balance,a.target_amount,a.active,CASE WHEN a.kind IN ('SAVING','INVESTMENT') AND MIN(substr(a.created_on,1,10),COALESCE(i.first_date,substr(a.created_on,1,10)),COALESCE(o.first_date,substr(a.created_on,1,10)))>? THEN 0 ELSE a.opening_balance END+COALESCE(i.total,0)-COALESCE(o.total,0) AS balance FROM m_account a LEFT JOIN incoming i ON i.aid=a.id LEFT JOIN outgoing o ON o.aid=a.id WHERE a.user_id=? ORDER BY a.name",[end,uid,end,uid,end,uid]],transactions:["SELECT id,transaction_date,kind,amount,category_id,plan_detail_id,obligation_id,from_account_id,to_account_id,cost_basis,installment_no,related_transaction_id,split_id,notes,payment_method_id,payment_method_name,EXISTS(SELECT 1 FROM t_transaction z WHERE z.user_id=t_transaction.user_id AND z.related_transaction_id=t_transaction.id) AS has_related FROM t_transaction WHERE user_id=? AND transaction_date BETWEEN ? AND ? ORDER BY transaction_date DESC,id",[uid,period+'-01',end]],obligations:["WITH tx AS (SELECT obligation_id,MIN(transaction_date) AS first_date,SUM(CASE WHEN kind IN ('DEBT_PAYMENT','RECEIVABLE_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT') THEN amount ELSE 0 END) AS paid,SUM(CASE WHEN kind IN ('DEBT_PAYMENT','RECEIVABLE_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT') AND transaction_date<=? THEN amount ELSE 0 END) AS paid_period,SUM(CASE WHEN kind IN ('DEBT_PAYMENT','RECEIVABLE_PAYMENT','KPR_PAYMENT','CREDIT_CARD_PAYMENT') AND transaction_date BETWEEN ? AND ? THEN amount ELSE 0 END) AS paid_month FROM t_transaction WHERE user_id=? AND obligation_id IS NOT NULL GROUP BY obligation_id) SELECT o.id,o.kind,o.name,o.account_id,(SELECT a.portfolio_category_id FROM m_account a WHERE a.user_id=o.user_id AND a.id=o.account_id) AS portfolio_category_id,o.principal,o.start_date,o.due_date,o.installment_amount,o.tenor,o.opening_paid_installments,o.status,o.notes,(tx.obligation_id IS NOT NULL) OR EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE d.user_id=o.user_id AND d.obligation_id=o.id) OR EXISTS(SELECT 1 FROM t_obligation_split s WHERE s.user_id=o.user_id AND (s.obligation_id=o.id OR s.receivable_id=o.id)) AS has_links,COALESCE((SELECT SUM(s.amount) FROM t_obligation_split s WHERE s.user_id=o.user_id AND s.obligation_id=o.id AND s.is_self=0),0) AS other_amount,COALESCE(tx.paid,0) AS paid_amount,COALESCE(tx.paid_period,0) AS paid_amount_period,COALESCE(tx.paid_month,0) AS paid_amount_month,COALESCE(o.start_date,MIN(substr(o.created_on,1,10),COALESCE(tx.first_date,substr(o.created_on,1,10)),COALESCE(o.due_date,substr(o.created_on,1,10)))) AS effective_date FROM t_obligation o LEFT JOIN tx ON tx.obligation_id=o.id WHERE o.user_id=? ORDER BY o.due_date",[end,period+'-01',end,uid,uid]]};
 queries['bill-items']=["SELECT s.id,s.obligation_id,s.participant_name,s.description,s.amount FROM t_obligation_split s WHERE s.user_id=? AND s.is_self=1 ORDER BY s.created_on,s.id",[uid]];
 queries['obligation-splits']=["SELECT s.obligation_id,s.receivable_id,s.participant_name,s.amount,COALESCE((SELECT SUM(t.amount) FROM t_transaction t WHERE t.user_id=s.user_id AND t.obligation_id=s.receivable_id AND t.kind='RECEIVABLE_PAYMENT' AND t.transaction_date<=?),0) AS paid_amount FROM t_obligation_split s WHERE s.user_id=? AND s.is_self=0 ORDER BY s.created_on,s.id",[end,uid]];
 queries['mortgage-installments']=["SELECT t.obligation_id,t.installment_no,SUM(t.amount) AS paid_amount FROM t_transaction t JOIN t_obligation o ON o.user_id=t.user_id AND o.id=t.obligation_id WHERE t.user_id=? AND t.kind='KPR_PAYMENT' AND o.kind='KPR' AND t.installment_no>o.opening_paid_installments AND t.installment_no<=o.tenor GROUP BY t.obligation_id,t.installment_no ORDER BY t.obligation_id,t.installment_no",[uid]];
 queries['annual-distributions']=["SELECT p.month,SUM(f.amount) AS allocated,SUM(CASE WHEN f.transferred_on IS NOT NULL THEN f.amount ELSE 0 END) AS transferred FROM t_fund_distribution f JOIN t_monthly_plan_detail d ON d.user_id=f.user_id AND d.id=f.plan_detail_id JOIN t_monthly_plan p ON p.user_id=d.user_id AND p.id=d.plan_id WHERE f.user_id=? AND p.year=? GROUP BY p.month ORDER BY p.month",[uid,year]];
 if(route==='transactions'&&url.searchParams.get('scope')==='assets'){
 const [base,args]=queries.transactions;
 const sql=base.replace("SELECT id,","SELECT (SELECT ab.account_id FROM t_asset_deposit_bank ab WHERE ab.user_id=t_transaction.user_id AND ab.transaction_id=t_transaction.id) AS asset_bank_id,id,").replace(' ORDER BY transaction_date DESC,id'," AND (kind IN ('SAVING_DEPOSIT','SAVING_WITHDRAWAL','INVESTMENT_BUY','INVESTMENT_SELL') OR (kind='DEBT_PAYMENT' AND EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=t_transaction.user_id AND a.id=t_transaction.to_account_id AND a.kind IN ('SAVING','INVESTMENT'))) OR EXISTS(SELECT 1 FROM t_monthly_plan_detail d JOIN m_category c ON c.user_id=d.user_id AND c.id=d.category_id WHERE d.user_id=t_transaction.user_id AND d.id=t_transaction.plan_detail_id AND c.kind IN ('SAVING','INVESTMENT'))) ORDER BY transaction_date DESC,id");
 return json({data:(await env.DB.prepare(sql).bind(...args).all()).results});
 }
 if(route==='transactions'&&url.searchParams.has('history')){
 const scope=url.searchParams.get('history'),page=Number(url.searchParams.get('page')||0);
 if(!['DEBT','CARD'].includes(scope)||!Number.isSafeInteger(page)||page<0||page>10000)return json({error:'Halaman riwayat tidak valid'},400);
 const [base,args]=queries.transactions,filter=scope==='CARD'?"kind='CREDIT_CARD_PAYMENT'":"kind IN ('DEBT_PAYMENT','RECEIVABLE_PAYMENT')";
 const sql=base.replace(' ORDER BY transaction_date DESC,id',' AND '+filter+' ORDER BY transaction_date DESC,id')+' LIMIT 51 OFFSET ?';
 const r=await env.DB.prepare(sql).bind(...args,page*50).all();return json({data:{rows:r.results.slice(0,50),has_more:r.results.length>50,page}});
 }
 const q=Object.hasOwn(queries,route)?queries[route]:null;if(!q)return json({error:'Not found'},404);
 const result=await env.DB.prepare(q[0]).bind(...q[1]).all();return json({data:result.results});
 }catch(e){return isCarryProtected(e)?json({error:carryProtectedMessage,code:'CARRY_PROTECTED'},409):json({error:'Request failed'},500)}
}

