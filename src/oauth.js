import { AuthorizationError, OAuthAuthorizationServer, OAuthError } from "@cloudflare/workers-oauth-provider";
import { digest, HubError } from "./core.js";

export const protectedPath = "/.well-known/oauth-protected-resource";
export const discoveryPath = "/.well-known/oauth-authorization-server";
export const oauthRoutes = new Set([discoveryPath, "/authorize", "/oauth/register", "/oauth/token"]);
const allowed = id => id === "dots" || id === "gemini";
const reject = () => { throw new HubError(403, "Authorization refused"); };
const key = name => "oauth:" + name;
const now = () => Math.floor(Date.now()/1000);

// The provider only uses text/JSON values and paginated key lists. Keep its data
// in the same SQLite DO transaction as revocation, pairing and code redemption.
function providerStore(tx) {
  return {
    async get(name, options) {
      const entry = await tx.get(key(name));
      if (!entry || entry.until <= now()) return null;
      return (options?.type ?? options) === "json" ? JSON.parse(entry.value) : entry.value;
    },
    async put(name, value, options = {}) {
      const until = options.expiration ?? now() + (options.expirationTtl ?? 90*86400);
      const old = await tx.get(key(name));
      if (old) await tx.delete("expires:"+old.until+":"+name);
      await tx.put(key(name), { value, until, metadata: options.metadata });
      await tx.put("expires:"+until+":"+name, name);
    },
    async delete(name) {
      const old = await tx.get(key(name));
      if (old) await tx.delete("expires:"+old.until+":"+name);
      await tx.delete(key(name));
    },
    async list({prefix="",cursor,limit=1000}) {
      const page = await tx.list({ prefix:key(prefix), ...(cursor ? {startAfter:cursor}:{}), limit });
      const keys = [];
      let last;
      for (const [k, row] of page) {
        last=k;
        if (row.until > now()) keys.push({name:k.slice(key("").length),metadata:row.metadata});
      }
      return {keys, list_complete:page.size<limit, cursor:page.size===limit?last:undefined};
    }
  };
}

async function sweep(tx) {
  const expired = await tx.list({prefix:"expires:",end:"expires:"+(now()+1)+":",limit:24});
  for (const [index, name] of expired) {
    const row = await tx.get(key(name));
    if (row && row.until <= now()) await tx.delete(key(name));
    await tx.delete(index);
  }
}

// Ignore self-asserted DCR names. Bind the role to the exact registered callback.
function role(uri) {
  if (typeof uri !== "string") return null;
  if (/^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]{1,180})$/.test(uri)) return "dots";
  if (/^https:\/\/oauth-redirect(?:-test|-sandbox)?\.googleusercontent\.com\/[ra]\/[a-zA-Z0-9._-]{1,512}$/.test(uri)) return "gemini";
  return null;
}
async function version(tx,id) {
  if (!allowed(id)) return null;
  const agent = await tx.get("agent:"+id);
  return agent ? digest(agent.hash + ":" + (await tx.get("oauth-version:"+id) ?? "")) : null;
}

/** @returns {OAuthAuthorizationServer<{OAUTH_KV: ReturnType<typeof providerStore>}>} */
function server(origin,tx) {
  return new OAuthAuthorizationServer({
    issuer:origin, resources:[origin+"/mcp"], defaultResource:origin+"/mcp",
    tokenEndpoint:"/oauth/token", clientRegistrationEndpoint:"/oauth/register",
    scopesSupported:["mcp"], accessTokenTTL:3600, refreshTokenTTL:30*86400, clientRegistrationTTL:45*86400,
    clientIdMetadataDocumentEnabled:false, allowTokenExchangeGrant:false,
    clientRegistrationCallback({clientMetadata}) {
      const uris = clientMetadata.redirect_uris;
      if (!Array.isArray(uris) || !uris.length || uris.length>8 || !role(uris[0]) || uris.some(u=>role(u)!==role(uris[0])))
        return {code:"invalid_redirect_uri",description:"Register only ChatGPT or Gemini callbacks, separately."};
    },
    async tokenExchangeCallback({userId,props}) {
      const current = await version(tx,userId);
      if (!current || current!==props?.version) throw new OAuthError("invalid_grant",{description:"Pairing revoked"});
    },
    onError:()=>{} // Never log client input, authorization codes or tokens.
  });
}
export async function oauthActor(tx,origin,token) {
  const auth = await server(origin,tx).validateToken(origin+"/mcp",token,{OAUTH_KV:providerStore(tx)});
  if (!auth || !allowed(auth.userId) || !auth.scope.includes("mcp") || !auth.props?.version ||
      auth.props.version !== await version(tx,auth.userId)) throw new HubError(401,"Invalid token");
  return {id:auth.userId,admin:false};
}

export async function manageOAuth(tx,actor,action,params) {
  const id=params?.agent;
  if (!actor.admin || !allowed(id)) reject();
  if (action==="revoke_oauth") {
    await tx.put("oauth-version:"+id,crypto.randomUUID());
    return {id,revoked:true};
  }
  const ref = params.reference;
  if (typeof ref!=="string" || !/^[0-9a-f]{24}$/.test(ref)) reject();
  const kv=providerStore(tx);
  const pair=await kv.get("pair:"+ref,"json");
  if (!pair || pair.id!==id || pair.authorized || pair.version!==await version(tx,id)) reject();
  await kv.put("pair:"+ref,JSON.stringify({...pair,authorized:true}),{expiration:pair.until});
  return {id,paired:true,host:pair.host};
}

const esc = value => value.replace(/[&<>"']/g,ch=>"&#"+ch.charCodeAt(0)+";");
const reference = async handle => (await digest("pair:"+handle)).slice(0,24);
async function consent(request,oauth,tx,kv) {
  const origin = new URL(request.url).origin;
  if (request.method==="GET") {
    const auth = await oauth.parseAuthRequest(request);
    const id = role(auth.redirectUri);
    const v = await version(tx,id);
    if (!v || !auth.state || auth.codeChallengeMethod!=="S256" || !/^[A-Za-z0-9_-]{43}$/.test(auth.codeChallenge??"") ||
      auth.scope.some(s=>s!=="mcp") || auth.responseType!=="code") reject();
    const details = await oauth.describeConsent(auth);
    const {handle,headers}=await oauth.beginConsent(auth);
    const ref=await reference(handle);
    const pair={id,host:details.redirectHost,version:v,until:now()+600,authorized:false};
    await kv.put("pair:"+ref,JSON.stringify(pair),{expiration:pair.until});
    headers.set("Content-Type","text/html; charset=utf-8");
    // no-referrer suppresses Origin on browser form POST. Send only our origin,
    // never the query string, and suppress referrers on the callback redirect.
    headers.set("Referrer-Policy","strict-origin");
    headers.set("X-Content-Type-Options","nosniff");
    headers.set("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
    return new Response(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AgentHub 授權 · ${id}</title><style>body{color:#26241F;background:#FAF9F5;font:17px/1.7 system-ui;margin:7vh auto;max-width:36rem;padding:0 20px}main{background:#FFFDF8;border:1px solid #F3ECE0;border-radius:18px;padding:24px}h1{font-size:1.45rem}b,code{overflow-wrap:anywhere}button{font:inherit;border-radius:8px;padding:8px 18px;border:0;background:#F3ECE0;color:#26241F;cursor:pointer}button:first-child{background:#9F472C;color:white;margin-right:12px}</style>
<main><b>AgentHub · 私人通訊中樞</b><h1>連接 ${id==="dots"?"Dots / ChatGPT":"Gemini"}？</h1>
<p>客戶端自報名稱為 <bdi>${esc(details.clientName.slice(0,100))}</bdi>。授權後會返回 <b>${esc(details.redirectHost)}</b>。</p>
<p>僅以 <b>${id}</b> 身分使用 MCP（mcp），可查成員、收發訊息、指派及處理任務。沒有管理權限。</p>
<p>配對編號 <code>${ref}</code></p>
<p>僅限您剛從平台發起的請求。請由本機管理員核對並配對後，在 10 分鐘內按下同意。請勿輸入金鑰。</p>
<form method="post" action="/authorize"><input type="hidden" name="handle" value="${esc(handle)}">
<div><button name="decision" value="approve">同意連接</button><button name="decision" value="deny">取消</button></div></form></main></html>`,{headers});
  }
  if (request.method!=="POST" || request.headers.get("origin")!==origin ||
    request.headers.get("content-type")?.split(";")[0]!=="application/x-www-form-urlencoded") reject();
  const data = new URLSearchParams(await request.text());
  const handle=data.get("handle")??"";
  const k="pair:"+await reference(handle);
  if (data.get("decision")==="deny") {
    const denied=await oauth.denyConsent(request,handle);
    await kv.delete(k);
    return new Response(null,{status:303,headers:denied.headers});
  }
  const pair=await kv.get(k,"json");
  if (data.get("decision")!=="approve" || !pair?.authorized || pair.version!==await version(tx,pair.id))
    throw new HubError(403,"尚未配對或已逾時。請返回授權頁，確認配對後再試。");
  const approved=await oauth.approveConsent(request,handle,{scope:["mcp"]});
  if (role(approved.request.redirectUri)!==pair.id) reject();
  await kv.delete(k);
  const {redirectTo}=await oauth.completeAuthorization({
    request:approved.request,userId:pair.id,metadata:{},scope:["mcp"],props:{version:pair.version}
  });
  approved.headers.set("Location",redirectTo);
  approved.headers.set("Referrer-Policy","no-referrer");
  return new Response(null,{status:303,headers:approved.headers});
}

export async function oauthEndpoint(tx,req,ctx) {
  const {origin,pathname}=new URL(req.url);
  const kv=providerStore(tx), env={OAUTH_KV:kv};
  const provider=server(origin,tx);
  if (pathname==="/oauth/register" || pathname==="/authorize") {
    const minute=Math.floor(now()/60);
    const prev=await tx.get("auth-rate:"+pathname);
    const count=prev?.minute===minute ? prev.count+1 : 1;
    if (count>60) throw new HubError(429,"Retry later");
    await tx.put("auth-rate:"+pathname,{minute,count});
  }
  await sweep(tx);
  try {
    if (pathname==="/authorize") return await consent(req,provider.getOAuthApi(env),tx,kv);
    return await provider.fetch(req,env,ctx);
  } catch(e) {
    if (e instanceof AuthorizationError) throw new HubError(400,"Invalid or expired authorization. Restart from the app.");
    throw e;
  }
}
