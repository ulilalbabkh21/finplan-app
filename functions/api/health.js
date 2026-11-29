export async function onRequestGet({env}) {
 const headers={'Cache-Control':'no-store','Content-Type':'application/json'};
 try {if(!env.DB)throw Error('binding');await env.DB.prepare('SELECT 1 AS ok').first();return new Response(JSON.stringify({ok:true,database:'connected'}),{headers})}
 catch{return new Response(JSON.stringify({ok:false,database:'unavailable'}),{status:503,headers})}
}
