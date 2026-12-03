import {uiMessage} from "./ui-standard.js?v=20261130-ui-v1";
let activeInvalid=null,toastTimer;
export function validationMessage(el){
 const v=el.validity||{},label=(el.getAttribute?.("aria-label")||el.labels?.[0]?.textContent?.trim()||"Kolom ini").trim().split("\n")[0];
 if(v.customError)return el.validationMessage||"Periksa kembali nilai yang dimasukkan.";
 if(v.valueMissing)return el.type==="checkbox"?"Centang konfirmasi terlebih dahulu.":label+" wajib diisi.";
 if(v.typeMismatch)return el.type==="email"?"Masukkan alamat email yang valid.":label+" tidak valid.";
 if(v.tooShort)return label+" minimal "+el.minLength+" karakter.";
 if(v.tooLong)return label+" maksimal "+el.maxLength+" karakter.";
 if(v.rangeUnderflow)return label+" minimal "+el.min+".";
 if(v.rangeOverflow)return label+" maksimal "+el.max+".";
 if(v.stepMismatch)return "Masukkan nilai yang sesuai pada "+label+".";
 if(v.badInput||v.patternMismatch)return "Format "+label+" tidak valid.";
 return "Periksa kembali "+label.toLowerCase()+".";
}
export function inlineMessage(node,message,type="error"){
 if(!node)return;
 node.textContent=type==="error"?uiMessage(message):String(message||"");node.dataset.finMessage=type;
 node.setAttribute("role",type==="error"?"alert":"status");
}
function clearField(el){
 if(!el?.hasAttribute?.("data-fin-invalid"))return;
 el.removeAttribute("data-fin-invalid");el.removeAttribute("aria-invalid");
}
function messageNode(el){
 const scope=el.form||el.closest("dialog");
 if(!scope)return null;
 let node=scope.querySelector("[data-fin-validation]");
 if(!node){node=document.createElement("p");node.dataset.finValidation="";node.className="fin-validation";node.setAttribute("role","alert");const actions=scope.querySelector(".actions,.period-footer");if(actions)actions.before(node);else scope.append(node);}
 return node;
}
export function showFieldError(el,message=validationMessage(el)){
 const node=messageNode(el);
 el.setAttribute("data-fin-invalid","");el.setAttribute("aria-invalid","true");
 if(node)inlineMessage(node,message);else notify(message,"error");
 if(el.getClientRects().length){el.focus({preventScroll:true});el.scrollIntoView({block:"nearest",behavior:"auto"});}
}
export function installNotifications(){
 if(document.documentElement.dataset.finNotifications)return;
 document.documentElement.dataset.finNotifications="1";
 // Prevent native validation bubbles while retaining the browser's submit-blocking validation.
 document.addEventListener("invalid",e=>{
  e.preventDefault();const el=e.target;
  if(!activeInvalid){activeInvalid=el;showFieldError(el);queueMicrotask(()=>activeInvalid=null);}
  else{el.setAttribute("data-fin-invalid","");el.setAttribute("aria-invalid","true");}
 },true);
 const clear=e=>{const el=e.target;if(!el.validity?.valid)return;clearField(el);const scope=el.form||el.closest?.("dialog");if(scope&&!scope.querySelector("[data-fin-invalid]")){const n=scope.querySelector("[data-fin-validation]");if(n)inlineMessage(n,"");}};
 // Bubble phase runs after field-specific formatters have updated validity.
 document.addEventListener("input",clear);document.addEventListener("change",clear);
 document.addEventListener("submit",e=>{const n=e.target.querySelector?.("[data-fin-validation]");if(n)inlineMessage(n,"");e.target.querySelectorAll?.("[data-fin-invalid]").forEach(clearField);},true);
}
export function notify(message,type="success",title){
 const labels={success:"Berhasil",error:"Belum berhasil",warning:"Perhatian",info:"Informasi"};
 type=Object.hasOwn(labels,type)?type:"info";
 let host=document.getElementById("fin-notifications");if(!host){host=document.createElement("div");host.id="fin-notifications";document.body.append(host);}
 host.replaceChildren();clearTimeout(toastTimer);
 const item=document.createElement("div");item.className="fin-toast fin-toast-"+type;item.setAttribute("role",type==="error"?"alert":"status");
 const mark=document.createElement("span");mark.className="fin-toast-mark";mark.setAttribute("aria-hidden","true");mark.textContent=type==="success"?"✓":type==="error"||type==="warning"?"!":"i";
 const body=document.createElement("div");body.className="fin-toast-body";const heading=document.createElement("strong");heading.textContent=title||labels[type];const text=document.createElement("p");text.textContent=type==="error"?uiMessage(message):String(message||"");body.append(heading,text);
 const close=document.createElement("button");close.type="button";close.className="fin-toast-close";close.setAttribute("aria-label","Tutup notifikasi");close.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';close.onclick=()=>{clearTimeout(toastTimer);item.remove();};
 item.append(mark,body,close);host.append(item);
 if(type!=="error")toastTimer=setTimeout(()=>item.remove(),5000);
}

export function popup(message,type="info",title,options={}){
 const labels={success:"Berhasil!",error:"Belum berhasil",warning:"Perhatian",info:"Informasi"};
 const d=document.createElement("dialog");d.className="fin-dialog ui-dialog fin-notice";d.style.cssText="width:min(420px,calc(100% - 32px));text-align:center;padding:28px;border-radius:18px";d.setAttribute("aria-label",title||labels[type]);
 const mark=document.createElement("div");mark.textContent=type==="success"?"✓":type==="error"?"×":type==="warning"?"!":"i";mark.style.cssText="width:54px;height:54px;border:2px solid currentColor;border-radius:50%;display:grid;place-items:center;font-size:32px;font-weight:bold;margin:0 auto 16px;color:"+({success:"#16834c",error:"#c63d45",warning:"#b47715",info:"#315c91"}[type]||"#315c91");
 const h=document.createElement("h2");h.textContent=title||labels[type]||"Informasi";const p=document.createElement("p");p.textContent=message;p.style.cssText="line-height:1.6;margin:12px 0 24px";const actions=document.createElement("div");actions.style.cssText="display:grid;gap:10px";const btn=document.createElement("button");btn.type="button";btn.className="ui-confirm";btn.style.cssText="background:#183459;color:white;padding:12px;border-radius:9px;border:0";btn.textContent=options.label||"Oke";btn.onclick=()=>{d.close();options.onConfirm?.();};actions.append(btn);if(options.cancel){const cancel=document.createElement("button");cancel.type="button";cancel.textContent=options.cancel;cancel.onclick=()=>d.close();actions.append(cancel);}d.append(mark,h,p,actions);d.onclose=()=>d.remove();document.body.append(d);d.showModal();
}
