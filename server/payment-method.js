// A transaction keeps the selected method's display name as a historical snapshot.
// The reference can later be renamed, disabled, or deleted without changing history.
export async function resolvePaymentMethod({db,uid,method,id,body}){
 const patch=method==='PATCH',key=patch?id:body.idempotency_key;
 const field=patch?'id':'idempotency_key';
 const old=await db.prepare('SELECT payment_method_id,payment_method_name FROM t_transaction WHERE user_id=? AND '+field+'=?').bind(uid,key).first();
 const requested=patch&&!Object.hasOwn(body,'payment_method_id')?old?.payment_method_id??null:body.payment_method_id??null;
 if(requested!==null&&(typeof requested!=='string'||!requested||requested.length>200))return {error:'Metode pembayaran tidak valid.',status:400};
 if(old&&old.payment_method_id===requested)return {id:requested,name:old.payment_method_name,guard:' AND EXISTS(SELECT 1 FROM t_transaction WHERE user_id=? AND '+field+'=? AND payment_method_id IS ? AND payment_method_name IS ?)',args:[uid,key,requested,old.payment_method_name]};
 if(requested===null)return {id:null,name:null,guard:'',args:[]};
 const ref=await db.prepare("SELECT name FROM m_master_reference WHERE user_id=? AND id=? AND group_code='PAYMENT' AND active=1").bind(uid,requested).first();
 if(!ref)return {error:'Metode pembayaran tidak aktif atau tidak ditemukan.',status:409};
 return {id:requested,name:ref.name,guard:" AND EXISTS(SELECT 1 FROM m_master_reference WHERE user_id=? AND id=? AND group_code='PAYMENT' AND active=1 AND name=?)",args:[uid,requested,ref.name]};
}
