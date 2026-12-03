import {inlineMessage,notify,popup} from "./notifications.js?v=20261130-ui-v1";
import {passwordField,mountPasswordToggles} from "../../modules/auth/fields.js?v=20261203-auth6";
export function mountRecovery(root,api,login){
 const form=root.querySelector("#auth-form"),forgot=root.querySelector("#forgot-password"),back=root.querySelector("#recovery-back"),register=root.querySelector("#register-toggle");
 const render=(token,email='')=>{
  root.querySelector(".auth").classList.add("auth-single");
  root.querySelector("#auth-title").textContent=token?"Atur ulang kata sandi":"Lupa kata sandi";
  root.querySelector("#auth-subtitle").textContent=token?"Buat kata sandi baru minimal 6 karakter.":"Masukkan email yang terdaftar. Tautan reset berlaku 15 menit.";
  form.innerHTML=(token?passwordField("password","Kata sandi baru","new-password")+passwordField("confirm","Konfirmasi kata sandi","new-password"):'<label>Email<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="Masukkan email" autocapitalize="none" spellcheck="false"></label>')+'<p role="alert" id="auth-message" data-fin-validation></p><button type="submit" class="auth-submit">'+(token?"Simpan kata sandi":"Kirim tautan")+'</button>';
  if(!token)form.elements.email.value=email;mountPasswordToggles(form);register.hidden=true;back.hidden=false;back.onclick=login;
  const btn=form.querySelector('button[type="submit"]'),msg=form.querySelector("#auth-message");
  form.onsubmit=async e=>{e.preventDefault();if(btn.disabled)return;btn.disabled=true;back.disabled=true;
   try{if(token&&form.elements.password.value!==form.elements.confirm.value)throw Error("Konfirmasi kata sandi tidak sesuai.");
    await api("auth/"+(token?"reset-password":"forgot-password"),"POST",token?{token,password:form.elements.password.value}:{email:form.elements.email.value.trim().toLowerCase()});
    form.reset();const message=token?"Password baru kamu sudah siap digunakan. Silakan masuk kembali.":"Kami sudah mengirimkan petunjuk reset password. Silakan cek kotak masuk atau folder spam. Tautan berlaku 15 menit.";inlineMessage(msg,message,"success");popup(message,"success",token?"Password diperbarui!":"Cek email kamu!");if(token){btn.hidden=true;form.querySelectorAll(".auth-password-field").forEach(n=>{n.hidden=true;n.querySelector("input").disabled=true;});root.querySelector("#auth-title").textContent="Kata sandi berhasil diganti";root.querySelector("#auth-subtitle").textContent="Kamu sudah bisa masuk dengan kata sandi baru.";back.textContent="Masuk kembali";}
   }catch(err){inlineMessage(msg,err.message);if(err.code==='EMAIL_NOT_VERIFIED'&&!token){const email=form.elements.email.value.trim().toLowerCase();popup(err.message,'warning','Akun belum aktif',{label:'Kirim Ulang Aktivasi',cancel:'Kembali',onConfirm:async()=>{try{await api('auth/resend-verification','POST',{email});popup('Email aktivasi sudah dikirim. Cek kotak masuk atau folder spam.','success','Cek email kamu!');}catch(e){popup(e.message,'error','Email belum terkirim');}}});}else popup(err.message,err.code==="EMAIL_COOLDOWN"?"warning":"error",err.code==="EMAIL_NOT_REGISTERED"?"Email tidak terdaftar":err.code==="EMAIL_DELIVERY_FAILED"?"Email belum terkirim":"Belum berhasil");}finally{btn.disabled=false;back.disabled=false;}
  };
 };
 forgot.onclick=()=>render(null,form.elements.email?.value||"");
 const verify=/^#verify=([a-f0-9]{64})$/.exec(location.hash);if(verify){history.replaceState(null,"",location.pathname+location.search);api("auth/verify-email","POST",{token:verify[1]}).then(()=>popup("Akun kamu sudah aktif. Yuk, mulai rencanakan keuangan bersama FinPlan.","success","Akun sudah aktif!")).catch(err=>popup(err.message,"error","Link tidak valid"));}
 const match=/^#reset=([a-f0-9]{64})$/.exec(location.hash);if(match){history.replaceState(null,"",location.pathname+location.search);render(match[1]);}
}
