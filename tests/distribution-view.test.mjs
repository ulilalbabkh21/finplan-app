import test from "node:test";
import assert from "node:assert/strict";
import {bankAllocationBreakdown, bankDonutSegments} from "../public/assets/js/distribution-view.js";

test("donut percentages use allocated amount, not full budget or transfer status",()=>{
  const accounts=[{id:"bni",name:"BNI"},{id:"bri",name:"BRI"}];
  const distributions=[{account_id:"bni",amount:2000000,transferred_on:null},{account_id:"bri",amount:1500000,transferred_on:null}];
  const summary=bankAllocationBreakdown(accounts,distributions,4000000);
  assert.equal(summary.allocated,3500000);
  assert.equal(summary.unallocated,500000);
  assert.equal(summary.allocationPercentage,87.5);
  assert.equal(summary.rows[0].name,"BNI");
  assert.ok(Math.abs(summary.rows[0].percentage-2000000/3500000*100)<1e-9);
  assert.ok(Math.abs(summary.rows[1].percentage-1500000/3500000*100)<1e-9);
  assert.ok(Math.abs(summary.rows.reduce((n,r)=>n+r.percentage,0)-100)<1e-9);
  const chart=bankDonutSegments(summary.rows);
  assert.equal(chart.length,2);
  assert.equal(chart[0].start,0);
  assert.ok(Math.abs(chart[1].start-chart[0].fraction)<1e-9);
  assert.ok(Math.abs(chart.reduce((sum,s)=>sum+s.fraction,0)-1)<1e-9);
});

test("transfers affect status only, while all bank allocations remain in chart",()=>{
  const acc=[{id:"1",name:"BNI"},{id:"2",name:"BRI"}];
  const rows=[{account_id:"1",amount:1000,transferred_on:"2026-11-30 10:00:00"},{account_id:"1",amount:500,transferred_on:null},{account_id:"2",amount:500,transferred_on:null}];
  const m=bankAllocationBreakdown(acc,rows,3000);
  assert.equal(m.allocated,2000);
  assert.equal(m.rows[0].transferred,1000);
  assert.equal(m.rows[0].pending,500);
  assert.equal(m.rows[0].transferPercentage,1000/1500*100);
  assert.equal(m.rows[0].percentage,75);
  assert.equal(m.rows[1].percentage,25);
  assert.equal(m.unallocated,1000);
});

test("empty budget and no bank allocations render valid empty chart data",()=>{
 const m=bankAllocationBreakdown([{id:"1",name:"BNI"}],[],0);
 assert.equal(m.allocated,0);
 assert.equal(m.allocationPercentage,0);
 assert.deepEqual(bankDonutSegments(m.rows),[]);
});
