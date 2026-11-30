import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync, mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve, extname} from 'node:path';
const out='/tmp/finplan-theme-check';mkdirSync(out,{recursive:true});
const original=execFileSync('git',['show','b55f8c57dc4e07fdb1434b1c1fc16cbc8150d3ca:public/assets/css/ui-standard.css'],{encoding:'utf8'});
const candidate=readFileSync('public/assets/css/ui-standard.css','utf8');
assert.ok(candidate.startsWith(original),'existing CSS must not be modified');
const period='2026-12',year=2026,month=12;
const profile={id:'mock-user',name:'Pengguna Uji',email:'test@example.test',role:'ADMIN',timezone:'Asia/Jakarta',status:'ACTIVE'};
const preferences={theme:'LIGHT',start_day:1,previous_amount:false,carry_suggestion:false,remind_planning:false,remind_debt:false,remind_mortgage:false,remind_card:false,avatar:''};
const cats=[{id:'income',name:'Pendapatan',kind:'INCOME',active:1,sort_order:1},{id:'salary',parent_id:'income',name:'Gaji',kind:'INCOME',active:1,sort_order:1},{id:'expense',name:'Kebutuhan',kind:'EXPENSE',active:1,sort_order:2},{id:'food',parent_id:'expense',name:'Makan',kind:'EXPENSE',active:1,sort_order:1},{id:'loan',name:'Kewajiban',kind:'OBLIGATION',active:1,sort_order:3},{id:'mort',parent_id:'loan',name:'KPR',kind:'OBLIGATION',active:1,sort_order:1}];
const accounts=[{id:'bank',name:'BNI',kind:'BANK',active:1,account_number:'123456',opening_balance:0,balance:0},{id:'asset',name:'Pendidikan',kind:'SAVING',active:1,portfolio_type:'TABUNGAN',opening_balance:1000000,balance:1000000}];
const mort={id:'k',name:'KPR BNI',kind:'KPR',principal:30000000,start_date:'2026-01-10',due_date:'2026-01-10',tenor:24,installment_amount:1250000,opening_paid_installments:10,paid_amount:0,status:'ACTIVE',active:1};
const debt={id:'d',name:'Cicilan elektronik',kind:'DEBT',principal:3000000,start_date:'2026-10-01',due_date:'2026-10-10',tenor:6,installment_amount:500000,opening_paid_installments:1,paid_amount:0,status:'ACTIVE'};
const cc={id:'c',name:'Kartu Kredit BNI',kind:'CREDIT_CARD',principal:500000,start_date:'2026-12-01',due_date:'2026-12-20',paid_amount:0,status:'ACTIVE'};
const plan={id:'p',year,month,status:'DRAFT',carry_amount:0};
const details=[{id:'p1',plan_id:'p',category_id:'salary',planned_amount:12500000},{id:'p2',plan_id:'p',category_id:'food',planned_amount:3000000},{id:'p3',plan_id:'p',category_id:'mort',obligation_id:'k',planned_amount:1250000}];
const report={period,plans:[{year,month,kind:'INCOME',amount:12500000},{year,month,kind:'EXPENSE',amount:3000000},{year,month,kind:'OBLIGATION',amount:1250000}],flows:[],accounts:accounts.filter(x=>x.kind==='SAVING'),moves:[],obligations:[mort,debt,cc],rates:[],payments:[],dist:[],carries:[{year,month,carry_amount:0}]};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'};
const server=createServer((req,res)=>{const u=new URL(req.url,'http://localhost');const path=resolve('public','.'+(u.pathname==='/'?'/index.html':u.pathname));if(!path.startsWith(resolve('public')+'/')){res.writeHead(403).end();return;}try{res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});res.end(readFileSync(path));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
const paths=['dashboard','planning','allocation','realization','mortgage','debts','credit-cards','savings','distribution','reports','master','accounts','portfolios','settings'];
const permitted=/^(--|background(?:-image|-color|-repeat(?:-x|-y)?|-position(?:-x|-y)?|-size|-attachment|-clip|-origin)?$|color$|border(?:-top|-right|-bottom|-left)?-color$|box-shadow$)/;
async function run(width,height,mode,theme='LIGHT',authState='member'){
 const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block',locale:'id-ID',timezoneId:'Asia/Jakarta'});
 await context.addInitScript(()=>{sessionStorage.setItem('finplan.selectedPeriod','2026-12');});
 const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 if(mode==='before')await page.route('**/assets/css/ui-standard.css*',r=>r.fulfill({contentType:'text/css',body:original}));
 await page.route('**/api/**',async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname.slice(5);assert.equal(req.method(),'GET','No data mutations allowed in visual test');
 let data;
 if(authState==='login'&&p==='settings')return route.fulfill({status:401,contentType:'application/json',body:JSON.stringify({error:'Unauthorized'})});
 if(authState==='maintenance'&&p==='settings')return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({code:'MAINTENANCE',error:'Sistem sedang berbenah.'})});
 switch(p){
 case 'settings':data={profile,preferences:{...preferences,theme},system:{maintenance_enabled:false,maintenance_message:'',changed_on:'2026-12-01'}};break;
 case 'auth/me':data={user:profile};break;
 case 'system-status':data={enabled:false};break;
 case 'report-data':data=report;break;
 case 'categories':data=cats;break;
 case 'accounts':data=accounts;break;
 case 'portfolios':data=accounts.filter(a=>a.kind==='SAVING');break;
 case 'plans':data=[plan];break;
 case 'plan-details':data=details;break;
 case 'obligations':data=[mort,debt,cc];break;
 case 'mortgage-schedule':data={mortgages:[mort],rates:[],payments:[]};break;
 case 'asset-allocation':data=[];break;
 case 'allocation-preview':data={rows:[],available:8250000,issue:null};break;
 case 'carry':data={available:0};break;
 default:data=[];
 }return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({data})});
 });
 const snap=async name=>{
  await page.evaluate(()=>document.fonts.ready);
  const result=await page.evaluate(()=>{
   const root=document.querySelector('#app');
   const pick=Array.from(document.querySelectorAll('#app *,dialog[open],dialog[open] *')).filter(n=>n instanceof HTMLElement&&n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
   return {html:root.innerHTML.replace(/style="[^"]*"/g,'style=""'),geometry:pick.map(n=>{const b=n.getBoundingClientRect(),s=getComputedStyle(n);return [n.tagName,n.className,Math.round(b.x*10)/10,Math.round(b.y*10)/10,Math.round(b.width*10)/10,Math.round(b.height*10)/10,s.display,s.position,s.fontSize,s.fontWeight,s.padding,s.margin,s.gap,s.borderRadius,s.borderWidth]}),overflow:document.documentElement.scrollWidth,hero:[...root.querySelectorAll('.home-hero,.balance,.kpr-hero,.debt-hero,.asset-hero,.dist-hero,.report-hero,.settings-hero,.auth-hero,.auth-mobile-hero,.fin-maintenance')].filter(n=>n.getClientRects().length).map(n=>getComputedStyle(n).backgroundImage),style:root.querySelector('.content')?getComputedStyle(root.querySelector('.content')).backgroundImage:''};
  });
  assert.equal(errors.length,0,errors.join('; '));
  assert.equal(await page.locator('.fin-page-error').count(),0,name+' error page');
  await page.screenshot({path:out+'/'+theme+'-'+width+'-'+authState+'-'+name+'-'+mode+'.png',fullPage:true,animations:'disabled'});
  return result;
 };
 const result={};
 if(authState==='login'||authState==='maintenance'){await page.goto(url+'/#dashboard');await page.locator(authState==='login'?'#auth-form':'.fin-maintenance').waitFor();result[authState]=await snap(authState);}
 else for(const path of (theme==='DARK'?['dashboard','planning','mortgage','settings']:paths)){
  await page.goto(url+'/#'+path);await page.waitForFunction(p=>document.querySelector('#app')?.dataset.renderedKey?.startsWith(p+'|')||document.querySelector('.fin-page-error'),path,{timeout:10000});assert.equal(await page.locator('.fin-page-error').count(),0,path+': '+await page.locator('#app').innerText());
  result[path]=await snap(path);console.log('CHECK '+mode+' '+width+' '+theme+' '+path);
  if(path==='dashboard'&&width<=760){await page.locator('#menu-toggle').click();await page.locator('#menu-sheet').waitFor();result.menu=await snap('menu');await page.locator('#menu-close').click();}
  if(path==='settings'){await page.locator('[data-action=setting-theme]').click();await page.locator('dialog[open]').waitFor();result.dialog=await snap('dialog');await page.locator('dialog[open] [data-cancel]').click();}
 }
 if(mode==='after'){
 const rules=await page.evaluate(()=>{const sheet=[...document.styleSheets].find(s=>s.href?.includes('/ui-standard.css'));const last=sheet.cssRules[sheet.cssRules.length-1];return Array.from(last.cssRules||[]).flatMap(rule=>rule.style?Array.from(rule.style):[]);});
 assert.ok(rules.length>30,'CSS theme parsed');
 for(const prop of rules)assert.ok(permitted.test(prop),'Nonvisual declaration: '+prop);
 }
 await context.close();return result;
}
try{
 for(const [w,h] of [[1440,900],[390,844],[360,800]]){
  for(const [theme,state] of [['LIGHT','member'],['LIGHT','login'],['LIGHT','maintenance'],...(w===390?[['DARK','member']]:[])]){
   const before=await run(w,h,'before',theme,state),after=await run(w,h,'after',theme,state);
   for(const k of Object.keys(before)){
    assert.deepEqual(after[k].geometry,before[k].geometry,w+' '+state+' '+k+' geometry');
    assert.equal(after[k].overflow,before[k].overflow,w+' '+state+' '+k+' horizontal overflow');
    if(theme==='DARK'){assert.deepEqual(after[k].hero,before[k].hero,'dark hero unchanged');assert.equal(after[k].style,before[k].style,'dark canvas unchanged');}
   }
   if(theme==='LIGHT'&&state==='member'){assert.match(after.dashboard.hero[0],/linear-gradient/);assert.notEqual(after.dashboard.hero[0],before.dashboard.hero[0]);}
   console.log('PASS visual geometry '+w+' '+theme+' '+state+' '+Object.keys(before).length+' states');
  }
 }
}finally{await browser.close();server.close();}
