import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { onRequest as auth } from "../functions/api/auth/[[action]].js";
import { onRequest as finance } from "../functions/api/[[path]].js";

function fixture(onDatabase,beforeBatch) {
  const sqlite = new DatabaseSync(":memory:");
  for (const migration of readdirSync("migrations").sort()) {
    sqlite.exec(readFileSync(join("migrations", migration), "utf8"));
  }
  if(onDatabase)onDatabase(sqlite);
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          const statement = sqlite.prepare(sql);
          return {
            isSelect: /^\s*SELECT\b|^\s*WITH (?:movements|first_tx) AS\b/i.test(sql),
            first: () => statement.get(...args),
            run: () => ({ meta: statement.run(...args) }),
            all: () => ({ results: statement.all(...args) }),
          };
        },
      };
    },
    batch(statements) {
      beforeBatch?.(sqlite);
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((stmt) => stmt.isSelect ? stmt.all() : stmt.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return async (route, body, cookie = "", method = body ? "POST" : "GET", extraHeaders = {}) => {
    const isAuth = route.startsWith("auth/");
    const origin = "https://finplan.test";
    const request = new Request(origin + "/api/" + route, {
      method,
      headers: {
        Origin: origin,
        Cookie: cookie,
        "Content-Type": "application/json",
        ...extraHeaders,
      },
      body: body ? JSON.stringify(route==="auth/register"?{...body,confirm:body.password}:body) : undefined,
    });
    const ctx = {
      request,
      env: { DB: db, ALLOW_DEV_REGISTRATION: "true", OWNER_SETUP_TOKEN: "qa-owner-setup-token" },
      params: isAuth
        ? { action: route.slice(5) }
        : { path: route.split("?")[0] },
    };
    return isAuth ? auth(ctx) : finance(ctx);
  };
}

test("every browser module parses before deployment", () => {
  for (const entry of readdirSync("public", { recursive: true }).filter(
    (path) => path.endsWith(".js"),
  )) {
    execFileSync(process.execPath, ["--check", join("public", entry)]);
  }
});

test("card participants create separate receivables and repayments preserve personal principal", async () => {
  const call = fixture();
  const credentials = {
    name: "QA",
    email: "qa@example.invalid",
    password: "finplan-test-pass",
  };
  assert.equal((await call("auth/register", credentials)).status, 201);
  const login = await call("auth/login", credentials);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const post = (route, body) => call(route, body, cookie);
  const read = async (route) =>
    (await (await call(route, null, cookie)).json()).data;
  const created = await post("obligations", {
    name: "Kartu",
    kind: "CREDIT_CARD",
    principal: 2000000,
    participants: [
      { name: "Adi", amount: 600000 },
      { name: "Ayu", amount: 400000 },
    ],
  });
  assert.equal(created.status, 201);
  const records = await read("obligations");
  assert.equal(records.length, 3);
  const card = records.find((o) => o.kind === "CREDIT_CARD");
  assert.equal(card.other_amount, 1000000);
  const pay = (id, amount) =>
    post("obligation-payments", {
      obligation_id: id,
      amount,
      transaction_date: "2026-11-01",
      idempotency_key: crypto.randomUUID(),
    });
  assert.equal((await pay(card.id, 1500000)).status, 201);
  assert.equal(
    (await pay(records.find((o) => o.name.startsWith("Adi")).id, 600000))
      .status,
    201,
  );
  const refreshed = (await read("obligations")).find((o) => o.id === card.id);
  assert.equal(refreshed.principal - refreshed.paid_amount, 500000);
  const annual = await read("annual?period=2026-11");
  assert.equal(
    annual.some((x) => x.kind === "INCOME"),
    false,
  );
  assert.equal((await pay(card.id, 500001)).status, 409);
});

test("master data lifecycle, duplicates, order and user isolation", async () => {
 const call=fixture();
 async function register(email){const b={name:"QA",email,password:"finplan-test-pass"};assert.equal((await call("auth/register",b)).status,201);return (await call("auth/login",b)).headers.get("set-cookie").split(";")[0];}
 const a=await register("master-a@example.invalid"), b=await register("master-b@example.invalid");
 const post=(route,body,cookie=a)=>call(route,body,cookie);
 const patch=(route,body,cookie=a)=>call(route,body,cookie,"PATCH");
 const read=async(route,cookie=a)=>(await (await call(route,null,cookie)).json()).data;
 const root={name:"QA P1",kind:"EXPENSE",sort_order:7,parent_id:null};
 const r=await post("categories",root);assert.equal(r.status,201);const id=(await r.json()).id;
 assert.equal((await post("categories",{...root,name:" qa p1 "})).status,409);
 assert.equal((await post("categories",root,b)).status,201);
 const child={name:"QA Sub",kind:"EXPENSE",parent_id:id,sort_order:2};
 const c=await post("categories",child);assert.equal(c.status,201);const cid=(await c.json()).id;
 assert.equal((await post("categories",child,b)).status,409);
 assert.equal((await patch("categories/"+id,{...root,active:0})).status,409);
 assert.equal((await patch("categories/"+cid,{...child,active:0})).status,200);
 assert.equal((await patch("categories/"+id,{...root,active:0})).status,200);
 assert.equal((await patch("categories/"+cid,{...child,active:1})).status,409);
 assert.equal((await patch("categories/"+cid,{...child,name:"QA Sub edited"})).status,200);
 assert.equal((await patch("categories/"+id,{...root,active:1})).status,200);
 assert.equal((await patch("categories/"+cid,{...child,active:1})).status,200);
 assert.equal((await patch("categories/"+id,{...root,sort_order:4})).status,200);
 assert.equal((await read("categories")).find(x=>x.id===id).sort_order,4);
 assert.equal((await patch("categories/"+id,root,b)).status,409);
 const bank={name:"QA Bank",kind:"BANK",opening_balance:1000,target_amount:null};
 const ar=await post("accounts",bank);assert.equal(ar.status,201);const aid=(await ar.json()).id;
 assert.equal((await post("accounts",{...bank,name:"qa bank"})).status,409);
 assert.equal((await post("distribution-defaults",{category_id:cid,account_id:aid})).status,200);
 assert.equal((await post("distribution-defaults",{category_id:cid,account_id:aid},b)).status,409);
 assert.equal((await patch("accounts/"+aid,{...bank,active:0})).status,200);
 assert.equal((await read("accounts")).find(x=>x.id===aid).active,0);
 assert.equal((await patch("accounts/"+aid,{...bank,active:1})).status,200);
 assert.equal((await read("distribution-defaults")).find(x=>x.category_id===cid).account_id,aid);
 assert.equal((await call("accounts/"+aid,null,a,"DELETE")).status,409);
 assert.equal((await read("accounts")).find(x=>x.id===aid).active,1);
 assert.equal((await call("accounts/"+aid,null,b,"DELETE")).status,409);
});

test("monthly planning protects distributions and uses actual carry", async()=>{
 const call=fixture(),b={name:"QA",email:"planning@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",b)).status,201);
 const cookie=(await call("auth/login",b)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,cookie),patch=(r,b)=>call(r,b,cookie,"PATCH");
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201);return (await x.json()).id;};
 const income=await create("categories",{name:"Salary P2",kind:"INCOME"}),expense=await create("categories",{name:"Food P2",kind:"EXPENSE"});
 const bank=await create("accounts",{name:"Bank P2",kind:"BANK"});
 const plan=await create("plans",{year:2026,month:10});
 assert.equal((await post("plans",{year:2026,month:10})).status,409);
 await create("plans",{year:2026,month:11});
 const inc=await create("plan-details",{plan_id:plan,category_id:income,planned_amount:1000});
 const detail=await create("plan-details",{plan_id:plan,category_id:expense,planned_amount:500,notes:"keep"});
 assert.equal((await post("plan-details",{plan_id:plan,category_id:expense,planned_amount:1})).status,409);
 assert.equal((await post("distributions?period=2026-10",{detail_id:detail,account_id:bank,amount:300})).status,200);
 assert.equal((await patch("plan-details/"+detail,{planned_amount:299})).status,409);
 assert.equal((await patch("plan-details/"+detail,{planned_amount:400})).status,200);
 const ds=(await (await call("plan-details?period=2026-10",null,cookie)).json()).data;
 assert.equal(ds.find(x=>x.id===detail).notes,"keep");
 await create("transactions",{kind:"INCOME",category_id:income,plan_detail_id:inc,amount:800,transaction_date:"2026-10-10",idempotency_key:crypto.randomUUID()});
 await create("transactions",{kind:"EXPENSE",category_id:expense,plan_detail_id:detail,amount:200,transaction_date:"2026-10-12",idempotency_key:crypto.randomUUID()});
 const carry=(await (await call("carry?period=2026-11",null,cookie)).json()).data;
 assert.equal(carry.available,600);
 assert.equal((await post("carry?period=2026-11",{amount:601})).status,409);
 assert.equal((await post("carry?period=2026-11",{amount:600})).status,200);
 assert.equal((await post("carry?period=2026-11",{amount:1})).status,409);
});

test("distribution split, default, edit and confirmation lifecycle", async()=>{
 const call=fixture(),b={name:"QA",email:"distribution@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",b)).status,201);
 const cookie=(await call("auth/login",b)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,cookie),patch=(r,b)=>call(r,b,cookie,"PATCH"),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201);return (await x.json()).id;};
 const c=await create("categories",{name:"P3 Food",kind:"EXPENSE"}), sub=await create("categories",{name:"P3 Meal",kind:"EXPENSE",parent_id:c});
 const a=await create("accounts",{name:"P3 Bank A",kind:"BANK"}),z=await create("accounts",{name:"P3 Bank B",kind:"BANK"});
 const p=await create("plans",{year:2026,month:11}),d=await create("plan-details",{plan_id:p,category_id:sub,planned_amount:1000});
 const q="?period=2026-11",endpoint="distributions"+q;
 assert.equal((await post("distribution-defaults",{category_id:c,account_id:a})).status,200);
 assert.equal((await post(endpoint,{detail_id:d,account_id:z,amount:400})).status,200);
 assert.equal((await post(endpoint,{detail_id:d,account_id:a,amount:601})).status,409);
 const row=(await read(endpoint))[0],item="distributions/"+row.id+q;
 assert.equal((await patch(item,{account_id:z,amount:300,expected_account_id:z,expected_amount:400})).status,200);
 assert.equal((await patch(item,{account_id:z,amount:200,expected_account_id:z,expected_amount:400})).status,409);
 assert.equal((await post("distributions/defaults"+q,{})).status,200);
 let rows=await read(endpoint);assert.equal(rows.reduce((n,x)=>n+x.amount,0),1000);
 assert.equal(rows.find(x=>x.account_id===a).amount,700);
 assert.equal((await post("distributions/defaults"+q,{})).status,409);
 assert.equal((await patch(item,{confirm:true,expected_account_id:z,expected_amount:400})).status,400);
 assert.equal((await patch(item,{confirm:true,expected_account_id:z,expected_amount:300})).status,400);
 assert.equal((await patch("distributions/bank"+q,{account_id:z,expected_amount:300})).status,200);
 assert.equal((await patch(item,{account_id:z,amount:200,expected_account_id:z,expected_amount:300})).status,409);
 assert.equal((await call(item,null,cookie,"DELETE")).status,409);
 assert.equal((await patch("distributions/bank"+q,{account_id:a,expected_amount:701})).status,409);
 assert.equal((await patch("distributions/bank"+q,{account_id:a,expected_amount:700})).status,200);
 rows=await read(endpoint);assert.equal(rows.filter(x=>x.transferred_on).length,2);
 let history=await read("distribution-audit"+q);assert.equal(history.length,2);
 assert.ok(history.every(x=>x.event==="CONFIRMED"));
 const confirmed=rows.find(x=>x.account_id===z);
 const cancel={cancel_transfer:true,expected_transferred_on:confirmed.transferred_on};
 assert.equal((await patch("distributions/"+confirmed.id+q,cancel)).status,200);
 assert.equal((await patch("distributions/"+confirmed.id+q,cancel)).status,409);
 history=await read("distribution-audit"+q);assert.equal(history.length,3);
 assert.equal(history.filter(x=>x.event==="CANCELLED").length,1);
 rows=await read(endpoint);assert.equal(rows.filter(x=>x.transferred_on).length,1);
 assert.equal((await patch("distributions/bank"+q,{account_id:z,expected_amount:300})).status,200);
 assert.equal((await patch("distributions/bank"+q,{account_id:z,expected_amount:300})).status,409);
 history=await read("distribution-audit"+q);assert.equal(history.length,4);
 assert.equal((await read("transactions"+q)).length,0);
 const bankBalances=await read("accounts"+q);
 assert.equal(bankBalances.find(x=>x.id===a).balance,0);
 assert.equal(bankBalances.find(x=>x.id===z).balance,0);
});

test("realization validates period, idempotency and user ownership",async()=>{
 const call=fixture(),b={name:"QA",email:"realization@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",b)).status,201);
 const cookie=(await call("auth/login",b)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,cookie),patch=(r,b)=>call(r,b,cookie,"PATCH"),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201);return (await x.json()).id;};
 const c=await create("categories",{name:"P4 Meals",kind:"EXPENSE"}),p=await create("plans",{year:2026,month:11}),d=await create("plan-details",{plan_id:p,category_id:c,planned_amount:100});
 const tx={kind:"EXPENSE",category_id:c,plan_detail_id:d,amount:150,transaction_date:"2026-11-15",idempotency_key:crypto.randomUUID(),notes:"over budget"};
 assert.equal((await post("transactions",{...tx,transaction_date:"2026-12-01"})).status,409);
 const id=await create("transactions",tx);
 assert.equal((await post("transactions",tx)).status,200);
 assert.equal((await post("transactions",{...tx,amount:160})).status,409);
 assert.equal((await read("transactions?period=2026-11")).length,1);
 assert.equal((await patch("transactions/"+id,{...tx,amount:120})).status,200);
 assert.equal((await patch("categories/"+c,{name:"P4 Meals",kind:"EXPENSE",active:0})).status,200);
 assert.equal((await patch("transactions/"+id,{...tx,amount:110})).status,200);
 assert.equal((await post("transactions",{...tx,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await call("transactions/"+id,null,cookie,"DELETE")).status,200);
 assert.equal((await read("transactions?period=2026-11")).length,0);
});

test("debt settlement, split history and correction preserve balances",async()=>{
 const call=fixture(),b={name:"QA",email:"debts-p5@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",b)).status,201);
 const cookie=(await call("auth/login",b)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const created=await post("obligations",{name:"Card P5",kind:"CREDIT_CARD",principal:1000,participants:[{name:"A",amount:500}]});
 assert.equal(created.status,201);const id=(await created.json()).id;
 const split=(await read("obligation-splits"))[0];assert.equal(split.amount,500);
 const pay={obligation_id:split.receivable_id,amount:500,transaction_date:"2026-11-10",idempotency_key:crypto.randomUUID()};
 const r=await post("obligation-payments",pay);assert.equal(r.status,201);const tid=(await r.json()).id;
 assert.equal((await post("obligation-payments",pay)).status,200);
 assert.equal((await post("obligation-payments",{...pay,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await read("obligation-splits"))[0].paid_amount,500);
 assert.equal((await call("obligation-payments/"+tid,{amount:300,expected_amount:500},cookie,"PATCH")).status,200);
 assert.equal((await read("obligation-splits"))[0].paid_amount,300);
 assert.equal((await call("obligation-payments/"+tid,{amount:501,expected_amount:300},cookie,"PATCH")).status,409);
 assert.equal((await call("obligation-payments/"+tid,{amount:200,expected_amount:500},cookie,"PATCH")).status,409);
 assert.equal((await read("obligations")).find(o=>o.id===id).paid_amount,0);
 assert.equal((await call("obligation-payments/"+tid,null,cookie,"DELETE")).status,200);
 assert.equal((await read("obligation-splits"))[0].paid_amount,0);
 assert.equal((await call("obligations/"+id,null,cookie,"DELETE")).status,409);
});

test("asset savings and investment cost basis across periods",async()=>{
 const call=fixture(),b={name:"QA",email:"assets-p6@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",b)).status,201);
 const cookie=(await call("auth/login",b)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201);return (await x.json()).id;};
 const s=await create("accounts",{name:"P6 Savings",kind:"SAVING",opening_balance:0}),i=await create("accounts",{name:"P6 Investment",kind:"INVESTMENT",opening_balance:0});
 const move=(kind,account_id,amount,date,extra={})=>({kind,account_id,amount,transaction_date:date,idempotency_key:crypto.randomUUID(),...extra});
 const deposit=move("SAVING_DEPOSIT",s,1000,"2026-01-10");
 const dep=await create("asset-transactions",deposit);
 assert.equal((await post("asset-transactions",deposit)).status,200);
 assert.equal((await post("asset-transactions",move("SAVING_WITHDRAWAL",s,1001,"2026-12-01"))).status,409);
 const withdrawal=await create("asset-transactions",move("SAVING_WITHDRAWAL",s,300,"2026-12-01"));
 assert.equal((await read("accounts?period=2026-11")).find(a=>a.id===s).balance,1000);
 assert.equal((await read("accounts?period=2026-12")).find(a=>a.id===s).balance,700);
 assert.equal((await call("asset-transactions/"+dep,null,cookie,"DELETE")).status,409);
 assert.equal((await call("asset-transactions/"+withdrawal,null,cookie,"DELETE")).status,200);
 assert.equal((await read("accounts?period=2026-12")).find(a=>a.id===s).balance,1000);
 await create("asset-transactions",move("INVESTMENT_BUY",i,1000,"2026-01-10"));
 await create("asset-transactions",move("INVESTMENT_SELL",i,600,"2026-12-10",{cost_basis:400}));
 assert.equal((await read("accounts?period=2026-12")).find(a=>a.id===i).balance,600);
 assert.equal((await read("transactions?period=2026-12")).find(t=>t.kind==="INVESTMENT_SELL").cost_basis,400);
});

test("KPR counts fully paid installments and supports guarded correction",async()=>{
 const call=fixture(),b={name:"QA",email:"kpr-p7@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",b)).status,201);
 const cookie=(await call("auth/login",b)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const created=await post("obligations",{name:"KPR P7",kind:"KPR",principal:1000,installment_amount:100,tenor:10,opening_paid_installments:2});
 assert.equal(created.status,201);const id=(await created.json()).id;
 const pay=async(n,amount)=>post("obligation-payments",{obligation_id:id,installment_no:n,amount,transaction_date:"2026-11-10",idempotency_key:crypto.randomUUID()});
 assert.equal((await pay(2,100)).status,400);
 const r=await pay(3,60);assert.equal(r.status,201);const tid=(await r.json()).id;
 assert.equal((await pay(4,60)).status,201);
 let rows=await read("mortgage-installments");assert.equal(rows.filter(t=>t.paid_amount>=100).length,0);
 assert.equal((await pay(3,41)).status,409);
 assert.equal((await call("obligation-payments/"+tid,{amount:100,expected_amount:60},cookie,"PATCH")).status,200);
 rows=await read("mortgage-installments");assert.equal(rows.filter(t=>t.paid_amount>=100).length,1);
 assert.equal((await call("obligation-payments/"+tid,null,cookie,"DELETE")).status,200);
 assert.equal((await read("mortgage-installments")).length,1);
 assert.equal((await read("annual-distributions?period=2026-11")).length,0);
});


test("KPR schedule rate changes and monthly-plan payments use one ledger",async()=>{
 const call=fixture(),u={name:"KPR QA",email:"kpr-schedule@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const post=(route,body)=>call(route,body,cookie);
 const read=async route=>(await (await call(route,null,cookie)).json()).data;
 const created=await post("mortgage-schedule",{name:"Rumah QA",start_date:"2026-09-01",tenor:12,monthly_amount:1000});
 assert.equal(created.status,201,await created.clone().text());
 const id=(await created.json()).id;
 assert.ok(id);
 const initial=await read("mortgage-schedule");
 assert.equal(initial.mortgages.length,1);
 assert.equal(initial.mortgages[0].principal,0);
 assert.equal(initial.rates.length,0);
 assert.equal((await post("mortgage-rates",{obligation_id:id,start_installment:4,monthly_amount:1500})).status,201);
 assert.equal((await post("mortgage-rates",{obligation_id:id,start_installment:4,monthly_amount:1700})).status,409);
 const payment={obligation_id:id,installment_no:1,amount:600,transaction_date:"2026-09-15",idempotency_key:crypto.randomUUID()};
 let p=await post("obligation-payments",payment);assert.equal(p.status,201,await p.text());
 assert.equal((await post("obligation-payments",payment)).status,200);
 assert.equal((await post("obligation-payments",{...payment,amount:401,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await post("obligation-payments",{...payment,amount:400,idempotency_key:crypto.randomUUID()})).status,201);
 assert.equal((await post("obligation-payments",{...payment,amount:1,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await post("obligation-payments",{obligation_id:id,installment_no:4,amount:1500,transaction_date:"2026-12-01",idempotency_key:crypto.randomUUID()})).status,201);
 assert.equal((await post("mortgage-rates",{obligation_id:id,start_installment:4,monthly_amount:1800})).status,409);
 const m=await read("mortgage-schedule");
 assert.equal(m.payments.find(x=>x.installment_no===1).paid_amount,1000);
 assert.equal(m.payments.find(x=>x.installment_no===4).paid_amount,1500);
 assert.equal(m.rates[0].monthly_amount,1500);
 assert.equal((await read("transactions?period=2026-09")).filter(x=>x.kind==="KPR_PAYMENT").reduce((n,x)=>n+x.amount,0),1000);
 assert.equal((await read("transactions?period=2026-12")).filter(x=>x.kind==="KPR_PAYMENT").reduce((n,x)=>n+x.amount,0),1500);
});

test("KPR year ranges require full, contiguous coverage and lock once payment exists",async()=>{
 const call=fixture(),u={name:"KPR Ranges",email:"kpr-ranges@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const post=(route,body)=>call(route,body,cookie);
 const read=async route=>(await (await call(route,null,cookie)).json()).data;
 const created=await post("mortgage-schedule",{name:"House",start_date:"2026-09-01",tenor:120,monthly_amount:5000000});
 assert.equal(created.status,201);const id=(await created.json()).id;
 const ranges=[{start_year:1,end_year:3,monthly_amount:5000000},{start_year:4,end_year:5,monthly_amount:6000000},{start_year:6,end_year:10,monthly_amount:7000000}];
 assert.equal((await post("mortgage-rate-years",{obligation_id:id,ranges:[ranges[0],{...ranges[1],start_year:3},ranges[2]]})).status,400);
 assert.equal((await post("mortgage-rate-years",{obligation_id:id,ranges:ranges.slice(0,2)})).status,400);
 const ok=await post("mortgage-rate-years",{obligation_id:id,ranges});
 assert.equal(ok.status,200,await ok.clone().text());
 let schedule=await read("mortgage-schedule");
 assert.deepEqual(schedule.rates.map(r=>[r.start_installment,r.monthly_amount]),[[37,6000000],[61,7000000]]);
 assert.equal((await post("obligation-payments",{obligation_id:id,installment_no:37,amount:6000000,transaction_date:"2029-09-01",idempotency_key:crypto.randomUUID()})).status,201);
 assert.equal((await post("mortgage-rate-years",{obligation_id:id,ranges})).status,409);
 schedule=await read("mortgage-schedule");
 assert.deepEqual(schedule.rates.map(r=>[r.start_installment,r.monthly_amount]),[[37,6000000],[61,7000000]]);
});

test("KPR backdated history can be entered directly, is reused by planning, and rejects duplicates atomically",async()=>{
 const call=fixture(),u={name:"Histori KPR",email:"kpr-history@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const post=(route,body)=>call(route,body,cookie);
 const read=async route=>(await (await call(route,null,cookie)).json()).data;
 const created=await post("mortgage-schedule",{name:"Rumah lama",start_date:"2023-09-01",tenor:120,monthly_amount:5000000});
 assert.equal(created.status,201);const id=(await created.json()).id;
 assert.equal((await post("mortgage-rate-years",{obligation_id:id,ranges:[
  {start_year:1,end_year:3,monthly_amount:5000000},{start_year:4,end_year:10,monthly_amount:6000000}
 ]})).status,200);
 const history=[
  {installment_no:1,amount:5000000,transaction_date:"2023-09-05"},
  {installment_no:2,amount:5000000,transaction_date:"2023-10-07"},
  {installment_no:3,amount:3000000,transaction_date:"2023-11-08"}
 ];
 const invalid=await post("mortgage-history",{obligation_id:id,rows:[history[0],{...history[1],amount:6000000}]});
 assert.equal(invalid.status,409);
 assert.equal((await read("mortgage-schedule")).payments.length,0);
 const r=await post("mortgage-history",{obligation_id:id,rows:history});
 assert.equal(r.status,201,await r.clone().text());
 assert.equal((await r.json()).inserted,3);
 const after=await read("mortgage-schedule");
 assert.deepEqual(after.payments.map(x=>[x.installment_no,x.paid_amount]),[[1,5000000],[2,5000000],[3,3000000]]);
 assert.equal((await post("mortgage-history",{obligation_id:id,rows:history})).status,409);
 const next=await post("obligation-payments",{obligation_id:id,installment_no:3,amount:2000000,transaction_date:"2023-11-10",idempotency_key:crypto.randomUUID()});
 assert.equal(next.status,201,await next.clone().text());
 const final=await read("mortgage-schedule");
 assert.equal(final.payments.find(x=>x.installment_no===3).paid_amount,5000000);
 const tx=await read("transactions?period=2023-11");
 assert.equal(tx.filter(x=>x.kind==="KPR_PAYMENT").reduce((n,x)=>n+x.amount,0),5000000);
 assert.equal((await post("mortgage-history",{obligation_id:id,rows:[{installment_no:37,amount:6000000,transaction_date:"2030-09-15"}]})).status,400);
});
test("KPR backdated history checks user ownership and refuses closed periods",async()=>{
 const call=fixture();
 const register=async(name,email)=>{
  assert.equal((await call("auth/register",{name,email,password:"finplan-test-pass"})).status,201);
  return (await call("auth/login",{email,password:"finplan-test-pass"})).headers.get("set-cookie").split(";")[0];
 };
 const a=await register("Owner A","kpr-hist-a@example.invalid");
 const b=await register("Owner B","kpr-hist-b@example.invalid");
 const c=await call("mortgage-schedule",{name:"KPR A",start_date:"2023-01-01",tenor:24,monthly_amount:1000},a);
 assert.equal(c.status,201);const id=(await c.json()).id;
 const row={installment_no:1,amount:1000,transaction_date:"2023-01-05"};
 assert.equal((await call("mortgage-history",{obligation_id:id,rows:[row]},b)).status,409);
 const p=await call("plans",{year:2023,month:1},a);assert.equal(p.status,201);
 // A draft plan is not a closed period; genuine historical payments remain importable.
 const imported=await call("mortgage-history",{obligation_id:id,rows:[row]},a);
 assert.equal(imported.status,201,await imported.clone().text());
 // Reimport is blocked even when the corresponding plan remains a draft.
 assert.equal((await call("mortgage-history",{obligation_id:id,rows:[row]},a)).status,409);
});

test("Pay on KPR creates its monthly plan, budget detail and one linked payment atomically",async()=>{
 const call=fixture(),user={name:"KPR Pay",email:"kpr-pay-autoplan@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",user)).status,201);
 const cookie=(await call("auth/login",user)).headers.get("set-cookie").split(";")[0];
 const post=(route,data)=>call(route,data,cookie);
 const get=async route=>(await (await call(route,null,cookie)).json()).data;
 const c=await post("categories",{name:"KPR BNI",kind:"OBLIGATION",active:1,sort_order:1});
 assert.equal(c.status,201,await c.clone().text());const category=(await c.json()).id;
 const k=await post("mortgage-schedule",{name:"Rumah",start_date:"2023-09-10",tenor:120,monthly_amount:5242387});
 assert.equal(k.status,201);const obligation=(await k.json()).id;
 const date="2026-11-10",body={obligation_id:obligation,category_id:category,installment_no:39,transaction_date:date,amount:3000000,idempotency_key:crypto.randomUUID()};
 let r=await post("mortgage-pay",body);
 assert.equal(r.status,201,await r.clone().text());const payment=(await r.json()).id;
 const plan=(await get("plans?period=2026-11"))[0];
 assert.ok(plan&&plan.year===2026&&plan.month===11);
 let details=await get("plan-details?period=2026-11");
 assert.equal(details.length,1);
 assert.equal(details[0].obligation_id,obligation);
 assert.equal(details[0].category_id,category);
 assert.equal(details[0].planned_amount,5242387);
 const tx=(await get("transactions?period=2026-11")).filter(x=>x.kind==="KPR_PAYMENT");
 assert.equal(tx.length,1);
 assert.equal(tx[0].plan_detail_id,details[0].id);
 assert.equal(tx[0].id,payment);
 const retry=await post("mortgage-pay",body);
 assert.equal(retry.status,200,await retry.clone().text());
 assert.equal((await get("transactions?period=2026-11")).length,1);
 assert.equal((await get("plans?period=2026-11")).length,1);
 const second=await post("mortgage-pay",{...body,amount:2242387,idempotency_key:crypto.randomUUID()});
 assert.equal(second.status,201,await second.clone().text());
 details=await get("plan-details?period=2026-11");
 assert.equal(details.length,1);
 assert.equal(details[0].planned_amount,5242387);
 assert.equal((await get("transactions?period=2026-11")).reduce((v,t)=>v+t.amount,0),5242387);
 assert.equal((await post("mortgage-pay",{...body,amount:1,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await post("mortgage-pay",{...body,amount:1,category_id:"other",idempotency_key:crypto.randomUUID()})).status,409);
});
test("Invalid KPR payment must not create a draft plan or budget",async()=>{
 const call=fixture(),user={name:"KPR guard",email:"kpr-guard-autoplan@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",user)).status,201);
 const cookie=(await call("auth/login",user)).headers.get("set-cookie").split(";")[0];
 const post=(route,data)=>call(route,data,cookie);
 const get=async route=>(await (await call(route,null,cookie)).json()).data;
 const category=(await (await post("categories",{name:"KPR",kind:"OBLIGATION",sort_order:1})).json()).id;
 const mortgage=(await (await post("mortgage-schedule",{name:"KPR",start_date:"2026-01-10",tenor:120,monthly_amount:1000})).json()).id;
 const bad=await post("mortgage-pay",{obligation_id:mortgage,category_id:category,installment_no:11,transaction_date:"2026-11-10",amount:1001,idempotency_key:crypto.randomUUID()});
 assert.equal(bad.status,409);
 assert.equal((await get("plans?period=2026-11")).length,0);
 assert.equal((await get("plan-details?period=2026-11")).length,0);
 const valid=await post("mortgage-pay",{obligation_id:mortgage,category_id:category,installment_no:11,transaction_date:"2026-11-10",amount:1000,idempotency_key:crypto.randomUUID()});
 assert.equal(valid.status,201,await valid.clone().text());
 const repeat=await post("mortgage-pay",{obligation_id:mortgage,category_id:category,installment_no:11,transaction_date:"2026-11-10",amount:1000,idempotency_key:crypto.randomUUID()});
 assert.equal(repeat.status,409);
 assert.equal((await get("transactions?period=2026-11")).length,1);
});

test("Future KPR payment creates December planning and destination distribution, not November",async()=>{
 const call=fixture(),u={name:"KPR December",email:"kpr-december-bank@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(route,b)=>call(route,b,cookie);
 const get=async route=>(await (await call(route,null,cookie)).json()).data;
 const c=(await (await post("categories",{name:"KPR BNI",kind:"OBLIGATION",sort_order:1})).json()).id;
 const b=(await (await post("accounts",{name:"BNI",kind:"BANK",account_number:"1234567890"})).json()).id;
 const account=(await get("accounts?period=2026-12")).find(x=>x.id===b);
 assert.equal(account.account_number,"1234567890");
 const m=(await (await post("mortgage-schedule",{name:"Rumah",start_date:"2023-09-10",tenor:120,monthly_amount:5242387})).json()).id;
 const body={obligation_id:m,category_id:c,account_id:b,installment_no:40,transaction_date:"2026-12-10",amount:5242387,idempotency_key:crypto.randomUUID()};
 const paid=await post("mortgage-pay",body);
 assert.equal(paid.status,201,await paid.clone().text());
 assert.equal((await get("plans?period=2026-11")).length,0);
 const plan=await get("plans?period=2026-12");assert.equal(plan.length,1);
 const details=await get("plan-details?period=2026-12");assert.equal(details.length,1);
 assert.equal(details[0].planned_amount,5242387);
 assert.equal(details[0].obligation_id,m);
 const ds=await get("distributions?period=2026-12");
 assert.equal(ds.length,1);
 assert.equal(ds[0].account_id,b);
 assert.equal(ds[0].plan_detail_id,details[0].id);
 assert.equal(ds[0].amount,5242387);
 assert.equal(ds[0].transferred_on,null);
 assert.equal((await get("transactions?period=2026-12")).filter(x=>x.kind==="KPR_PAYMENT").length,1);
 const retry=await post("mortgage-pay",body);assert.equal(retry.status,200);
 const otherBank=(await (await post("accounts",{name:"Bank lain",kind:"BANK"})).json()).id;
 assert.equal((await post("mortgage-pay",{...body,account_id:otherBank})).status,409);
 assert.equal((await post("mortgage-pay",{...body,category_id:"other"})).status,409);
 assert.equal((await get("distributions?period=2026-12")).length,1);
});

test("integrated debt payment creates target-month budget and bank without duplicates",async()=>{
 const call=fixture(),credentials={name:"QA Debt",email:"debt-pay@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",credentials)).status,201);
 const cookie=(await call("auth/login",credentials)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const res=await post(r,b);assert.equal(res.status,201,JSON.stringify(await res.clone().json()));return (await res.json()).id;};
 const parent=await create("categories",{name:"QA Kewajiban",kind:"OBLIGATION",sort_order:1,parent_id:null});
 const category=await create("categories",{name:"QA Cicilan",kind:"OBLIGATION",sort_order:1,parent_id:parent});
 const bank=await create("accounts",{name:"QA Bank Debt",kind:"BANK",opening_balance:0,target_amount:null});
 const debt=await create("obligations",{name:"QA Cicilan",kind:"DEBT",principal:3000000,tenor:3,installment_amount:1000000,due_date:"2026-12-10",opening_paid_installments:0});
 const b={obligation_id:debt,category_id:category,account_id:bank,transaction_date:"2026-12-10",amount:400000,idempotency_key:crypto.randomUUID()};
 const first=await post("debt-pay",b);assert.equal(first.status,201,JSON.stringify(await first.clone().json()));
 assert.equal((await post("debt-pay",b)).status,200);
 let rows=await read("plan-details?period=2026-12");assert.equal(rows.length,1);assert.equal(rows[0].planned_amount,1000000);
 assert.equal((await read("distributions?period=2026-12")).reduce((n,d)=>n+d.amount,0),1000000);
 assert.equal((await read("transactions?period=2026-12")).filter(t=>t.obligation_id===debt).length,1);
 assert.equal((await post("debt-pay",{...b,amount:600000,idempotency_key:crypto.randomUUID()})).status,201);
 assert.equal((await read("distributions?period=2026-12")).reduce((n,d)=>n+d.amount,0),1000000);
 assert.equal((await post("debt-pay",{...b,amount:2000001,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await read("obligations")).find(o=>o.id===debt).paid_amount,1000000);
 assert.equal((await read("plan-details?period=2026-11")).length,0);
});

test("integrated investment installment uses mapped portfolio, reuses budget, preserves bank balance and rejects locked periods",async()=>{
 let db;const call=fixture(x=>{db=x}),u={name:"QA Portfolio Debt",email:"portfolio-debt-pay@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const parent=await create("categories",{name:"QA Investasi",kind:"INVESTMENT",parent_id:null,sort_order:1});
 const cat=await create("categories",{name:"QA Emas",kind:"INVESTMENT",parent_id:parent,sort_order:1});
 const wrong=await create("categories",{name:"QA Saham",kind:"INVESTMENT",parent_id:parent,sort_order:2});
 const asset=await create("portfolios",{name:"Emas QA",category_id:parent,portfolio_category_id:cat,opening_balance:0,active:1});
 const bank=await create("accounts",{name:"QA Bank",kind:"BANK",opening_balance:5000000});
 const debt=await create("obligations",{name:"Cicilan Emas",kind:"DEBT",principal:3000000,installment_amount:1000000,tenor:3,due_date:"2026-12-10",opening_paid_installments:0,portfolio_id:asset});
 const pid=await create("plans",{year:2026,month:12});
 assert.equal((await post("plan-details",{plan_id:pid,category_id:cat,planned_amount:1200000})).status,409);
 const allocation=await post("asset-allocation",{period:"2026-12",total:1200000,rows:[{portfolio_id:asset,mode:"MANUAL",value:1200000}],expected:[{category_id:cat,amount:null}]});assert.equal(allocation.status,200,await allocation.clone().text());
 const detail=(await read("plan-details?period=2026-12"))[0].id;
 const body={obligation_id:debt,category_id:cat,account_id:bank,transaction_date:"2026-12-10",amount:1000000,idempotency_key:crypto.randomUUID()};
 assert.equal((await post("debt-pay",{...body,category_id:wrong})).status,409);
 assert.equal((await read("transactions?period=2026-12")).length,0);
 const paid=await post("debt-pay",body);assert.equal(paid.status,201,await paid.clone().text());
 const rows=await read("plan-details?period=2026-12");assert.equal(rows.length,1);assert.equal(rows[0].id,detail);assert.equal(rows[0].planned_amount,1200000);
 const tx=(await read("transactions?period=2026-12")).find(x=>x.obligation_id===debt);assert.equal(tx.to_account_id,asset);assert.equal(tx.plan_detail_id,detail);
 const accounts=await read("accounts?period=2026-12");assert.equal(accounts.find(a=>a.id===asset).balance,1000000);assert.equal(accounts.find(a=>a.id===bank).balance,5000000);
 const ds=await read("distributions?period=2026-12");assert.equal(ds[0].account_id,bank);assert.equal(ds[0].amount,1000000);assert.equal(ds[0].transferred_on,null);
 db.prepare("UPDATE t_monthly_plan SET status='CLOSED' WHERE id=?").run(pid);
 assert.equal((await post("debt-pay",{...body,amount:1000000,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await read("obligations")).find(o=>o.id===debt).paid_amount,1000000);
 assert.equal((await read("transactions?period=2026-12")).length,1);
});

test("two credit card bills share category totals while preserving separate debt rows, bank allocations and split bill",async()=>{
 let db;const call=fixture(x=>{db=x}),u={name:"QA Card",email:"card-pay-group@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const parent=await create("categories",{name:"QA Kewajiban",kind:"OBLIGATION",parent_id:null,sort_order:1});
 const cat=await create("categories",{name:"Kartu Kredit",kind:"OBLIGATION",parent_id:parent,sort_order:1});
 const bni=await create("accounts",{name:"BNI QA",kind:"BANK",opening_balance:0});
 const mandiri=await create("accounts",{name:"Mandiri QA",kind:"BANK",opening_balance:0});
 const a=await create("obligations",{name:"CC BNI",kind:"CREDIT_CARD",principal:2500000,due_date:"2026-12-10",bill_items:[{name:"A",description:"Belanja A",amount:1500000},{name:"B",description:"Belanja B",amount:1000000}]});
 const b=await create("obligations",{name:"CC Mandiri",kind:"CREDIT_CARD",principal:1500000,due_date:"2026-12-15"});
 const first={obligation_id:a,category_id:cat,account_id:bni,transaction_date:"2026-12-10",amount:1000000,idempotency_key:crypto.randomUUID()};
 let r=await post("card-pay",first);assert.equal(r.status,201,await r.clone().text());
 assert.equal((await post("card-pay",first)).status,200);
 r=await post("card-pay",{...first,amount:1500000,idempotency_key:crypto.randomUUID()});assert.equal(r.status,201,await r.clone().text());
 r=await post("card-pay",{...first,obligation_id:b,account_id:mandiri,transaction_date:"2026-12-15",amount:1500000,idempotency_key:crypto.randomUUID()});assert.equal(r.status,201,await r.clone().text());
 const rows=await read("plan-details?period=2026-12");assert.equal(rows.length,2);assert.equal(rows.reduce((n,x)=>n+x.planned_amount,0),4000000);assert.ok(rows.every(x=>x.category_id===cat));
 const ds=await read("distributions?period=2026-12");assert.equal(ds.filter(x=>x.account_id===bni).reduce((n,x)=>n+x.amount,0),2500000);assert.equal(ds.filter(x=>x.account_id===mandiri).reduce((n,x)=>n+x.amount,0),1500000);
 assert.equal((await read("bill-items")).filter(x=>x.obligation_id===a).length,2);
 const tx=await read("transactions?period=2026-12");assert.equal(tx.filter(x=>x.kind==="CREDIT_CARD_PAYMENT").length,3);
 assert.equal((await read("plan-details?period=2026-11")).length,0);
 assert.equal((await post("card-pay",{...first,amount:1,idempotency_key:crypto.randomUUID()})).status,409);
});

test("portfolio deposits integrate future monthly plans, bank and shared category without duplicate payments",async()=>{
 let db;const call=fixture(x=>{db=x}),u={name:"QA Asset",email:"asset-integrated@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const parent=await create("categories",{name:"QA Investasi",kind:"INVESTMENT",parent_id:null,sort_order:1});
 const cat=await create("categories",{name:"QA Emas",kind:"INVESTMENT",parent_id:parent,sort_order:1});
 const asset=await create("portfolios",{name:"Emas A",category_id:parent,portfolio_category_id:cat,opening_balance:0,active:1});
 const asset2=await create("portfolios",{name:"Emas B",category_id:parent,portfolio_category_id:cat,opening_balance:0,active:1});
 const bank=await create("accounts",{name:"QA Bank",kind:"BANK",opening_balance:10000000});
 const body={account_id:asset,bank_id:bank,transaction_date:"2026-12-10",amount:1000000,idempotency_key:crypto.randomUUID()};
 let res=await post("asset-deposit",body);assert.equal(res.status,201,await res.clone().text());assert.equal((await post("asset-deposit",body)).status,200);
 res=await post("asset-deposit",{...body,account_id:asset2,amount:500000,idempotency_key:crypto.randomUUID()});assert.equal(res.status,201,await res.clone().text());
 const rows=await read("plan-details?period=2026-12");assert.equal(rows.length,1);assert.equal(rows[0].planned_amount,1500000);
 const accounts=await read("accounts?period=2026-12");assert.equal(accounts.find(a=>a.id===asset).balance,1000000);assert.equal(accounts.find(a=>a.id===asset2).balance,500000);assert.equal(accounts.find(a=>a.id===bank).balance,10000000);
 assert.equal((await read("distributions?period=2026-12")).reduce((n,d)=>n+d.amount,0),1500000);assert.equal((await read("plan-details?period=2026-11")).length,0);
 const sale={kind:"INVESTMENT_SELL",account_id:asset,transaction_date:"2027-01-10",amount:600000,cost_basis:400000,idempotency_key:crypto.randomUUID()};
 res=await post("asset-transactions",sale);assert.equal(res.status,201,await res.clone().text());assert.equal((await read("accounts?period=2027-01")).find(a=>a.id===asset).balance,600000);
 db.prepare("UPDATE t_monthly_plan SET status='CLOSED' WHERE id=?").run(rows[0].plan_id);
 assert.equal((await post("asset-deposit",{...body,idempotency_key:crypto.randomUUID()})).status,409);
});

test("distribution confirmation preserves previous transfers when new integrated payments arrive",async()=>{
 const call=fixture(),u={name:"QA Distribution",email:"distribution-extra@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const parent=await create("categories",{name:"QA Kewajiban",kind:"OBLIGATION",sort_order:1});
 const cat=await create("categories",{name:"Kartu Kredit",kind:"OBLIGATION",parent_id:parent,sort_order:1});
 const bank=await create("accounts",{name:"BNI QA",kind:"BANK",opening_balance:5000000});
 const debt=await create("obligations",{name:"CC A",kind:"CREDIT_CARD",principal:1000000});
 const debt2=await create("obligations",{name:"CC B",kind:"CREDIT_CARD",principal:500000});
 const pay={obligation_id:debt,category_id:cat,account_id:bank,amount:1000000,transaction_date:"2026-12-10",idempotency_key:crypto.randomUUID()};
 assert.equal((await post("card-pay",pay)).status,201);
 const confirm=n=>call("distributions/bank?period=2026-12",{account_id:bank,expected_amount:n},cookie,"PATCH");
 assert.equal((await confirm(1000000)).status,200);
 assert.equal((await post("card-pay",{...pay,obligation_id:debt2,amount:500000,idempotency_key:crypto.randomUUID()})).status,201);
 let rows=await read("distributions?period=2026-12");assert.equal(rows.reduce((n,x)=>n+x.amount,0),1500000);assert.equal(rows.filter(x=>x.transferred_on).reduce((n,x)=>n+x.amount,0),1000000);
 assert.equal((await confirm(1000000)).status,409);assert.equal((await confirm(500000)).status,200);
 rows=await read("distributions?period=2026-12");assert.ok(rows.every(x=>x.transferred_on));
 const r=rows[0];assert.equal((await call("distributions/"+r.id+"?period=2026-12",null,cookie,"DELETE")).status,409);
 assert.equal((await read("accounts?period=2026-12")).find(a=>a.id===bank).balance,5000000);
 assert.equal((await read("distribution-audit?period=2026-12")).filter(x=>x.event==="CONFIRMED").length,2);
});

test("report endpoint groups planned income, obligations and investment separately and isolates users",async()=>{
 const call=fixture(),u={name:"QA Report",email:"report-test@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie);
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const cat=await create("categories",{name:"Pendapatan QA",kind:"INCOME",parent_id:null,sort_order:1});
 const plan=await create("plans",{year:2026,month:12});
 await create("plan-details",{plan_id:plan,category_id:cat,planned_amount:5000000});
 const r=await call("report-data?period=2026-12",null,cookie);assert.equal(r.status,200,await r.clone().text());
 const data=(await r.json()).data;assert.equal(data.plans.length,1);assert.equal(data.plans[0].amount,5000000);
 assert.equal(data.period,"2026-12");assert.equal((await call("report-data?period=2026-13",null,cookie)).status,400);
 const v={name:"Other",email:"report-other@example.invalid",password:"finplan-test-pass"};assert.equal((await call("auth/register",v)).status,201);
 const other=(await call("auth/login",v)).headers.get("set-cookie").split(";")[0];assert.equal((await (await call("report-data?period=2026-12",null,other)).json()).data.plans.length,0);
});

import "./dashboard-view.test.mjs";

test("period reconciliation API preserves future payments and effective asset balance",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"QA Reconcile",email:"reconcile@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],read=async r=>{const x=await call(r,null,cookie);assert.equal(x.status,200,await x.clone().text());return (await x.json()).data;};
 const create=async(r,b)=>{const x=await call(r,b,cookie);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const d=await create("obligations",{name:"Debt QA",kind:"DEBT",principal:1000,due_date:"2026-11-10"});
 const k=await create("mortgage-schedule",{name:"KPR QA",start_date:"2026-11-10",tenor:3,monthly_amount:100});
 const s=await create("accounts",{name:"Savings QA",kind:"SAVING",opening_balance:500});
 db.prepare("UPDATE m_account SET created_on='2026-12-01' WHERE id=?").run(s);
 const uid=db.prepare("SELECT user_id FROM t_obligation WHERE id=?").get(d).user_id;
 for(const [id,kind,amount,inst] of [[d,"DEBT_PAYMENT",300,null],[k,"KPR_PAYMENT",100,1]])db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,obligation_id,installment_no,idempotency_key,created_by,changed_by) VALUES(?,?, '2026-12-10',?,?,?,?,?,?,?)").run(crypto.randomUUID(),uid,kind,amount,id,inst,crypto.randomUUID(),uid,uid);
 const obs=await read("obligations?period=2026-11"),row=obs.find(o=>o.id===d);assert.equal(row.paid_amount,300);assert.equal(row.paid_amount_period,0);
 const ks=await read("mortgage-schedule?period=2026-11");assert.equal(ks.payments[0].paid_amount,100);assert.equal(ks.periodPayments.length,0);
 assert.equal((await read("accounts?period=2026-11")).find(a=>a.id===s).balance,0);
 assert.equal((await read("accounts?period=2026-12")).find(a=>a.id===s).balance,500);
 db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,obligation_id,installment_no,idempotency_key,created_by,changed_by) VALUES(?,?, '2027-01-10',?,?,?,?,?,?,?)").run(crypto.randomUUID(),uid,"KPR_PAYMENT",100,k,2,crypto.randomUUID(),uid,uid);
 const data=await read("report-data?period=2026-12");assert.equal(data.accounts.find(a=>a.id===s).effective_date,"2026-12-01");assert.ok(data.payments.some(x=>x.period==="2027-01"&&x.obligation_id===k&&x.installment_no===2));
});

test("settings preferences, owner maintenance, sessions and user isolation", async () => {
 const call=fixture(), pass="finplan-test-pass", owner={name:"QA Owner",email:"owner-settings@example.invalid",password:pass,owner_token:"qa-owner-setup-token"}, ordinary={name:"QA User",email:"user-settings@example.invalid",password:pass};
 assert.equal((await call("auth/register",owner)).status,201);
 assert.equal((await call("auth/register",ordinary)).status,201);
 const sign=async b=>(await call("auth/login",b)).headers.get("set-cookie").split(";")[0], a=await sign(owner),b=await sign(ordinary);
 const read=async (path,cookie)=>(await (await call(path,null,cookie)).json()).data;
 assert.equal((await read("settings",a)).profile.role,"ADMIN");
 assert.equal((await read("settings",b)).profile.role,"USER");
 assert.equal((await read("settings",b)).system,undefined);
 assert.equal((await call("settings/admin/users",null,b)).status,403);
 assert.equal((await call("settings/admin/maintenance",{enabled:true,expected:false,message:"QA"},b,"PATCH")).status,403);
 assert.equal((await call("settings/preferences",{theme:"DARK",previous_amount:false,start_day:25},b,"PATCH")).status,200);
 assert.equal((await read("settings",b)).preferences.theme,"DARK");
 assert.equal((await read("settings",a)).preferences.theme,"LIGHT");
 assert.equal((await call("settings/preferences",{theme:"PURPLE"},b,"PATCH")).status,400);
 assert.equal((await call("settings/preferences",{role:"ADMIN"},b,"PATCH")).status,400);
 assert.equal((await read("system-status","")).enabled,false);
 assert.equal((await call("settings/admin/maintenance",{enabled:true,expected:false,message:"QA maintenance"},a,"PATCH")).status,200);
 assert.equal((await read("system-status","")).enabled,true);
 assert.equal((await call("categories",null,b)).status,503);
 assert.equal((await call("categories",null,"")).status,503);
 assert.equal((await call("auth/login",ordinary)).status,503);
 assert.equal((await call("auth/login",owner)).status,200);
 assert.equal((await call("categories",null,a)).status,200);
 assert.equal((await call("settings/admin/maintenance",{enabled:false,expected:true,message:"QA maintenance"},a,"PATCH")).status,200);
 assert.equal((await call("categories",null,b)).status,200);
 assert.equal((await read("settings/admin/audit",a)).length,2);
 const user=(await read("settings/admin/users",a)).users.find(u=>u.role==="USER");
 assert.equal((await call("settings/admin/users/"+user.id,{status:"INACTIVE",expected:"ACTIVE"},a,"PATCH")).status,200);
 assert.equal((await call("categories",null,b)).status,401);
 assert.equal((await call("settings/admin/users/"+user.id,{status:"ACTIVE",expected:"INACTIVE"},a,"PATCH")).status,200);
 const c=await sign(ordinary);
 assert.equal((await read("settings/sessions",c)).length,1);
 assert.equal((await call("categories",{name:"Private QA category",kind:"INCOME",sort_order:1,parent_id:null},a)).status,201);
 const backup=await read("settings/export",c);
 assert.equal(backup.profile.email,ordinary.email);
 assert.equal(backup.profile.password_hash,undefined);
 assert.equal(backup.tables.s_auth_token,undefined);
 assert.equal(backup.tables.m_category.length,0);
 assert.equal((await call("settings/logout-all",{},c)).status,200);
 assert.equal((await call("categories",null,c)).status,401);
});
test("reset requires password and rejects linked or changed financial data", async()=>{
 const call=fixture(), u={name:"Reset QA",email:"reset-settings@example.invalid",password:"finplan-test-pass"};
 await call("auth/register",u);const c=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const category=await (await call("categories",{name:"Salary",kind:"INCOME",sort_order:1,parent_id:null},c)).json();
 const r=await call("transactions",{transaction_date:"2026-11-01",kind:"INCOME",amount:1000,category_id:category.id,idempotency_key:crypto.randomUUID()},c);
 assert.equal(r.status,201);
 const read=async path=>(await (await call(path,null,c)).json()).data;
 const preview=await read("settings/reset-preview");assert.equal(preview.total,1);assert.equal(preview.allowed,true);
 const payload={confirmation:"RESET TRANSAKSI",backup:true,expected_count:1,expected_snapshot:preview.snapshot,password:"wrong"};
 assert.equal((await call("settings/reset-transactions",payload,c)).status,403);
 assert.equal((await call("settings/reset-transactions",{...payload,password:u.password,expected_count:2},c)).status,409);
 assert.equal((await read("settings/reset-preview")).total,1);
 const tx=(await read("transactions?period=2026-11"))[0];
 assert.equal((await call("transactions/"+tx.id,{transaction_date:tx.transaction_date,kind:tx.kind,category_id:tx.category_id,amount:2000},c,"PATCH")).status,200);
 assert.equal((await call("settings/reset-transactions",{...payload,password:u.password},c)).status,409);
 const refreshed=await read("settings/reset-preview");assert.equal(refreshed.total,1);assert.notEqual(refreshed.snapshot,preview.snapshot);
 assert.equal((await call("settings/reset-transactions",{...payload,password:u.password,expected_snapshot:refreshed.snapshot},c)).status,200);
 assert.equal((await read("settings/reset-preview")).total,0);
 assert.equal((await read("categories")).length,1);
 const plan=await (await call("plans",{year:2026,month:11},c)).json();
 const detail=await (await call("plan-details",{plan_id:plan.id,category_id:category.id,planned_amount:1000},c)).json();
 assert.equal((await call("transactions",{transaction_date:"2026-11-02",kind:"INCOME",amount:1000,category_id:category.id,plan_detail_id:detail.id,idempotency_key:crypto.randomUUID()},c)).status,201);
 const blocked=await read("settings/reset-preview");assert.equal(blocked.allowed,false);assert.equal(blocked.linked,1);
 assert.equal((await call("settings/reset-transactions",{...payload,password:u.password},c)).status,409);
 assert.equal((await read("transactions?period=2026-11")).length,1);
});
test("XLSX output uses ZIP and escapes all user text as literal cells",async()=>{
 const {makeWorkbook}=await import("../public/assets/js/settings-export.js");
 const blob=makeWorkbook({profile:{name:"QA"},tables:{test_data:[{label:"=1+1 & <x>",amount:1000}]}});
 const bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer);
 assert.equal(view.getUint32(0,true),0x04034b50);
 assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);
 const source=new TextDecoder().decode(bytes);
 assert.ok(source.includes("xl/worksheets/sheet2.xml"));
 assert.ok(source.includes('t="inlineStr"'));
 assert.ok(source.includes("=1+1 &amp; &lt;x&gt;"));
 assert.ok(!source.includes("<f>"));
 assert.ok(source.includes("<v>1000</v>"));
});

test("page shell returns actual markup before loading data",async()=>{
 const source=readFileSync("public/assets/js/app.js","utf8");
 const start=source.indexOf("function pageShell("),end=source.indexOf("function bindMobileMenu(",start);
 assert.ok(start>=0&&end>start);
 const {descriptions}=await import("../public/assets/js/ui-standard.js");
 const render=new Function("navGroup","mainMenu","menuLink","routes","esc","icon","period","descriptions","monthLabelFor","dashboardScope","reportTab","id",source.slice(start,end)+';return pageShell(id,null,"<section>READY</section>")');
 const args=[x=>x,[["dashboard","Beranda"]],()=>"<a>Beranda</a>",[["dashboard","Beranda"],["settings","Pengaturan"]],String,()=>"<svg></svg>","2026-12",descriptions,()=>"Desember 2026","MONTH","MONTH"];
 const markup=render(...args,"dashboard");
 assert.doesNotMatch(render(...args,"settings"),/id="period"/);
 assert.equal(typeof markup,"string");
 assert.match(markup,/READY/);
 assert.match(markup,/id="menu-sheet"/);
 assert.match(markup,/id="period"/);
});

test("internal validation messages preserve required, email, range and custom error checks",async()=>{
 const mod=await import("../public/assets/js/notifications.js");
 const el=(validity,extra={})=>({validity,getAttribute:()=> "Nominal",...extra});
 assert.match(mod.validationMessage(el({valueMissing:true})),/wajib diisi/);
 assert.match(mod.validationMessage(el({valueMissing:true},{type:"checkbox"})),/Centang/);
 assert.match(mod.validationMessage(el({typeMismatch:true},{type:"email"})),/email yang valid/);
 assert.match(mod.validationMessage(el({rangeOverflow:true},{max:"31"})),/31/);
 assert.equal(mod.validationMessage(el({customError:true},{validationMessage:"Gunakan nominal bulat."})),"Gunakan nominal bulat.");
 for(const path of ["public/assets/js/app.js","public/assets/js/settings-view.js","public/assets/js/recovery.js","public/modules/auth/index.js"]){
  assert.doesNotMatch(readFileSync(path,"utf8"),/\b(?:alert|confirm|prompt|reportValidity)\s*\(/);
 }
});

test("query audit P1: import 24 KPR history rows atomically, reject duplicates and closed month",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"Audit KPR",email:"query-kpr@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie);
 const m=await post("mortgage-schedule",{name:"Bulk KPR",start_date:"2023-01-01",tenor:48,monthly_amount:1000});assert.equal(m.status,201);const id=(await m.json()).id;
 const rows=Array.from({length:24},(_,i)=>({installment_no:i+1,transaction_date:(2023+Math.floor(i/12))+"-"+String(i%12+1).padStart(2,"0")+"-10",amount:1000}));
 const p=await post("plans",{year:2023,month:12});assert.equal(p.status,201);const pid=(await p.json()).id;
 db.prepare("UPDATE t_monthly_plan SET status='CLOSED' WHERE id=?").run(pid);
 assert.equal((await post("mortgage-history",{obligation_id:id,rows})).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM t_transaction WHERE obligation_id=?").get(id).n,0);
 db.prepare("UPDATE t_monthly_plan SET status='DRAFT' WHERE id=?").run(pid);
 const ok=await post("mortgage-history",{obligation_id:id,rows});assert.equal(ok.status,201,await ok.clone().text());assert.equal((await ok.json()).inserted,24);
 assert.equal((await post("mortgage-history",{obligation_id:id,rows})).status,409);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM t_transaction WHERE obligation_id=?").get(id).n,24);
});
test("query audit P7: budget and bank rows save together or roll back",async()=>{
 const call=fixture(),u={name:"Audit Budget",email:"query-budget@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),patch=(r,b)=>call(r,b,cookie,"PATCH"),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const c=await create("categories",{name:"Food audit",kind:"EXPENSE"}),p=await create("plans",{year:2026,month:11}),a=await create("accounts",{name:"Bank A",kind:"BANK"}),b=await create("accounts",{name:"Bank B",kind:"BANK"});
 const body={plan_id:p,category_id:c,planned_amount:1000};
 assert.equal((await post("plan-details",{...body,distributions:[{account_id:a,amount:400},{account_id:"missing",amount:300}]})).status,409);
 assert.equal((await read("plan-details?period=2026-11")).length,0);
 const d=await create("plan-details",{...body,distributions:[{account_id:a,amount:400},{account_id:b,amount:300}]});
 assert.equal((await read("distributions?period=2026-11")).reduce((n,x)=>n+x.amount,0),700);
 assert.equal((await patch("plan-details/"+d,{planned_amount:1200,distributions:[{account_id:a,amount:600}]})).status,409);
 assert.equal((await read("plan-details?period=2026-11"))[0].planned_amount,1000);
 assert.equal((await read("distributions?period=2026-11")).reduce((n,x)=>n+x.amount,0),700);
 assert.equal((await patch("plan-details/"+d,{planned_amount:1200,distributions:[{account_id:a,amount:500}]})).status,200);
 assert.equal((await read("plan-details?period=2026-11"))[0].planned_amount,1200);
 assert.equal((await read("distributions?period=2026-11")).reduce((n,x)=>n+x.amount,0),1200);
});

import "./auth-v6.test.mjs";

test("query audit P14: 60 portfolio categories are atomic, with stale guard",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"QA Bulk Portfolio",email:"qa-bulk-portfolio@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const uid=db.prepare("SELECT id FROM m_user WHERE email=?").get(u.email).id;
 const rows=[],expected=[];
 for(let i=0;i<60;i++){
   const c=crypto.randomUUID(),a=crypto.randomUUID();
   db.prepare("INSERT INTO m_category(id,user_id,name,kind,created_by,changed_by) VALUES(?,?,?,'SAVING',?,?)").run(c,uid,"Cat "+i,uid,uid);
   db.prepare("INSERT INTO m_account(id,user_id,name,kind,portfolio_type,portfolio_category_id,created_by,changed_by) VALUES(?,?,?,'SAVING','TABUNGAN',?,?,?)").run(a,uid,"Account "+i,c,uid,uid);
   rows.push({portfolio_id:a,mode:"MANUAL",value:100});expected.push({category_id:c,amount:null});
 }
 const body={period:"2026-11",total:6000,rows,expected,remember:true};
 const first=await call("asset-allocation",body,cookie);assert.equal(first.status,200,await first.clone().text());
 assert.equal(db.prepare("SELECT COUNT(*) n FROM t_monthly_plan_detail WHERE user_id=?").get(uid).n,60);
 assert.equal(db.prepare("SELECT SUM(planned_amount) n FROM t_monthly_plan_detail WHERE user_id=?").get(uid).n,6000);
 assert.equal((await call("asset-allocation",body,cookie)).status,409);
 const next={...body,total:12000,rows:rows.map(r=>({...r,value:200})),expected:expected.map(e=>({...e,amount:100}))};
 const updated=await call("asset-allocation",next,cookie);assert.equal(updated.status,200,await updated.clone().text());
 assert.equal(db.prepare("SELECT SUM(planned_amount) n FROM t_monthly_plan_detail WHERE user_id=?").get(uid).n,12000);
});
test("query audit P15-P17: monthly filtered history and backup pages scoped to user",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"QA Paged",email:"qa-paged@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],uid=db.prepare("SELECT id FROM m_user WHERE email=?").get(u.email).id;
 const tx=db.prepare("INSERT INTO t_transaction(id,user_id,transaction_date,kind,amount,idempotency_key,created_by,changed_by) VALUES(?,?,?,?,?,?,?,?)");
 for(let i=0;i<52;i++)tx.run(crypto.randomUUID(),uid,"2026-11-10","DEBT_PAYMENT",100,crypto.randomUUID(),uid,uid);
 tx.run(crypto.randomUUID(),uid,"2026-11-10","INCOME",500,crypto.randomUUID(),uid,uid);
 const read=async route=>{const r=await call(route,null,cookie);assert.equal(r.status,200,await r.clone().text());return (await r.json()).data;};
 const p0=await read("transactions?period=2026-11&history=DEBT&page=0"),p1=await read("transactions?period=2026-11&history=DEBT&page=1");
 assert.equal(p0.rows.length,50);assert.equal(p0.has_more,true);assert.equal(p1.rows.length,2);assert.equal(p1.has_more,false);assert.equal(new Set([...p0.rows,...p1.rows].map(r=>r.id)).size,52);
 assert.equal((await read("transactions?period=2026-11&scope=assets")).length,0);
 const manifest=await read("settings/export?manifest=1");assert.ok(manifest.tables.includes("t_transaction"));
 const backup=await read("settings/export-page?table=t_transaction&cursor=0");assert.equal(backup.rows.length,53);assert.equal(backup.next,null);
 assert.equal((await call("settings/export-page?table=s_auth_token",null,cookie)).status,400);
});

import "./ui-standard.test.mjs";

test("T1: carry source protects insert, correction, delete, date move and December-January",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"Carry Guard",email:"carry-guard@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const c=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,c),read=async r=>(await (await call(r,null,c)).json()).data;
 const create=async(r,b)=>{const z=await post(r,b);assert.equal(z.status,201,await z.clone().text());return (await z.json()).id;};
 const inc=await create("categories",{name:"Income T1",kind:"INCOME"}),exp=await create("categories",{name:"Expense T1",kind:"EXPENSE"});
 const src=await create("plans",{year:2026,month:12});await create("plans",{year:2027,month:1});
 const tx={kind:"INCOME",category_id:inc,amount:1000000,transaction_date:"2026-12-10"},out={kind:"EXPENSE",category_id:exp,amount:200000,transaction_date:"2026-12-12"};
 const id=await create("transactions",{...tx,idempotency_key:crypto.randomUUID()}),eid=await create("transactions",{...out,idempotency_key:crypto.randomUUID()});
 assert.equal((await post("carry?period=2027-01",{amount:800000})).status,200);
 const patch=(id,b)=>call("transactions/"+id,b,c,"PATCH");
 const denied=await patch(id,{...tx,amount:700000});assert.equal(denied.status,409);assert.match((await denied.json()).error,/sudah dibawa/);
 assert.equal((await patch(id,{...tx,transaction_date:"2027-01-10"})).status,409);
 assert.equal((await call("transactions/"+id,null,c,"DELETE")).status,409);
 assert.equal((await post("transactions",{...out,amount:1,idempotency_key:crypto.randomUUID()})).status,409);
 assert.equal((await patch(eid,{...out,amount:200001})).status,409);
 assert.equal((await patch(id,{...tx,amount:1100000})).status,200);
 assert.equal((await patch(eid,{...out,amount:300000})).status,200);
 assert.equal((await read("carry?period=2027-01")).available,800000);
 assert.equal((await read("plans?period=2027-01"))[0].carry_amount,800000);
 assert.equal((await read("transactions?period=2026-12")).length,2);
 // Integrated payments must also roll back newly inserted budget and distribution.
 const cat=await create("categories",{name:"KPR T1",kind:"OBLIGATION"}),bank=await create("accounts",{name:"Bank T1",kind:"BANK"}),mort=await create("mortgage-schedule",{name:"Mortgage T1",start_date:"2026-12-10",tenor:12,monthly_amount:100000});
 const result=await post("mortgage-pay",{obligation_id:mort,category_id:cat,account_id:bank,installment_no:1,transaction_date:"2026-12-20",amount:100000,idempotency_key:crypto.randomUUID()});
 assert.equal(result.status,409);assert.match((await result.json()).error,/sudah dibawa/);
 assert.equal((await read("plan-details?period=2026-12")).length,0);
 assert.equal((await read("distributions?period=2026-12")).length,0);
 assert.equal((await read("transactions?period=2026-12")).length,2);
});
test("T2: KPR bank conflict introduced between validation and atomic batch rolls back",async()=>{
 let db,inject=null;const call=fixture(x=>db=x,x=>{if(inject){const f=inject;inject=null;f(x)}}),u={name:"KPR Concurrent",email:"kpr-concurrent@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const c=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,c),read=async r=>(await (await call(r,null,c)).json()).data;
 const create=async(r,b)=>{const z=await post(r,b);assert.equal(z.status,201,await z.clone().text());return (await z.json()).id;};
 const cat=await create("categories",{name:"KPR T2",kind:"OBLIGATION"}),a=await create("accounts",{name:"Bank A",kind:"BANK"}),b=await create("accounts",{name:"Bank B",kind:"BANK"}),mort=await create("mortgage-schedule",{name:"Mortgage T2",start_date:"2026-12-10",tenor:12,monthly_amount:1000});
 const req={obligation_id:mort,category_id:cat,installment_no:1,transaction_date:"2026-12-10",amount:300,idempotency_key:crypto.randomUUID()};
 assert.equal((await post("mortgage-pay",req)).status,201);
 const detail=(await read("plan-details?period=2026-12"))[0],uid=db.prepare("SELECT id FROM m_user WHERE email=?").get(u.email).id;
 inject=x=>x.prepare("INSERT INTO t_fund_distribution(id,user_id,plan_detail_id,account_id,amount,created_by,changed_by) VALUES(?,?,?,?,?,?,?)").run(crypto.randomUUID(),uid,detail.id,a,1000,uid,uid);
 const conflicting={...req,account_id:b,idempotency_key:crypto.randomUUID()};
 const result=await post("mortgage-pay",conflicting);assert.equal(result.status,409,await result.clone().text());
 assert.equal((await read("transactions?period=2026-12")).length,1);
 assert.equal((await read("distributions?period=2026-12"))[0].account_id,a);
 assert.equal((await post("mortgage-pay",{...req,account_id:a,idempotency_key:crypto.randomUUID()})).status,201);
 assert.equal((await read("transactions?period=2026-12")).length,2);
 assert.equal((await read("distributions?period=2026-12")).length,1);
});

test("S1: cross-account session context rejects all financial writes and reads without changing output",async()=>{
 const call=fixture(),pass="finplan-test-pass",u={name:"QA A",email:"sec-a@example.invalid",password:pass,owner_token:"qa-owner-setup-token"},v={name:"QA B",email:"sec-b@example.invalid",password:pass};
 assert.equal((await call("auth/register",u)).status,201);assert.equal((await call("auth/register",v)).status,201);
 const login=async x=>(await call("auth/login",x)).headers.get("set-cookie").split(";")[0],a=await login(u),b=await login(v);
 const read=async(r,c)=>(await (await call(r,null,c)).json()).data;
 const aid=(await read("settings",a)).profile.id,bid=(await read("settings",b)).profile.id;
 assert.notEqual(aid,bid);const header={"X-FinPlan-User":aid};
 const cat=(await (await call("categories",{name:"Income A",kind:"INCOME"},a)).json()).id;
 const plan=(await (await call("plans",{year:2026,month:12},a)).json()).id;
 const d=(await (await call("plan-details",{plan_id:plan,category_id:cat,planned_amount:500000},a)).json()).id;
 const dataBefore=await read("report-data?period=2026-12",a);
 for(const route of ["report-data?period=2026-12","categories","settings","settings/export","settings/admin/users","transactions?period=2026-12"]){
   const r=await call(route,null,b,"GET",header);assert.equal(r.status,409,route);assert.equal((await r.json()).code,"SESSION_CHANGED");
 }
 assert.equal((await call("plan-details/"+d,{planned_amount:1},b,"PATCH",header)).status,409);
 assert.equal((await call("plan-details/"+d,{planned_amount:1},b,"PATCH")).status,409);
 assert.equal((await call("categories",{name:"New",kind:"INCOME"},b,"POST",header)).status,409);
 assert.equal((await call("categories",{name:"New",kind:"INCOME"},a,"POST",{Origin:"https://other.invalid"})).status,403);
 assert.equal((await call("auth/me",null,b,"GET",header)).status,409);
 assert.equal((await call("auth/change-password",{current_password:pass,password:"replacement-password"},b,"POST",header)).status,409);
 assert.equal((await call("auth/logout",{},b,"POST",header)).status,409);
 assert.equal((await call("auth/me",null,b,"GET",{"X-FinPlan-User":bid})).status,200);
 assert.deepEqual(await read("report-data?period=2026-12",a),dataBefore);
 assert.equal((await read("categories",b)).length,0);
 assert.equal((await read("plans?period=2026-12",b)).length,0);
 assert.equal((await call("settings/admin/users",null,b)).status,403);
 assert.equal((await call("report-data?period=2026-12",null,"")).status,401);
});
test("S2: password change refuses a session revoked during password verification",async()=>{
 let db,inject=null;const call=fixture(x=>db=x,x=>{if(inject){const f=inject;inject=null;f(x)}}),u={name:"QA revoked",email:"sec-revoke@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const c=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const uid=db.prepare("SELECT id FROM m_user WHERE email=?").get(u.email).id;
 const before=db.prepare("SELECT password_hash FROM m_user WHERE id=?").get(uid).password_hash;
 inject=x=>x.prepare("UPDATE s_auth_token SET revoked_on=CURRENT_TIMESTAMP WHERE user_id=? AND kind='SESSION'").run(uid);
 const r=await call("auth/change-password",{current_password:u.password,password:"replacement-password"},c);
 assert.equal(r.status,409);
 assert.equal(db.prepare("SELECT password_hash FROM m_user WHERE id=?").get(uid).password_hash,before);
 assert.equal((await call("auth/me",null,c)).status,401);
});

test("performance: report returns identical annual source data for each month and isolates users",async()=>{
 const call=fixture(),u={name:"Report QA",email:"perf-report@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const c=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const post=(r,b)=>call(r,b,c);
 const cat=(await (await post("categories",{name:"Income PERF",kind:"INCOME"})).json()).id;
 const plan=(await (await post("plans",{year:2026,month:12})).json()).id;
 assert.equal((await post("plan-details",{plan_id:plan,category_id:cat,planned_amount:123456})).status,201);
 const read=async period=>(await (await call("report-data?period="+period,null,c)).json()).data;
 const a=await read("2026-01"),b=await read("2026-12");
 assert.deepEqual({...a,period:"2026-12"},b);
 assert.equal(b.plans[0].amount,123456);
});

test("master hard delete only unused records, including inactive children, mapped portfolio and JSON/audit relations",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"QA",email:"master-delete-v2@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data,del=(r)=>call(r,null,cookie,"DELETE");
 const create=async(r,b)=>{const z=await post(r,b);assert.equal(z.status,201,await z.clone().text());return (await z.json()).id;};
 const root=await create("categories",{name:"Unused parent",kind:"SAVING"}),sub=await create("categories",{name:"Unused child",kind:"SAVING",parent_id:root});
 const unused=await create("accounts",{name:"Unused bank",kind:"BANK"});
 const portfolio=await create("portfolios",{name:"Gold for education",category_id:root,portfolio_category_id:sub,opening_balance:0,active:1});
 assert.equal((await read("master-usage/categories")).find(x=>x.id===root).can_delete,0);
 assert.equal((await read("master-usage/categories")).find(x=>x.id===sub).can_delete,0);
 assert.equal((await read("master-usage/portfolios")).find(x=>x.id===portfolio).can_delete,1);
 assert.equal((await del("categories/"+root)).status,409);
 assert.equal((await del("categories/"+sub)).status,409);
 const uid=db.prepare("SELECT user_id FROM m_account WHERE id=?").get(portfolio).user_id;
 db.prepare("UPDATE m_user_setting SET asset_allocation_json=? WHERE user_id=?").run(JSON.stringify([{portfolio_id:portfolio,mode:"MANUAL",value:1}]),uid);
 assert.equal((await del("portfolios/"+portfolio)).status,409);
 assert.equal((await del("accounts/"+portfolio)).status,409);
 db.prepare("UPDATE m_user_setting SET asset_allocation_json='[]' WHERE user_id=?").run(uid);
 assert.equal((await del("portfolios/"+portfolio)).status,200);
 assert.ok(!(await read("portfolios")).some(x=>x.id===portfolio));
 assert.equal((await call("categories/"+sub,{name:"Unused child",kind:"SAVING",parent_id:root,active:0},cookie,"PATCH")).status,200);
 assert.equal((await del("categories/"+root)).status,409);
 assert.equal((await del("categories/"+sub)).status,200);
 assert.equal((await del("categories/"+root)).status,200);
 assert.equal((await read("master-usage/accounts")).find(x=>x.id===unused).can_delete,1);
 assert.equal((await del("portfolios/"+unused)).status,409);
 assert.equal((await del("accounts/"+unused)).status,200);
 assert.ok(!(await read("accounts")).some(x=>x.id===unused));
 const auditBank=await create("accounts",{name:"Audit bank",kind:"BANK"});
 db.prepare("INSERT INTO t_fund_transfer_audit(id,user_id,distribution_id,account_id,amount,event,created_by) VALUES(?,?,?,?,?,'CANCELLED',?)").run(crypto.randomUUID(),uid,"old-distribution",auditBank,100,uid);
 assert.equal((await read("master-usage/accounts")).find(x=>x.id===auditBank).can_delete,0);
 assert.equal((await del("accounts/"+auditBank)).status,409);
 assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
});
test("all portfolio types accept zero and either active asset budget kind; mapped investment deposits remain balanced",async()=>{
 const call=fixture(),u={name:"QA",email:"portfolio-mapping-v2@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const z=await post(r,b);assert.equal(z.status,201,await z.clone().text());return (await z.json()).id;};
 const root=await create("categories",{name:"Tabungan & Investasi",kind:"SAVING"}),sub=await create("categories",{name:"Pendidikan",kind:"SAVING",parent_id:root}),bank=await create("accounts",{name:"Bank",kind:"BANK"});
 const ids={};for(const type of ["TABUNGAN","SAHAM","REKSA_DANA","EMAS","DEPOSITO","OBLIGASI","LAINNYA"])ids[type]=await create("portfolios",{name:type,category_id:root,portfolio_category_id:sub,opening_balance:0,active:1});
 const list=await read("portfolios");assert.equal(list.length,7);assert.ok(list.every(x=>x.opening_balance===0&&x.portfolio_category_id===sub));assert.equal(list.find(x=>x.id===ids.EMAS).kind,"SAVING");
 assert.equal((await post("portfolios",{name:"Invalid parent",category_id:root,portfolio_category_id:root,opening_balance:0,active:1})).status,409);
 const req={account_id:ids.EMAS,bank_id:bank,amount:100000,transaction_date:"2026-12-10",idempotency_key:crypto.randomUUID()};
 const z=await post("asset-deposit",req);assert.equal(z.status,201,await z.clone().text());
 const d=await read("plan-details?period=2026-12");assert.equal(d[0].category_id,sub);assert.equal(d[0].planned_amount,100000);
 assert.equal((await read("transactions?period=2026-12"))[0].kind,"SAVING_DEPOSIT");
 assert.equal((await read("accounts?period=2026-12")).find(x=>x.id===ids.EMAS).balance,100000);
 assert.equal((await call("portfolios/"+ids.EMAS,null,cookie,"DELETE")).status,409);
 assert.equal((await read("master-usage/portfolios")).find(x=>x.id===ids.EMAS).can_delete,0);
});

test("single full pending bank allocation follows budget atomically; partial, split and confirmed amounts stay fixed",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"QA",email:"budget-sync-v1@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),patch=(r,b)=>call(r,b,cookie,"PATCH"),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const z=await post(r,b);assert.equal(z.status,201,await z.clone().text());return (await z.json()).id;};
 const p=await create("plans",{year:2026,month:12}),a=await create("accounts",{name:"Bank A",kind:"BANK"}),b=await create("accounts",{name:"Bank B",kind:"BANK"});
 const cat=async name=>create("categories",{name,kind:"EXPENSE"});
 const detail=async(name,parts)=>create("plan-details",{plan_id:p,category_id:await cat(name),planned_amount:100000,distributions:parts});
 const d=await detail("Shopping",[{account_id:a,amount:100000}]);
 const getDist=async id=>(await read("distributions?period=2026-12")).filter(x=>x.plan_detail_id===id);
 const getPlan=async id=>(await read("plan-details?period=2026-12")).find(x=>x.id===id);
 const row=(await getDist(d))[0];
 assert.equal((await patch("plan-details/"+d,{planned_amount:200000,expected_planned_amount:100000})).status,200);
 assert.equal((await getDist(d))[0].amount,200000);assert.equal((await getDist(d))[0].id,row.id);
 assert.equal((await getPlan(d)).planned_amount,200000);assert.equal((await getPlan(d)).original_amount,100000);
 assert.equal((await patch("plan-details/"+d,{planned_amount:150000,expected_planned_amount:100000})).status,409);
 assert.equal((await getDist(d))[0].amount,200000);
 assert.equal((await patch("plan-details/"+d,{planned_amount:50000,expected_planned_amount:200000})).status,200);
 assert.equal((await getDist(d))[0].amount,50000);
 const partial=await detail("Partial",[{account_id:a,amount:40000}]);
 assert.equal((await patch("plan-details/"+partial,{planned_amount:200000})).status,200);assert.equal((await getDist(partial))[0].amount,40000);
 assert.equal((await patch("plan-details/"+partial,{planned_amount:30000})).status,409);
 const split=await detail("Split",[{account_id:a,amount:60000},{account_id:b,amount:40000}]);
 assert.equal((await patch("plan-details/"+split,{planned_amount:200000})).status,200);assert.equal((await getDist(split)).reduce((n,x)=>n+x.amount,0),100000);
 db.prepare("UPDATE t_fund_distribution SET transferred_on=CURRENT_TIMESTAMP WHERE id=?").run(row.id);
 assert.equal((await patch("plan-details/"+d,{planned_amount:80000})).status,200);assert.equal((await getDist(d))[0].amount,50000);
 assert.equal((await patch("plan-details/"+d,{planned_amount:40000})).status,409);assert.equal((await getPlan(d)).planned_amount,80000);
 const zero=await detail("Zero",[{account_id:b,amount:100000}]);
 assert.equal((await patch("plan-details/"+zero,{planned_amount:0})).status,200);assert.equal((await getDist(zero)).length,0);assert.equal((await getPlan(zero)).planned_amount,0);
 const actual=await detail("Actual",[{account_id:a,amount:100000}]);
 const c=(await getPlan(actual)).category_id;
 await create("transactions",{kind:"EXPENSE",category_id:c,plan_detail_id:actual,amount:80000,transaction_date:"2026-12-01",idempotency_key:crypto.randomUUID()});
 assert.equal((await patch("plan-details/"+actual,{planned_amount:70000})).status,409);assert.equal((await getDist(actual))[0].amount,100000);assert.equal((await getPlan(actual)).planned_amount,100000);
 db.prepare("UPDATE t_monthly_plan SET status='CLOSED' WHERE id=?").run(p);
 assert.equal((await patch("plan-details/"+actual,{planned_amount:200000})).status,409);assert.equal((await getDist(actual))[0].amount,100000);
 assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
});

test("allocation calculator defaults to the same unallocated balance as monthly planning, including carry and all expenses",()=>{
 const s=readFileSync("public/assets/js/app.js","utf8");
 const start=s.indexOf("function planBudgetOverview("),end=s.indexOf("const num = (v) =>",start);
 assert.ok(start>=0&&end>start);
 const helper=s.match(/const paymentGeneratedPlan=[^\n]+/)[0];
 const overview=new Function(helper+"\n"+s.slice(start,end)+";return planBudgetOverview")();
 const cats=[{id:"income",kind:"INCOME"},{id:"expense",kind:"EXPENSE"},{id:"asset",kind:"SAVING"},{id:"debt",kind:"OBLIGATION"},{id:"investment",kind:"INVESTMENT"}];
 const details=[{category_id:"income",planned_amount:2000000},{category_id:"expense",planned_amount:300000},{category_id:"asset",planned_amount:400000},{category_id:"debt",planned_amount:500000},{category_id:"investment",planned_amount:100000}];
 assert.deepEqual(overview(details,cats,{carry_amount:100000}),{available:2100000,allocated:1300000,remaining:800000});
 assert.equal(overview([],cats,undefined).remaining,0);
 assert.equal(overview(details.slice(1),cats,{carry_amount:0}).remaining,-1300000);
 assert.match(s,/field\("amount","Total dana \(Rp\)","number",Math\.max\(0,planBudgetOverview\(positions,cats,plans\[0\]\)\.remaining\)\)/);
});

test("unused draft budget deletes pending bank distributions atomically, protects confirmed and audit history",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"QA",email:"budget-delete-v2@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),patch=(r,b)=>call(r,b,cookie,"PATCH"),del=r=>call(r,null,cookie,"DELETE");
 const create=async(r,b)=>{const z=await post(r,b);assert.equal(z.status,201,await z.clone().text());return (await z.json()).id;};
 const p=await create("plans",{year:2026,month:12}),a=await create("accounts",{name:"Bank A",kind:"BANK"}),b=await create("accounts",{name:"Bank B",kind:"BANK"});
 const make=async(name,parts)=>create("plan-details",{plan_id:p,category_id:await create("categories",{name,kind:"EXPENSE"}),planned_amount:100000,distributions:parts});
 const count=id=>db.prepare("SELECT COUNT(*) n FROM t_fund_distribution WHERE plan_detail_id=?").get(id).n;
 const d=await make("Shopping",[{account_id:a,amount:100000}]);
 const f=db.prepare("SELECT id FROM t_fund_distribution WHERE plan_detail_id=?").get(d).id;
 assert.equal((await patch("plan-details/"+d,{planned_amount:200000,expected_planned_amount:100000,sync_distribution:{id:f,amount:100000}})).status,200);
 assert.equal(db.prepare("SELECT amount FROM t_fund_distribution WHERE id=?").get(f).amount,200000);
 db.prepare("UPDATE t_monthly_plan_detail SET planned_amount=300000 WHERE id=?").run(d);
 assert.equal((await patch("plan-details/"+d,{planned_amount:300000,expected_planned_amount:300000,sync_distribution:{id:f,amount:200000}})).status,200);
 assert.equal(db.prepare("SELECT amount FROM t_fund_distribution WHERE id=?").get(f).amount,300000);
 assert.equal((await del("plan-details/"+d)).status,200);assert.equal(count(d),0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM t_monthly_plan_detail WHERE id=?").get(d).n,0);
 const mixed=await make("Mixed",[{account_id:a,amount:60000},{account_id:b,amount:40000}]);
 db.prepare("UPDATE t_fund_distribution SET transferred_on=CURRENT_TIMESTAMP WHERE plan_detail_id=? AND account_id=?").run(mixed,a);
 assert.equal((await del("plan-details/"+mixed)).status,409);assert.equal(count(mixed),2);
 db.prepare("UPDATE t_fund_distribution SET transferred_on=NULL WHERE plan_detail_id=? AND account_id=?").run(mixed,a);
 assert.equal((await del("plan-details/"+mixed)).status,409);assert.equal(count(mixed),2);
 const actual=await make("Actual",[{account_id:a,amount:100000}]);
 const c=db.prepare("SELECT category_id FROM t_monthly_plan_detail WHERE id=?").get(actual).category_id;
 await create("transactions",{kind:"EXPENSE",category_id:c,plan_detail_id:actual,amount:10000,transaction_date:"2026-12-01",idempotency_key:crypto.randomUUID()});
 assert.equal((await del("plan-details/"+actual)).status,409);assert.equal(count(actual),1);
 const split=await make("Split",[{account_id:a,amount:60000},{account_id:b,amount:40000}]);
 assert.equal((await del("plan-details/"+split)).status,200);assert.equal(count(split),0);
 const closed=await make("Closed",[{account_id:a,amount:100000}]);
 db.prepare("UPDATE t_monthly_plan SET status='CLOSED' WHERE id=?").run(p);
 assert.equal((await del("plan-details/"+closed)).status,409);assert.equal(count(closed),1);
 assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
});


test("source-menu payments reuse legacy budgets, reject wrong categories and preserve ordinary planning",async()=>{
 let db;const call=fixture(x=>db=x),u={name:"Payment Source QA",email:"payment-source@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie);
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const parent=await create("categories",{name:"Kewajiban QA",kind:"OBLIGATION"}),card=await create("categories",{name:"Kartu Credit BNI",kind:"OBLIGATION",parent_id:parent}),mort=await create("categories",{name:"KPR BNI",kind:"OBLIGATION",parent_id:parent}),expense=await create("categories",{name:"Makan QA",kind:"EXPENSE"});
 const bank=await create("accounts",{name:"BNI QA",kind:"BANK"}),p=await create("plans",{year:2026,month:12});
 const cc=await create("obligations",{name:"Tagihan",kind:"CREDIT_CARD",principal:1000}),kpr=await create("mortgage-schedule",{name:"Rumah",start_date:"2026-01-01",tenor:120,monthly_amount:1000});
 const uid=db.prepare("SELECT user_id FROM t_monthly_plan WHERE id=?").get(p).user_id;
 for(const [id,cat,amount] of [["legacy-card",card,700],["legacy-kpr",mort,600]]){
  db.prepare("INSERT INTO t_monthly_plan_detail(id,user_id,created_by,changed_by,plan_id,category_id,original_amount,planned_amount) VALUES(?,?,?,?,?,?,?,?)").run(id,uid,uid,uid,p,cat,amount,amount);
  db.prepare("INSERT INTO t_fund_distribution(id,user_id,created_by,changed_by,plan_detail_id,account_id,amount) VALUES(?,?,?,?,?,?,?)").run(id+"-bank",uid,uid,uid,id,bank,amount);
 }
 const pay={obligation_id:cc,category_id:card,account_id:bank,transaction_date:"2026-12-10",amount:1000,idempotency_key:crypto.randomUUID()};
 assert.equal((await post("card-pay",{...pay,category_id:mort})).status,409);
 let r=await post("card-pay",pay);assert.equal(r.status,201,await r.clone().text());assert.equal((await post("card-pay",pay)).status,200);
 const mortgage={...pay,obligation_id:kpr,category_id:mort,installment_no:12,idempotency_key:crypto.randomUUID()};
 assert.equal((await post("mortgage-pay",{...mortgage,category_id:card})).status,409);
 r=await post("mortgage-pay",mortgage);assert.equal(r.status,201,await r.clone().text());assert.equal((await post("mortgage-pay",mortgage)).status,200);
 for(const [id,oid] of [["legacy-card",cc],["legacy-kpr",kpr]]){
  assert.equal(db.prepare("SELECT obligation_id FROM t_monthly_plan_detail WHERE id=?").get(id).obligation_id,oid);
  assert.equal(db.prepare("SELECT SUM(amount) n FROM t_fund_distribution WHERE plan_detail_id=?").get(id).n,1000);
  assert.equal(db.prepare("SELECT SUM(amount) n FROM t_transaction WHERE plan_detail_id=?").get(id).n,1000);
 }
 assert.equal((await post("plan-details",{plan_id:p,category_id:card,planned_amount:500})).status,409);
 assert.equal((await post("plan-details",{plan_id:p,category_id:expense,planned_amount:500})).status,201);
});


test("ordinary debt uses configured Pinjaman and All reports include older and future recorded months",async()=>{
 const call=fixture(),u={name:"Source Filter QA",email:"source-filter@example.invalid",password:"finplan-test-pass"};assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0],post=(r,b)=>call(r,b,cookie),read=async r=>(await (await call(r,null,cookie)).json()).data;
 const create=async(r,b)=>{const x=await post(r,b);assert.equal(x.status,201,await x.clone().text());return (await x.json()).id;};
 const parent=await create("categories",{name:"Kewajiban QA",kind:"OBLIGATION"}),loan=await create("categories",{name:"Pinjaman",kind:"OBLIGATION",parent_id:parent}),other=await create("categories",{name:"Hutang",kind:"OBLIGATION",parent_id:parent});
 const bank=await create("accounts",{name:"QA Bank",kind:"BANK"}),debt=await create("obligations",{name:"Pinjaman QA",kind:"DEBT",principal:3000});
 const pay={obligation_id:debt,category_id:loan,account_id:bank,transaction_date:"2026-12-10",amount:1000,idempotency_key:crypto.randomUUID()};
 assert.equal((await post("debt-pay",{...pay,category_id:other})).status,409);assert.equal((await post("debt-pay",pay)).status,201);
 assert.equal((await post("debt-pay",{...pay,transaction_date:"2027-01-10",idempotency_key:crypto.randomUUID()})).status,201);
 const a=await read("report-data?period=2026-12&scope=all");assert.equal(a.scope,"ALL");assert.equal(a.period,"2027-01");assert.equal(a.flows.filter(x=>x.kind==="DEBT_PAYMENT").reduce((n,x)=>n+x.amount,0),2000);
 assert.ok((await read("report-data?period=2026-12")).flows.every(x=>x.period<="2026-12"));
});

test("simplified card form payload creates full and installment bills without booking payment",async()=>{
 let db;const call=fixture(x=>{db=x}),u={name:"QA Simple Card",email:"simple-card@example.invalid",password:"finplan-test-pass"};
 assert.equal((await call("auth/register",u)).status,201);
 const cookie=(await call("auth/login",u)).headers.get("set-cookie").split(";")[0];
 const base={kind:"CREDIT_CARD",name:"Januari 2027",principal:1000000,start_date:null,due_date:"2027-01-15",notes:"",opening_paid_installments:0,bill_items:[]};
 for(const data of [{...base,tenor:null,installment_amount:null},{...base,tenor:3,installment_amount:333333,bill_items:[{name:"A",description:"Belanja",amount:1000000}]}]){
 const res=await call("obligations",data,cookie);assert.equal(res.status,201,await res.clone().text());const {id}=await res.json();
 const row=db.prepare("SELECT tenor,installment_amount,principal FROM t_obligation WHERE id=?").get(id);
 assert.equal(row.tenor,data.tenor);assert.equal(row.installment_amount,data.installment_amount);assert.equal(row.principal,data.principal);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM t_transaction WHERE obligation_id=?").get(id).n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM t_monthly_plan_detail WHERE obligation_id=?").get(id).n,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM t_obligation_split WHERE obligation_id=?").get(id).n,data.bill_items.length);
 }
 assert.equal((await call("obligations",{...base,tenor:3,installment_amount:0},cookie)).status,400);
});

test("card period filter excludes future and previously settled bills, preserves overdue and current payments",()=>{
 const s=readFileSync("public/assets/js/app.js","utf8");
 const rule=s.match(/const cardInPeriod=o=>[^\n]+/)[0];
 const filter=new Function("period","remainingDebt",rule+";return cardInPeriod")("2027-01",o=>Math.max(0,o.principal-o.paid_amount));
 const bill={principal:1000,paid_amount:0,paid_amount_month:0,due_date:"2027-01-10"};
 assert.equal(filter(bill),true);
 assert.equal(filter({...bill,due_date:"2027-02-10"}),false);
 assert.equal(filter({...bill,due_date:"2026-12-10",paid_amount:1000}),false);
 assert.equal(filter({...bill,due_date:"2026-12-10",paid_amount:500}),true);
 assert.equal(filter({...bill,paid_amount:1000,paid_amount_month:1000}),true);
});

test("debt period retains settled loans only in payment period and carries open loans",()=>{
 const s=readFileSync("public/assets/js/app.js","utf8");
 const rule=s.match(/const debtInPeriod=o=>[^\n]+/)[0];
 const filter=new Function("remainingDebt",rule+";return debtInPeriod")(o=>Math.max(0,o.principal-o.paid_amount));
 const loan={principal:1000,paid_amount:500,paid_amount_month:0,asOfActive:true};
 assert.equal(filter(loan),true);
 assert.equal(filter({...loan,asOfActive:false}),false);
 assert.equal(filter({...loan,paid_amount:1000}),false);
 assert.equal(filter({...loan,paid_amount:1000,paid_amount_month:500}),true);
});
