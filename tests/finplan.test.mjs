import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { onRequest as auth } from "../functions/api/auth/[[action]].js";
import { onRequest as finance } from "../functions/api/[[path]].js";

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  for (const migration of readdirSync("migrations").sort()) {
    sqlite.exec(readFileSync(join("migrations", migration), "utf8"));
  }
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          const statement = sqlite.prepare(sql);
          return {
            first: () => statement.get(...args),
            run: () => ({ meta: statement.run(...args) }),
            all: () => ({ results: statement.all(...args) }),
          };
        },
      };
    },
    batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((stmt) => stmt.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return async (route, body, cookie = "") => {
    const isAuth = route.startsWith("auth/");
    const origin = "https://finplan.test";
    const request = new Request(origin + "/api/" + route, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        Cookie: cookie,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const ctx = {
      request,
      env: { DB: db, ALLOW_DEV_REGISTRATION: "true" },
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
