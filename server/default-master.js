const kinds=['INCOME','EXPENSE','OBLIGATION','SAVING','INVESTMENT'];
const groups=['CATEGORY','PORTFOLIO','BANK','PAYMENT'];
const assets=['SAVING','INVESTMENT'];
const report=(json,error,status=400)=>json({error},status);
export async function defaultMasterRoute({request,db,uid,role,route,json}){
 const admin=route.startsWith('settings/admin/'),base=admin?'settings/admin/default-master':'settings/master-reference',id=route.slice(base.length+1)||null,method=request.method;
 if(admin&&role!=='ADMIN')return report(json,'Akses khusus admin.',403);
 if(route!==base&&(!route.startsWith(base+'/')||!id||id.includes('/')))return report(json,'Master tidak ditemukan.',404);
 if(!admin&&id==='import-defaults'&&method==='POST'){
  const b=await request.json().catch(()=>null);
  if(!['BANK','PAYMENT'].includes(b?.group_code))return report(json,'Jenis referensi tidak valid.');
  const r=await db.prepare("INSERT INTO m_master_reference(id,user_id,group_code,name,sort_order,active) SELECT lower(hex(randomblob(16))),?,d.group_code,d.name,d.sort_order,1 FROM s_default_master d WHERE d.group_code=? AND d.active=1 AND NOT EXISTS(SELECT 1 FROM m_master_reference u WHERE u.user_id=? AND u.group_code=d.group_code AND lower(trim(u.name))=lower(trim(d.name))) ON CONFLICT DO NOTHING").bind(uid,b.group_code,uid).run();
  return json({ok:true,added:r.meta.changes});
 }
 if(method==='GET'&&!id)return json({data:(await (admin?db.prepare('SELECT * FROM s_default_master ORDER BY group_code,sort_order,id').bind():db.prepare('SELECT id,group_code,name,sort_order,active FROM m_master_reference WHERE user_id=? ORDER BY group_code,sort_order,id').bind(uid)).all()).results});
 if(!['POST','PATCH','DELETE'].includes(method)||(method==='POST')===!!id)return report(json,'Metode tidak tersedia.',405);
 if(method==='DELETE'){
  const stmt=admin?db.prepare('DELETE FROM s_default_master WHERE id=? AND NOT EXISTS(SELECT 1 FROM s_default_master c WHERE c.parent_id=?)').bind(id,id):db.prepare('DELETE FROM m_master_reference WHERE user_id=? AND id=?').bind(uid,id);
  const r=await stmt.run();return r.meta.changes?json({ok:true}):report(json,'Data tidak ditemukan atau masih memiliki relasi.',409);
 }
 const b=await request.json().catch(()=>null);
 if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.trim().length>120||!Number.isInteger(b.sort_order)||b.sort_order<1||b.sort_order>999999||![0,1].includes(b.active)||!(admin?groups:['BANK','PAYMENT']).includes(b.group_code))return report(json,'Data master tidak valid.');
 const key=id||crypto.randomUUID(),name=b.name.trim(),group=b.group_code;
 let stmt;
 if(admin){
  const kind=['CATEGORY','PORTFOLIO'].includes(group)?b.kind:null,parent=['CATEGORY','PORTFOLIO'].includes(group)?b.parent_id||null:null;
  if(group==='CATEGORY'&&!kinds.includes(kind)||group==='PORTFOLIO'&&(!assets.includes(kind)||!parent))return report(json,'Jenis atau kategori tidak valid.');
  const ptype=group==='PORTFOLIO'?(kind==='SAVING'?'TABUNGAN':'LAINNYA'):null;
  // Parent must be a category of the same kind; category hierarchy only two levels.
  const guard="(? IS NULL OR EXISTS(SELECT 1 FROM s_default_master p WHERE p.id=? AND p.group_code='CATEGORY' AND p.kind=? AND p.id<>? AND (?='PORTFOLIO' AND p.parent_id IS NOT NULL OR ?='CATEGORY' AND p.parent_id IS NULL))) AND (?<>'CATEGORY' OR ? IS NULL OR NOT EXISTS(SELECT 1 FROM s_default_master p WHERE p.group_code='PORTFOLIO' AND p.parent_id=?))";
  const args=[parent,parent,kind,key,group,group,group,parent,parent];
  // Group, kind, parent are immutable once created to preserve dependent templates.
  stmt=id?db.prepare('UPDATE s_default_master SET name=?,sort_order=?,active=? WHERE id=? AND group_code=? AND kind IS ? AND parent_id IS ?').bind(name,b.sort_order,b.active,key,group,kind,parent):db.prepare('INSERT INTO s_default_master(id,group_code,name,kind,parent_id,portfolio_type,sort_order,active) SELECT ?,?,?,?,?,?,?,? WHERE '+guard).bind(key,group,name,kind,parent,ptype,b.sort_order,b.active,...args);
 }else{
  stmt=id?db.prepare('UPDATE m_master_reference SET name=?,sort_order=?,active=? WHERE user_id=? AND id=? AND group_code=?').bind(name,b.sort_order,b.active,uid,key,group):db.prepare('INSERT INTO m_master_reference(id,user_id,group_code,name,sort_order,active) VALUES(?,?,?,?,?,?)').bind(key,uid,group,name,b.sort_order,b.active);
 }
 try{const r=await stmt.run();return r.meta.changes?json({id:key},id?200:201):report(json,'Data tidak ditemukan atau struktur tidak valid.',409);}
 catch(e){if(/UNIQUE|constraint/i.test(String(e)))return report(json,'Nama sudah ada atau relasi tidak valid.',409);throw e;}
}
