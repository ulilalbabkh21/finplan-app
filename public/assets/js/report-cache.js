// Report endpoint returns the same two-year data for every month within a year.
// Keep the existing short cache TTL, but avoid refetching identical yearly data.
export function readReportForPeriod({period,userId,cachedRead,load}){
 const key='report-data:'+userId+':'+period.slice(0,4);
 return cachedRead(key,10000,()=>load(period)).then(data=>({...data,period}));
}
