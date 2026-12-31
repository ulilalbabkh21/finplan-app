import {masterCatalog} from './default-master-view.js?v=20270101-master-v1';
import {brandCopy,displayStamp,roleLabel,statusLabel} from "./ui-standard.js?v=20261130-ui-v1";
import {makeWorkbook,downloadFile} from './settings-export.js?v=20261130-settings-v1';
export const SETTINGS_VERSION='2026.11.30 · Pengaturan';
let usersOffset=0;
export function applyTheme(theme='LIGHT'){
 const dark=theme==='DARK'||theme==='SYSTEM'&&matchMedia('(prefers-color-scheme: dark)').matches;
 document.documentElement.dataset.finTheme=dark?'dark':'light';
 document.documentElement.dataset.finThemeMode=theme;
}
if(typeof window!=='undefined'&&typeof matchMedia==='function')matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>applyTheme(document.documentElement.dataset.finThemeMode||'LIGHT'));
const yn=(name,label,on)=>'<label class="settings-check"><input type="checkbox" name="'+name+'" '+(on?'checked':'')+'> <span>'+label+'</span></label>';
async function avatarFrom(file){
 if(!file||!file.size)throw Error('Pilih gambar terlebih dahulu.');
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5000000)throw Error('Gunakan JPG, PNG, atau WebP maksimal 5 MB.');
 const bitmap=await createImageBitmap(file),canvas=document.createElement('canvas'),scale=Math.min(1,192/Math.max(bitmap.width,bitmap.height));
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 return canvas.toDataURL('image/jpeg',0.78);
}
export function maintenancePage(root,message,retry,login,esc,icon){
 document.querySelectorAll('dialog[open]').forEach(d=>d.close());
 root.innerHTML='<main class="maintenance fin-maintenance"><div class="brand">finplan.<small>FINANCIAL PLANNING</small></div><section><div class="maint-symbol">'+icon('settings')+'</div><small>PEMELIHARAAN SISTEM</small><h1>FinPlan sedang berbenah!</h1><p>'+esc(message||'Kami sedang meningkatkan layanan FinPlan.')+'</p><button type="button" id="retry-maintenance">'+icon('refresh')+' Coba lagi</button><button type="button" class="maint-admin" id="maintenance-admin">'+icon('person')+' Masuk sebagai admin</button></section><footer class="ui-brand">'+brandCopy()+'</footer></main>';
 root.querySelector('#retry-maintenance').onclick=retry;root.querySelector('#maintenance-admin').onclick=login;
}
export async function renderSettings({settings,api,actions,dialog,field,select,esc,icon,notify}){
 const {profile:p,preferences:v,system}=settings,admin=p.role==='ADMIN';
 const status=(t,on)=>'<span class="settings-status '+(on?'on':'off')+'">'+esc(t)+'</span>';
 const opts=a=>a.map(([id,name])=>({id,name}));
 const tz=opts([['Asia/Jakarta','WIB · Asia/Jakarta'],['Asia/Makassar','WITA · Asia/Makassar'],['Asia/Jayapura','WIT · Asia/Jayapura']]);
 const save=patch=>api('settings/preferences','PATCH',patch);
 const refs=masterCatalog({admin:false,api,dialog,field,select,esc,notify});
 const row=(key,glyph,title,note,fn,extra='')=>{actions[key]=fn;return '<button type="button" class="settings-row '+extra+'" data-action="'+key+'"><span class="settings-icon">'+icon(glyph)+'</span><span class="settings-copy"><strong>'+esc(title)+'</strong><small>'+esc(note)+'</small></span>'+icon('chevron')+'</button>'};
 const group=(name,body)=>'<section class="settings-group"><h2>'+esc(name)+'</h2><div class="settings-list">'+body+'</div></section>';
 const infoDialog=(title,body)=>{const d=dialog(title,body,async()=>{});d.querySelector('button:not([type])').textContent='Tutup';d.querySelector('[data-cancel]').hidden=true;return d;};
 const editProfile=()=>dialog('Profil saya',field('name','Nama lengkap','text',p.name)+select('timezone','Zona waktu',tz,p.timezone)+'<p class="muted">Email: '+esc(p.email)+' (identitas akun)</p>',x=>api('profile','PATCH',x));
 const editPhoto=()=>dialog('Foto profil','<label>Foto profil<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required></label><small>Maksimal 5 MB, disimpan sebagai foto kecil.</small>',async x=>save({avatar:await avatarFrom(x.photo)}));
 const pref=()=>dialog('Preferensi keuangan','<label>Mata uang<input value="Rupiah (IDR)" readonly></label><label>Tanggal mulai rencana<input name="start_day" type="number" min="1" max="31" required value="'+v.start_day+'"></label><small>Tanggal pengingat perencanaan; pembukuan tetap mengikuti bulan kalender.</small>'+yn('previous_amount','Gunakan nominal bulan sebelumnya',v.previous_amount)+yn('carry_suggestion','Tampilkan opsi membawa sisa dana',v.carry_suggestion)+'<small>Sisa dana tetap memerlukan konfirmasi agar tidak mengubah anggaran tanpa persetujuan.</small>',x=>save({start_day:Number(x.start_day),previous_amount:x.previous_amount==='on',carry_suggestion:x.carry_suggestion==='on'}));
 const themes={LIGHT:'Terang',DARK:'Gelap',SYSTEM:'Ikuti perangkat'};
 const theme=()=>dialog('Tampilan aplikasi',select('theme','Tema',Object.entries(themes).map(([id,name])=>({id,name})),v.theme),x=>save({theme:x.theme}));
 const notifications=()=>dialog('Notifikasi dalam aplikasi',yn('remind_planning','Rencana bulanan',v.remind_planning)+yn('remind_mortgage','Cicilan KPR',v.remind_mortgage)+yn('remind_debt','Cicilan dan utang',v.remind_debt)+yn('remind_card','Tagihan kartu kredit',v.remind_card)+'<small>Pengingat muncul di Beranda untuk tagihan mendekati jatuh tempo atau terlambat. Belum mengirim email atau notifikasi perangkat.</small>',x=>save(Object.fromEntries(['remind_planning','remind_mortgage','remind_debt','remind_card'].map(k=>[k,x[k]==='on']))));
 const changePassword=()=>dialog('Ubah kata sandi',field('current_password','Kata sandi saat ini','password')+field('password','Kata sandi baru (minimal 6 karakter)','password')+field('confirm','Konfirmasi kata sandi','password')+'<small>Setelah berhasil, semua sesi masuk akan berakhir.</small>',async x=>{if(x.password.length<6)throw Error('Kata sandi minimal 6 karakter.');if(x.password!==x.confirm)throw Error('Konfirmasi kata sandi tidak sesuai');await api('auth/change-password','POST',{current_password:x.current_password,password:x.password});});
 const time=t=>displayStamp(t,p.timezone||"Asia/Jakarta");
 const safely=fn=>async()=>{try{await fn()}catch(e){notify(e.message||"Permintaan gagal.","error")}};
 const sessions=safely(async()=>{const list=await api('settings/sessions');infoDialog('Sesi masuk aktif','<p>'+list.length+' sesi aktif</p>'+list.map(s=>'<div class="settings-session"><strong>'+esc(s.current?'Perangkat ini':'Sesi lain')+'</strong><small>Masuk '+esc(time(s.created_on))+' · berakhir '+esc(time(s.expires_on))+'</small></div>').join('')+'<p>Gunakan Keluar dari semua perangkat untuk mengakhiri sesi.</p>');});
 const logoutAll=()=>dialog('Keluar dari semua perangkat','<p>Semua sesi akunmu akan berakhir, termasuk perangkat ini. Kamu bisa masuk kembali.</p>',()=>api('settings/logout-all','POST',{}));
 const download=format=>safely(async()=>{let b;try{b=await api('settings/export')}catch(e){if(e.status!==413)throw e;notify('Data cukup banyak, cadangan diambil bertahap. Hindari mengubah data selama ekspor.','info');const manifest=await api('settings/export?manifest=1');b={...manifest,tables:{},snapshot_mode:'paged_non_atomic'};let total=0;for(const table of manifest.tables){let cursor=0;b.tables[table]=[];do{const page=await api('settings/export-page?table='+encodeURIComponent(table)+'&cursor='+cursor);b.tables[table].push(...page.rows);total+=page.rows.length;if(total>50000)throw Error('Cadangan terlalu besar untuk satu file. Hubungi pengelola.');cursor=page.next;}while(cursor!==null);}}const day=new Date().toISOString().slice(0,10);downloadFile(format==='xlsx'?makeWorkbook(b):new Blob([JSON.stringify(b,null,2)],{type:'application/json'}),'finplan-'+day+'.'+format);notify("File siap diunduh.","success");});
 const reset=safely(async()=>{const info=await api('settings/reset-preview');if(!info.allowed){infoDialog('Reset data transaksi','<p>Transaksi tercatat: '+info.total+'.</p><p>Reset hanya tersedia bila semua transaksi mandiri dan tidak ada relasi ke rekening, anggaran, KPR, utang, aset, atau periode terkunci.</p><p>Transaksi terkait: '+info.linked+' · Periode dana dibawa: '+info.carry+'. Jika data melebihi batas reset aman, hubungi pengelola. Tidak ada data yang dihapus.</p>');return;}
 dialog('Reset seluruh transaksi mandiri','<p class="settings-danger-text">Sebanyak '+info.total+' transaksi akan dihapus permanen. Master kategori, rekening, dan kewajiban tidak dihapus.</p><label class="settings-check"><input type="checkbox" name="backup" required> Saya sudah mengunduh cadangan JSON.</label>'+field('password','Kata sandi saat ini','password')+field('confirmation','Ketik RESET TRANSAKSI','text'),x=>api('settings/reset-transactions','POST',{password:x.password,confirmation:x.confirmation,backup:x.backup==='on',expected_count:info.total,expected_snapshot:info.snapshot}));});
 const about=()=>infoDialog('Tentang FinPlan','<div class="settings-about"><strong>FinPlan</strong><p>'+SETTINGS_VERSION+'</p><p>Rencanakan hari ini, wujudkan masa depan.</p><div class="ui-brand">'+brandCopy()+'</div></div>');
 const logout=()=>dialog('Keluar dari akun','<p>Keluar dari FinPlan sekarang?</p>',()=>api('auth/logout','POST',{}));
 let html='<div class="settings-page"><section class="settings-hero"><div class="settings-avatar">'+(v.avatar?'<img src="'+esc(v.avatar)+'" alt="Foto profil">':icon('person'))+'</div><div><small>AKUN PRIBADI</small><h2>'+esc(p.name)+'</h2><p>'+esc(p.email)+'</p>'+status(admin?'Pemilik Aplikasi':'Akun aktif',true)+'</div></section>'+
 group('Profil saya',row('setting-profile','person','Ubah profil','Nama, email dan zona waktu',editProfile)+row('setting-photo','edit','Foto profil',v.avatar?'Ubah foto profil':'Tambahkan foto profil',editPhoto)+(v.avatar?row('setting-photo-remove','trash','Hapus foto','Gunakan ikon profil standar',()=>dialog('Hapus foto profil','<p>Hapus foto profil saat ini?</p>',()=>save({avatar:''}))):''))+
 group('Personalisasi',row('setting-finance','settings','Preferensi keuangan','Rupiah, tanggal mulai, nominal dan sisa anggaran',pref)+row('setting-theme','eye','Tampilan aplikasi',themes[v.theme]||'Terang',theme)+row('setting-notify','bell','Notifikasi','Pengingat perencanaan dan pembayaran',notifications))+
 group('Keamanan akun',row('setting-password','edit','Ubah kata sandi','Amankan akunmu',changePassword)+row('setting-sessions','history','Sesi masuk','Lihat sesi aktif',sessions)+row('setting-logout-all','power','Keluar dari semua perangkat','Akhiri seluruh sesi masuk',logoutAll))+
 group('Pengelolaan data',row('setting-reference','database','Referensi pribadi','Kelola referensi bank dan metode pembayaran',refs)+row('setting-excel','download','Unduh Excel','Unduh data keuangan dalam format XLSX',download('xlsx'))+row('setting-backup','database','Cadangkan data','Unduh salinan JSON akunmu',download('json'))+row('setting-reset','trash','Reset data transaksi','Dengan konfirmasi kata sandi dan pemeriksaan relasi',reset,'danger'));
 if(admin){
  const active=!!system.maintenance_enabled;
  const maintenance=()=>dialog(active?'Nonaktifkan pemeliharaan':'Aktifkan pemeliharaan','<p>'+(active?'Semua pengguna aktif dapat kembali mengakses FinPlan.':'Seluruh pengguna biasa akan diblokir. Admin tetap dapat masuk dan mengakses sistem.')+'</p><label>Pesan pemeliharaan<textarea name="message" maxlength="500" required>'+esc(system.maintenance_message)+'</textarea></label><label class="settings-check"><input type="checkbox" name="confirm" required> Saya memahami dampak perubahan status.</label>',x=>{if(x.confirm!=='on')throw Error('Konfirmasi terlebih dahulu');return api('settings/admin/maintenance','PATCH',{enabled:!active,expected:active,message:x.message})});
  const users=safely(async()=>{
    const r=await api('settings/admin/users?offset='+usersOffset);
    const d=dialog('Manajemen pengguna','<p>'+r.total+' akun terdaftar · '+(r.offset+1)+'–'+Math.min(r.offset+r.users.length,r.total)+'</p><div class="settings-admin-users">'+r.users.map(u=>'<div class="settings-session"><strong>'+esc(u.name)+'</strong><small>'+esc(u.email)+' · '+esc(roleLabel(u.role))+' · '+esc(statusLabel(u.status))+'</small></div>').join('')+'</div><label>Pilih akun pengguna<select name="user_id"><option value="">Pilih pengguna</option>'+r.users.filter(u=>u.role==='USER'&&['ACTIVE','INACTIVE'].includes(u.status)).map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name+' · '+u.email+' · '+statusLabel(u.status))+'</option>').join('')+'</select></label><label>Perubahan<select name="status"><option value="INACTIVE">Nonaktifkan</option><option value="ACTIVE">Aktifkan</option></select></label><label class="settings-check"><input type="checkbox" name="confirm"> Saya mengonfirmasi perubahan akses akun.</label><div class="settings-pager"><button type="button" data-prev '+(r.offset===0?'disabled':'')+'>Sebelumnya</button><button type="button" data-next '+(r.offset+50>=r.total?'disabled':'')+'>Selanjutnya</button></div>',x=>{const u=r.users.find(u=>u.id===x.user_id&&u.role==='USER');if(!u||!x.confirm||x.status===u.status)throw Error('Pilih akun, status yang berbeda, dan konfirmasi.');return api('settings/admin/users/'+encodeURIComponent(u.id),'PATCH',{status:x.status,expected:u.status})});
    d.querySelector('[data-prev]').onclick=()=>{usersOffset=Math.max(0,r.offset-50);d.close();users()};d.querySelector('[data-next]').onclick=()=>{usersOffset=r.offset+50;d.close();users()};
  });
  const audit=safely(async()=>{const list=await api('settings/admin/audit');infoDialog('Aktivitas sistem','<p>50 perubahan administrasi terbaru.</p>'+(list.length?list.map(a=>'<div class="settings-session"><strong>'+esc(({MAINTENANCE_ON:'Pemeliharaan aktif',MAINTENANCE_OFF:'Pemeliharaan nonaktif',USER_ACTIVATED:'Akun diaktifkan',USER_DEACTIVATED:'Akun dinonaktifkan'})[a.event]||a.event)+'</strong><small>'+esc(a.actor)+(a.target_name?' → '+esc(a.target_name):'')+' · '+esc(time(a.created_on))+'</small><small>'+esc(a.detail)+'</small></div>').join(''):'<p>Belum ada aktivitas.</p>'));});
  const info=()=>infoDialog('Informasi sistem','<p>FinPlan · '+SETTINGS_VERSION+'</p><p>Cloudflare Pages &amp; D1</p><p>Status: '+(active?'Pemeliharaan':'Tersedia')+'</p><p>Terakhir diubah: '+esc(time(system.changed_on))+'</p>');
  actions['setting-maintenance']=maintenance;
  html+='<section class="settings-group settings-admin"><h2>Administrasi sistem · Pemilik Aplikasi</h2><div class="settings-list"><div class="settings-admin-status"><span>Status aplikasi</span>'+status(active?'Pemeliharaan':'Tersedia',!active)+'</div><button type="button" class="settings-row" data-action="setting-maintenance" aria-pressed="'+active+'"><span class="settings-icon">'+icon('power')+'</span><span class="settings-copy"><strong>Mode pemeliharaan</strong><small>'+(active?'Aktif · pengguna biasa diblokir':'Nonaktif · aplikasi tersedia')+'</small></span><span class="settings-switch '+(active?'on':'')+'" aria-hidden="true"></span></button>'+row('setting-users','person','Manajemen pengguna','Kelola status akun FinPlan',users)+row('setting-default-master','database','Default Master Data','Kategori, portofolio, bank dan metode pembayaran untuk akun baru',masterCatalog({admin:true,api,dialog,field,select,esc,notify}))+row('setting-audit','history','Aktivitas sistem','Audit perubahan administrasi',audit)+row('setting-info','database','Informasi sistem','Versi dan status layanan',info)+'</div></section>';
 }
 html+=group('Tentang aplikasi',row('setting-about','settings','Tentang FinPlan',SETTINGS_VERSION,about))+group('Akun',row('setting-logout','logout','Keluar dari akun','Keluar dari FinPlan',logout,'danger'))+'<footer class="settings-brand ui-brand">'+brandCopy()+'</footer></div>';
 return html;
}
export function remindersPanel({preferences:v,timezone,period,plan,details,obligations,mortgageSchedule,mortgageModel,debtNextDate,remainingDebt,esc,icon}){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),nowPeriod=today.slice(0,7);
 if(period!==nowPeriod)return '';
 const dateLimit=new Date(today+'T00:00:00Z');dateLimit.setUTCDate(dateLimit.getUTCDate()+7);const limit=dateLimit.toISOString().slice(0,10),items=[];
 const last=new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0)).getUTCDate();
 if(v.remind_planning&&Number(today.slice(8))>=Math.min(v.start_day,last)&&(!plan||!details.length))items.push({name:'Rencana bulanan belum diisi',date:null,href:'#planning'});
 for(const o of obligations){
  if(o.status!=='ACTIVE'||remainingDebt(o)<=0||!['DEBT','CREDIT_CARD'].includes(o.kind)||(o.kind==='DEBT'?!v.remind_debt:!v.remind_card))continue;
  const due=debtNextDate(o);if(due&&due<=limit)items.push({name:o.name,date:due,href:o.kind==='CREDIT_CARD'?'#credit-cards':'#debts'});
 }
 if(v.remind_mortgage)for(const m of mortgageSchedule.mortgages||[]){
  if(m.status!=='ACTIVE')continue;
  const first=mortgageModel(mortgageSchedule,m,period).rows.find(r=>r.remaining>0);if(!first?.period)continue;
  const y=Number(first.period.slice(0,4)),mo=Number(first.period.slice(5)),day=Math.min(Number(m.start_date?.slice(8))||1,new Date(Date.UTC(y,mo,0)).getUTCDate()),due=first.period+'-'+String(day).padStart(2,'0');
  if(due<=limit)items.push({name:m.name,date:due,href:'#mortgage'});
 }
 if(!items.length)return '';
 return '<section class="panel settings-reminders"><h2>'+icon('bell')+' Pengingat untukmu</h2>'+items.sort((a,b)=>(a.date||today).localeCompare(b.date||today)).map(x=>'<a href="'+x.href+'" class="settings-reminder"><span><strong>'+esc(x.name)+'</strong><small>'+esc(x.date?(x.date<today?'Lewat jatuh tempo · ':x.date===today?'Jatuh tempo hari ini · ':'Jatuh tempo · ')+x.date.split('-').reverse().join('-'):'Yuk, buat rencana bulan ini.')+'</small></span>'+icon('chevron')+'</a>').join('')+'</section>';
}

