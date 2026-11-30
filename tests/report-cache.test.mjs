import assert from 'node:assert/strict';
import test from 'node:test';
import {readReportForPeriod} from '../public/assets/js/report-cache.js';
test('same year deduplicates requests, selected month remains exact, year and account isolated',async()=>{
 const m=new Map(),calls=[];const cachedRead=(key,ttl,load)=>{assert.equal(ttl,10000);if(!m.has(key))m.set(key,Promise.resolve().then(load));return m.get(key);};const read=(period,userId)=>readReportForPeriod({period,userId,cachedRead,load:p=>{calls.push([p,userId]);return {period:p,plans:[{amount:123}]}}});
 const [a,b]=await Promise.all([read('2026-11','a'),read('2026-12','a')]);assert.equal(calls.length,1);assert.equal(a.period,'2026-11');assert.equal(b.period,'2026-12');assert.deepEqual(a.plans,b.plans);assert.notEqual(a,b);
 await read('2027-01','a');await read('2026-12','b');assert.equal(calls.length,3);m.clear();await read('2026-12','a');assert.equal(calls.length,4);
});
