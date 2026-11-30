import {inlineMessage,notify} from "./notifications.js?v=20261130-ui-v1";
import {passwordField,mountPasswordToggles} from "../../modules/auth/fields.js?v=20261130-ui-v1";
export function mountRecovery(root,api,login){
 const form=root.querySelector("#auth-form"),forgot=root.querySelector("#forgot-password"),back=root.querySelector("#recovery-back"),register=root.querySelector("#register-toggle");
 const render=token=>{
  root.querySelector(".auth").classList.add("auth-single");
  root.querySelector("#auth-title").textContent=token?"Atur ulang kata sandi":"Lupa kata sandi";
  root.querySelector("#auth-subtitle").textContent=token?"Buat kata sandi baru minimal 12 karakter.":"Masukkan email yang terdaftar. Tautan reset berlaku 15 menit.";
  form.innerHTML=(token?passwordField("password","Kata sandi baru","new-password")+passwordField("confirm","Konfirmasi kata sandi","new-password"):'<label>Email<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="Masukkan email" autocapitalize="none" spellcheck="false"></label>')+'<p role="alert" id="auth-message" data-fin-validation></p><button type="submit" class="auth-submit">'+(token?"Simpan kata sandi":"Kirim tautan")+'</button>';
  mountPasswordToggles(form);register.hidden=true;back.hidden=false;back.onclick=login;
  const btn=form.querySelector('button[type="submit"]'),msg=form.querySelector("#auth-message");
  form.onsubmit=async e=>{e.preventDefault();if(btn.disabled)return;btn.disabled=true;back.disabled=true;
   try{if(token&&form.elements.password.value!==form.elements.confirm.value)throw Error("Konfirmasi kata sandi tidak sesuai.");
    await api("auth/"+(token?"reset-password":"forgot-password"),"POST",token?{token,password:form.elements.password.value}:{email:form.elements.email.value.trim().toLowerCase()});
    form.reset();const message=token?"Kata sandi berhasil diganti. Silakan masuk.":"Jika email terdaftar, periksa kotak masuk atau folder spam. Tautan berlaku 15 menit.";inlineMessage(msg,message,"success");notify(message,"success");if(token){btn.hidden=true;form.querySelectorAll(".auth-password-field").forEach(n=>{n.hidden=true;n.querySelector("input").disabled=true;});root.querySelector("#auth-title").textContent="Kata sandi berhasil diganti";root.querySelector("#auth-subtitle").textContent="Kamu sudah bisa masuk dengan kata sandi baru.";back.textContent="Masuk kembali";}
   }catch(err){inlineMessage(msg,err.message);}finally{btn.disabled=false;back.disabled=false;}
  };
 };
 forgot.onclick=()=>render(null);
 const match=/^#reset=([a-f0-9]{64})$/.exec(location.hash);if(match){history.replaceState(null,"",location.pathname+location.search);render(match[1]);}
}
