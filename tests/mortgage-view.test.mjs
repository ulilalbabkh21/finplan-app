import test from "node:test";
import assert from "node:assert/strict";
import {installmentAt,monthFor,mortgageModel,mortgageYearRanges} from "../public/assets/js/mortgage-view.js";
test("monthly KPR installment index follows contract start, including year boundaries",()=>{
 assert.equal(monthFor("2023-09-01",1),"2023-09");
 assert.equal(monthFor("2023-09-01",12),"2024-08");
 assert.equal(monthFor("2023-09-01",13),"2024-09");
 assert.equal(installmentAt("2023-09-01","2024-09"),13);
 assert.equal(installmentAt("2023-09-01","2023-08"),0);
});
test("new rate applies prospectively; full, partial and opening payments appear correctly",()=>{
 const mortgage={id:"k1",start_date:"2026-09-01",tenor:6,opening_paid_installments:1,installment_amount:1000};
 const schedule={rates:[{obligation_id:"k1",start_installment:4,monthly_amount:1500}],
  payments:[{obligation_id:"k1",installment_no:2,paid_amount:400},{obligation_id:"k1",installment_no:4,paid_amount:1500}]};
 const x=mortgageModel(schedule,mortgage,"2026-12");
 assert.deepEqual(x.rows.map(r=>r.amount),[1000,1000,1000,1500,1500,1500]);
 assert.equal(x.total,7500);
 assert.equal(x.paid,2900);
 assert.equal(x.remaining,4600);
 assert.equal(x.current.installment_no,4);
 assert.equal(x.current.status,"PAID");
 assert.equal(x.rows[1].status,"PARTIAL");
 assert.equal(x.rows[0].status,"PAID");
 assert.ok(x.percentage>38&&x.percentage<39);
});
test("legacy KPR without start date remains viewable, not assigned invented payment months",()=>{
 const x=mortgageModel({rates:[],payments:[]},{id:"old",start_date:null,tenor:2,opening_paid_installments:0,installment_amount:1000},"2026-11");
 assert.equal(x.rows.length,2);
 assert.equal(x.rows[0].period,null);
 assert.equal(x.current,null);
 assert.equal(x.remaining,2000);
});

test("ten-year KPR supports different monthly installments across nonoverlapping year ranges",()=>{
 const mortgage={id:"kpr10",start_date:"2026-09-01",tenor:120,opening_paid_installments:0,installment_amount:5000000};
 const schedule={rates:[{obligation_id:"kpr10",start_installment:37,monthly_amount:6000000},{obligation_id:"kpr10",start_installment:61,monthly_amount:7000000}],payments:[]};
 const m=mortgageModel(schedule,mortgage,"2029-09");
 const ranges=mortgageYearRanges(m);
 assert.deepEqual(ranges,[
  {start_year:1,end_year:3,monthly_amount:5000000},
  {start_year:4,end_year:5,monthly_amount:6000000},
  {start_year:6,end_year:10,monthly_amount:7000000}
 ]);
 assert.equal(m.rows[35].amount,5000000);
 assert.equal(m.rows[36].amount,6000000);
 assert.equal(m.rows[59].amount,6000000);
 assert.equal(m.rows[60].amount,7000000);
 assert.equal(m.current.amount,6000000);
 assert.equal(m.total,36*5000000+24*6000000+60*7000000);
 assert.equal(m.remaining,m.total);
});
