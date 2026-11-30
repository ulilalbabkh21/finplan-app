// Shared eligibility for master data UI and atomic hard DELETE. Never cascade history.
const categoryGuard=[
 "NOT EXISTS(SELECT 1 FROM m_category c WHERE c.user_id=m_category.user_id AND c.parent_id=m_category.id)",
 "NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d WHERE d.user_id=m_category.user_id AND d.category_id=m_category.id)",
 "NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=m_category.user_id AND t.category_id=m_category.id)",
 "NOT EXISTS(SELECT 1 FROM m_allocation_rule r WHERE r.user_id=m_category.user_id AND r.category_id=m_category.id)",
 "NOT EXISTS(SELECT 1 FROM m_distribution_default f WHERE f.category_id=m_category.id)",
 "NOT EXISTS(SELECT 1 FROM m_account a WHERE a.user_id=m_category.user_id AND a.portfolio_category_id=m_category.id)"
].join(" AND ");
const accountGuard=[
 "NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=m_account.user_id AND t.from_account_id=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM t_transaction t WHERE t.user_id=m_account.user_id AND t.to_account_id=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM t_obligation o WHERE o.user_id=m_account.user_id AND o.account_id=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM m_allocation_rule r WHERE r.user_id=m_account.user_id AND r.account_id=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM m_distribution_default f WHERE f.account_id=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM t_fund_distribution f WHERE f.account_id=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM t_fund_transfer_audit f WHERE f.account_id=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM t_monthly_plan_detail d,json_each(CASE WHEN json_valid(d.portfolio_allocation_json) THEN d.portfolio_allocation_json ELSE '[]' END) j WHERE d.user_id=m_account.user_id AND json_extract(j.value,'$.portfolio_id')=m_account.id)",
 "NOT EXISTS(SELECT 1 FROM m_user_setting s,json_each(CASE WHEN json_valid(s.asset_allocation_json) THEN s.asset_allocation_json ELSE '[]' END) j WHERE s.user_id=m_account.user_id AND json_extract(j.value,'$.portfolio_id')=m_account.id)"
].join(" AND ");
function config(resource){
 if(resource==='categories')return {table:'m_category',guard:categoryGuard,scope:''};
 if(resource==='accounts'||resource==='portfolios')return {table:'m_account',guard:accountGuard,scope:resource==='portfolios'?" AND kind IN ('SAVING','INVESTMENT')":''};
 return null;
}
export async function masterUsage({db,uid,resource,json}){
 const c=config(resource);
 if(!c)return json({error:'Master data tidak ditemukan'},404);
 const rows=await db.prepare("SELECT id,CASE WHEN "+c.guard+" THEN 1 ELSE 0 END AS can_delete FROM "+c.table+" WHERE user_id=?"+c.scope).bind(uid).all();
 return json({data:rows.results});
}
export async function deleteMaster({db,uid,resource,id,json}){
 const c=config(resource);
 if(!c||!id)return json({error:'Data tidak ditemukan'},400);
 const r=await db.prepare("DELETE FROM "+c.table+" WHERE user_id=? AND id=?"+c.scope+" AND "+c.guard).bind(uid,id).run();
 return r.meta.changes?json({ok:true}):json({error:'Data tidak ditemukan atau masih digunakan. Nonaktifkan jika tidak digunakan lagi.'},409);
}
