const groups=[['CATEGORY','Kategori & subkategori'],['PORTFOLIO','Portofolio'],['BANK','Referensi bank'],['PAYMENT','Metode pembayaran']];
const kinds=[['INCOME','Pendapatan'],['EXPENSE','Pengeluaran'],['OBLIGATION','Kewajiban'],['SAVING','Tabungan'],['INVESTMENT','Investasi']];
export function masterCatalog({admin,api,dialog,field,select,esc,notify}){
 const path=admin?'settings/admin/default-master':'settings/master-reference',groupList=admin?groups:groups.slice(2),opts=a=>a.map(([id,name])=>({id,name}));
 let group=groupList[0][0];
 const show=async()=>{
  try{
   const all=await api(path),matches=all.filter(x=>x.group_code===group);
   const parentName=x=>all.find(p=>p.id===x.parent_id)?.name||'';
   const d=dialog(admin?'Default Master Data':'Referensi pribadi','<p class="muted">'+(admin?'Perubahan hanya berlaku untuk akun baru yang belum diinisialisasi.':'Daftar referensi milikmu sendiri. Tidak membuat rekening atau transaksi.')+'</p>'+select('group_filter','Jenis master',opts(groupList),group)+'<p>'+matches.length+' data</p><button type="button" data-add>+ Tambah</button>'+(!admin?'<button type="button" data-import>Salin referensi default</button>':'')+'<div class="settings-admin-users">'+matches.map(x=>'<div class="settings-session"><strong>'+esc(x.name)+'</strong><small>'+esc([kinds.find(k=>k[0]===x.kind)?.[1],parentName(x),x.active?'Aktif':'Nonaktif'].filter(Boolean).join(' · '))+'</small><div class="category-actions"><button type="button" data-edit="'+esc(x.id)+'">Ubah</button><button type="button" data-delete="'+esc(x.id)+'">Hapus</button></div></div>').join('')+'</div>',async()=>{});
   d.querySelector('button:not([type])').hidden=true;d.querySelector('[data-cancel]').textContent='Tutup';
   d.querySelector('[name=group_filter]').onchange=e=>{group=e.target.value;d.close();show();};
   const edit=x=>{
    d.close();
    const isCat=group==='CATEGORY',isPortfolio=group==='PORTFOLIO',struct=isCat||isPortfolio;
    const f=dialog(x?'Ubah master':'Tambah master',field('name','Nama','text',x?.name||'')+(struct?select('kind','Jenis',opts(isPortfolio?kinds.slice(3):kinds),x?.kind|| (isPortfolio?'SAVING':'INCOME'))+select('parent_id',isPortfolio?'Subkategori anggaran':'Kategori induk',[]):'')+'<label>Urutan<input name="sort_order" type="number" min="1" max="999999" required value="'+(x?.sort_order||Math.max(0,...matches.map(r=>r.sort_order))+1)+'"></label>'+select('active','Status',opts([['1','Aktif'],['0','Nonaktif']]),String(x?.active??1)),async v=>{
     await api(path+(x?'/'+x.id:''),x?'PATCH':'POST',{group_code:group,name:v.name,kind:x?.kind||v.kind||null,parent_id:x?x.parent_id:v.parent_id||null,sort_order:Number(v.sort_order),active:Number(v.active)});
    });
    if(struct){const k=f.querySelector('[name=kind]'),p=f.querySelector('[name=parent_id]');const update=()=>{const chosen=x?.parent_id||p.value;p.replaceChildren(new Option(isPortfolio?'Pilih subkategori':'Kategori utama',''),...all.filter(c=>c.group_code==='CATEGORY'&&c.kind===k.value&&(isPortfolio?!!c.parent_id:!c.parent_id)).map(c=>new Option(c.name,c.id)));p.value=chosen||'';p.required=isPortfolio;};update();k.onchange=update;if(x){k.disabled=true;p.disabled=true;}}
    f.addEventListener('close',()=>show(),{once:true});
   };
   d.querySelector('[data-add]').onclick=()=>edit();
   const imp=d.querySelector('[data-import]');if(imp)imp.onclick=()=>{d.close();const f=dialog('Salin referensi default','<p>Tambahkan referensi default yang belum ada. Nama dan status referensi yang sudah ada tidak diubah.</p>',()=>api(path+'/import-defaults','POST',{group_code:group}));f.addEventListener('close',()=>show(),{once:true});};
   d.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>edit(matches.find(x=>x.id===b.dataset.edit)));
   d.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{const x=matches.find(x=>x.id===b.dataset.delete);d.close();const f=dialog('Hapus master','<p>Hapus '+esc(x.name)+'? '+(admin?'Salinan pengguna yang sudah ada tidak berubah.':'')+'</p>',()=>api(path+'/'+x.id,'DELETE'));f.addEventListener('close',()=>show(),{once:true});});
  }catch(e){notify(e.message,'error');}
 };
 return show;
}
