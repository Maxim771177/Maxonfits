/**
 * MAX & FITS — Trello OAuth 2.0 backend (Cloudflare Worker)
 * Required Worker vars: TRELLO_CLIENT_ID, TRELLO_CLIENT_SECRET,
 * REDIRECT_URI, FRONTEND_ORIGIN. Bind KV namespace as TREllo_KV.
 */
const headers=(env)=>({"content-type":"application/json; charset=utf-8","access-control-allow-origin":env.FRONTEND_ORIGIN,"access-control-allow-credentials":"true","vary":"Origin","cache-control":"no-store"});
const json=(data,status=200,env)=>new Response(JSON.stringify(data),{status,headers:headers(env)});
const b64url=(bytes)=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const random=(n=48)=>{const a=new Uint8Array(n);crypto.getRandomValues(a);return b64url(a)};
async function token(env,body){
 const r=await fetch("https://auth.atlassian.com/oauth/token",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...body,client_id:env.TRELLO_CLIENT_ID,client_secret:env.TRELLO_CLIENT_SECRET})});
 const d=await r.json();if(!r.ok)throw new Error(d.error_description||d.error||"Trello token request failed");return d;
}
async function accessToken(env){
 const saved=await env.TRELLO_KV.get("trello:tokens","json");
 if(!saved?.refresh_token)throw new Error("Trello is not connected");
 if(saved.expires_at>Date.now()+60000)return saved.access_token;
 const next=await token(env,{grant_type:"refresh_token",refresh_token:saved.refresh_token});
 await env.TRELLO_KV.put("trello:tokens",JSON.stringify({...next,expires_at:Date.now()+next.expires_in*1000}));
 return next.access_token;
}
async function trello(env,path,init={}){
 const access=await accessToken(env);
 const r=await fetch("https://api.trello.com/1/"+path,{...init,headers:{...(init.headers||{}),authorization:"Bearer "+access}});
 const body=await r.text();if(!r.ok)throw new Error("Trello API "+r.status+": "+body.slice(0,300));
 return body?JSON.parse(body):{};
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(request.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":env.FRONTEND_ORIGIN,"access-control-allow-credentials":"true","access-control-allow-methods":"GET,POST,PATCH,OPTIONS","access-control-allow-headers":"content-type","access-control-max-age":"86400","vary":"Origin"}});
  if(request.headers.get("Origin") && request.headers.get("Origin")!==env.FRONTEND_ORIGIN)return new Response("Origin not allowed",{status:403});
  try{
   if(url.pathname==="/health")return json({ok:true,service:"max-fits-trello"},200,env);
   if(url.pathname==="/auth/start"){
    const state=random(32),verifier=random(64),challenge=b64url(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier)));
    await env.TRELLO_KV.put("oauth:"+state,JSON.stringify({verifier,created:Date.now()}),{expirationTtl:600});
    const p=new URLSearchParams({client_id:env.TRELLO_CLIENT_ID,scope:"read:board:trello write:board:trello offline_access",redirect_uri:env.REDIRECT_URI,response_type:"code",prompt:"consent",state,code_challenge:challenge,code_challenge_method:"S256"});
    return Response.redirect("https://auth.atlassian.com/authorize?"+p,302);
   }
   if(url.pathname==="/oauth/callback"){
    const code=url.searchParams.get("code"),state=url.searchParams.get("state"),err=url.searchParams.get("error");
    if(err) return Response.redirect(env.FRONTEND_ORIGIN+"?trello_error="+encodeURIComponent(err),302);
    if(!code||!state)return new Response("Missing OAuth code/state", {status:400});
    const raw=await env.TRELLO_KV.get("oauth:"+state,"json");if(!raw||Date.now()-raw.created>600000)return new Response("OAuth state expired or invalid",{status:400});
    await env.TRELLO_KV.delete("oauth:"+state);
    const t=await token(env,{grant_type:"authorization_code",code,redirect_uri:env.REDIRECT_URI,code_verifier:raw.verifier});
    await env.TRELLO_KV.put("trello:tokens",JSON.stringify({...t,expires_at:Date.now()+t.expires_in*1000}));
    return Response.redirect(env.FRONTEND_ORIGIN+"?trello=connected",302);
   }
   if(url.pathname==="/api/status"){
    const saved=await env.TRELLO_KV.get("trello:tokens","json");return json({connected:!!saved?.refresh_token});
   }
   if(url.pathname==="/api/me")return json(await trello(env,"members/me?fields=id,username,fullName"),200,env);
   if(url.pathname==="/api/boards")return json(await trello(env,"members/me/boards?filter=open&fields=id,name,url"),200,env);
   if(url.pathname==="/api/boards"&&request.method==="POST"){
    const body=await request.json();return json(await trello(env,"boards",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}),200,env);
   }
   if(url.pathname==="/api/cards"&&request.method==="POST"){
    const body=await request.json();const p=new URLSearchParams({idList:body.idList,name:body.name,desc:body.desc||""});
    return json(await trello(env,"cards",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:p}),200,env);
   }
   if(url.pathname==="/api/cards"&&request.method==="PATCH"){
    const body=await request.json();const p=new URLSearchParams({name:body.name||"",desc:body.desc||"",due:body.due||"",closed:String(!!body.closed)});
    return json(await trello(env,"cards/"+encodeURIComponent(body.id),{method:"PUT",headers:{"content-type":"application/x-www-form-urlencoded"},body:p}),200,env);
   }
   const listMatch=url.pathname.match(/^\/api\/boards\/([^/]+)\/lists$/);
   if(listMatch)return json(await trello(env,"boards/"+encodeURIComponent(listMatch[1])+"/lists?filter=open"),200,env);
   const cardMatch=url.pathname.match(/^\/api\/lists\/([^/]+)\/cards$/);
   if(cardMatch)return json(await trello(env,"lists/"+encodeURIComponent(cardMatch[1])+"/cards?filter=open"),200,env);
   return json({error:"Not found"},404,env);
  }catch(e){return json({error:e.message||"Internal error"},500,env)}
 }
};
