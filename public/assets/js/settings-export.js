// Small dependency-free XLSX writer (uncompressed ZIP); user text is never a formula.
const enc=new TextEncoder(),declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rels='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const crcTable=Array.from({length:256},(_,i)=>{let c=i;for(let n=0;n<8;n++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function zip(files){
 const parts=[],central=[];let offset=0,centralSize=0;
 const h=n=>{const a=new Uint8Array(n);return [a,new DataView(a.buffer)]};
 for(const [name,source] of Object.entries(files)){
  const key=enc.encode(name),data=enc.encode(source),crc=crc32(data);
  const [local,l]=h(30);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,key.length,true);
  const [c,v]=h(46);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(14,33,true);v.setUint32(16,crc,true);v.setUint32(20,data.length,true);v.setUint32(24,data.length,true);v.setUint16(28,key.length,true);v.setUint32(42,offset,true);
  parts.push(local,key,data);central.push(c,key);offset+=local.length+key.length+data.length;centralSize+=c.length+key.length;
 }
 const [end,e]=h(22),count=Object.keys(files).length;e.setUint32(0,0x06054b50,true);e.setUint16(8,count,true);e.setUint16(10,count,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 return new Blob([...parts,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
function col(i){let a='';for(i++;i>0;i=Math.floor((i-1)/26))a=String.fromCharCode(65+(i-1)%26)+a;return a}
function sheet(rows){
 const keys=[...new Set(rows.flatMap(Object.keys))];
 const entries=keys.length?[keys,...rows.map(r=>keys.map(k=>r[k]))]:[['Belum ada data']];
 const body=entries.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>{const ref=col(j)+(i+1);return typeof v==='number'&&Number.isFinite(v)?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(String(typeof v==='object'&&v!==null?JSON.stringify(v):v??'').slice(0,32767))+'</t></is></c>'}).join('')+'</row>').join('');
 return declaration+'<worksheet xmlns="'+main+'"><sheetData>'+body+'</sheetData></worksheet>';
}
export function makeWorkbook(backup){
 const {preferences_json,asset_allocation_json,...profile}=backup.profile||{},entries=[['Profil',[profile]],...Object.entries(backup.tables)],files={};
 const content='<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+entries.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('');
 files['[Content_Types].xml']=declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+content+'</Types>';
 files['_rels/.rels']=declaration+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rels+'/officeDocument" Target="xl/workbook.xml"/></Relationships>';
 files['xl/workbook.xml']=declaration+'<workbook xmlns="'+main+'" xmlns:r="'+rels+'"><sheets>'+entries.map(([name],i)=>'<sheet name="'+xml(name.slice(0,31))+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>';
 files['xl/_rels/workbook.xml.rels']=declaration+'<Relationships xmlns="'+pkg+'">'+entries.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rels+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>';
 entries.forEach(([name,rows],i)=>{files['xl/worksheets/sheet'+(i+1)+'.xml']=sheet(rows)});
 return zip(files);
}
export function downloadFile(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
