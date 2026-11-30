export async function auth(action,data){
 const res=await fetch('/api/auth/'+action,{method:data===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
 let result;try{result=await res.json();}catch{throw Error('Layanan belum tersedia.');}
 if(!res.ok)throw Error(result.error||'Permintaan gagal.');return result;
}
const fields={
 login:[['email','Email','email'],['password','Password','password']],
 register:[['name','Nama','text'],['email','Email','email'],['password','Password','password'],['confirm','Konfirmasi password','password'],['ownerToken','Token owner (khusus pendaftaran pertama)','password']],
 forgot:[['email','Email','email']],resend:[['email','Email','email']],
 reset:[['password','Password baru','password'],['confirm','Konfirmasi password','password']],
 verify:[],change:[['oldPassword','Password lama','password'],['password','Password baru','password'],['confirm','Konfirmasi password','password']]
};
const titles={login:'Selamat datang',register:'Daftar akun',forgot:'Lupa password',resend:'Kirim ulang verifikasi',reset:'Reset password',verify:'Verifikasi email',change:'Ganti password'};
export function renderAuth(mode='login'){
 if(!fields[mode])mode='login';
 return '<main class="auth"><section class="hero"><h1>Rencanakan hari ini.<br>Wujudkan masa depan.</h1><p>Keuangan pribadi lebih terarah.</p></section><section class="login"><div class="brand">finplan.<small>FINANCIAL PLANNING</small></div><h1>'+titles[mode]+'</h1><form id="auth-form" data-mode="'+mode+'">'+fields[mode].map(([name,label,type])=>'<p><label>'+label+'<br><input name="'+name+'" type="'+type+'" '+(name==='ownerToken'?'':'required')+' autocomplete="'+(type==='password'?(mode==='login'||name==='oldPassword'?'current-password':'new-password'):name==='email'?'email':'name')+'" maxlength="'+(type==='email'?254:type==='password'?128:100)+'"></label></p>').join('')+'<p id="auth-message" role="status" aria-live="polite"></p><button type="submit">'+titles[mode]+'</button></form><p><a href="#auth">Masuk</a> · <a href="#register">Daftar</a> · <a href="#forgot">Lupa password</a></p><p><a href="#resend">Kirim ulang verifikasi email</a></p><footer>ALBAB APPS · DIGITAL INNOVATION &amp; SOLUTIONS</footer></section></main>';
}
export function bindAuth(root,onSuccess){
 const f=root.querySelector('#auth-form');if(!f)return;
 f.addEventListener('submit',async e=>{
 e.preventDefault();const btn=f.querySelector('button'),msg=f.querySelector('#auth-message');btn.disabled=true;msg.textContent='Memproses...';
 const mode=f.dataset.mode,b=Object.fromEntries(new FormData(f));
 if(mode==='verify'||mode==='reset')b.token=new URLSearchParams(location.hash.split('?')[1]||'').get('token');
 try{const result=await auth(mode,b);msg.textContent=result.message||'Berhasil.';if(mode==='login')onSuccess(result.user);else if(['reset','verify','change'].includes(mode)){f.reset();history.replaceState(null,'','#auth');}}catch(err){msg.textContent=err.message;}finally{btn.disabled=false;}
 });
}
