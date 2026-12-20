import { oauthActor, oauthEndpoint, oauthRoutes, protectedPath, discoveryPath, manageOAuth } from "./oauth.js";
import { DurableObject } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { authenticate, operate, HubError } from "./core.js";

const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const bearer = r => (r.headers.get("Authorization")||"").match(/^Bearer ([^\s]+)$/i)?.[1];
const errorResponse = e => json({error:e instanceof HubError?e.message:"Internal error"},e instanceof HubError?e.status:500);
// Bound the body before parsing, even for chunked transfers with no Content-Length.
async function bounded(request) {
  const limit = 80000;
  if (Number(request.headers.get("content-length")) > limit) throw new HubError(413,"Request too large");
  const reader = request.body?.getReader();
  if (!reader) throw new HubError(400,"Expected JSON body");
  const bytes = new Uint8Array(limit);
  let used = 0;
  for (;;) {
    const {value,done} = await reader.read();
    if (done) return bytes.subarray(0,used);
    if (used + value.byteLength > limit) {
      await reader.cancel();
      throw new HubError(413,"Request too large");
    }
    bytes.set(value,used);
    used += value.byteLength;
  }
}
async function body(request) {
  try {
    const raw=new TextDecoder().decode(await bounded(request));
    const data=JSON.parse(raw);
    if(!data || typeof data!=="object" || Array.isArray(data)) throw new Error();
    return data;
  } catch(e) { if(e instanceof HubError) throw e; throw new HubError(400,"Expected JSON object"); }
}

// One private workspace. All mutation and claim operations run inside one storage transaction.
export class Hub extends DurableObject {
  async fetch(request) {
    try {
      const url=new URL(request.url);
      if (oauthRoutes.has(url.pathname)) {
        if (!this.env.ADMIN_TOKEN || this.env.ADMIN_TOKEN.length<32) throw new HubError(503,"Not configured");
        // Buffer before the transaction so a retry cannot reuse a consumed stream.
        const bytes=request.method==="POST" ? await bounded(request) : undefined;
        return await this.ctx.storage.transaction(tx=>oauthEndpoint(tx,
          new Request(url,{method:request.method,headers:request.headers,body:bytes}),this.ctx));
      }
      const data=await body(request);
      const result=await this.ctx.storage.transaction(async tx=>{
        const token=bearer(request);
        const mcp=url.pathname==="/_mcp";
        const actor=mcp && token?.includes(":") && this.env.ADMIN_TOKEN?.length>=32
          ? await oauthActor(tx,url.origin,token) : await authenticate(tx,token,this.env.ADMIN_TOKEN);
        if (!mcp && ["pair_oauth","revoke_oauth"].includes(data.action)) return manageOAuth(tx,actor,data.action,data.params);
        return operate(tx,actor,data.action,data.params);
      });
      return json({ok:true,result});
    } catch(e) {return errorResponse(e);}
  }
}

/** @type {Record<string, [string, Record<string, z.ZodType>]>} */
const definitions={
  whoami:["Show the authenticated identity",{}],
  list_agents:["List registered agents (not presence)",{}],
  send_message:["Send a private message to an agent or admin",{to:z.string(),body:z.string()}],
  get_inbox:["Read the latest 100 incoming messages",{}],
  create_task:["Assign a task to a registered agent",{assignee:z.string(),title:z.string(),prompt:z.string()}],
  list_tasks:["List tasks assigned to you; admin specifies assignee",{assignee:z.string().optional()}],
  get_task:["Read one task and its result",{id:z.string()}],
  claim_task:["Claim the next pending task for yourself",{}],
  finish_task:["Finish a claimed task",{id:z.string(),lease_id:z.string(),status:z.enum(["completed","failed"]),result:z.string()}]
};

async function callHub(stub,token,action,params={},origin="") {
  const r=await stub.fetch(origin?origin+"/_mcp":"https://hub.internal/action",{
    method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({action,params})
  });
  const data=await r.json();
  if(!r.ok) throw new HubError(r.status,data.error||"Hub error");
  return data.result;
}
function createServer(stub,token,origin) {
  const server=new McpServer({name:"AgentHub Starter",version:"0.1.0"});
  for(const [action,[description,inputSchema]] of Object.entries(definitions)){
    server.registerTool(action,{description,inputSchema},async args=>{
      try {
        const result=await callHub(stub,token,action,args,origin);
        return {content:[{type:"text",text:JSON.stringify(result)}]};
      } catch(e) {
        return {isError:true,content:[{type:"text",text:e instanceof HubError?e.message:"Internal error"}]};
      }
    });
  }
  return server;
}
const landing = `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>AgentHub Starter</title><style>body{font:16px system-ui;background:#111827;color:#e5e7eb;max-width:760px;margin:5rem auto;padding:0 1.2rem;line-height:1.6}h1{font-size:2.5rem;color:#fff}code{color:#93c5fd}a{color:#93c5fd}section{padding:1.4rem;border:1px solid #374151;border-radius:12px}</style><h1>AgentHub</h1><p>Private agent mailbox · Cloudflare Workers</p><section><p>REST API: <code>POST /api</code> · Remote MCP: <code>/mcp</code></p><p>All operations require authentication. Keep your tokens private. Configure ADMIN_TOKEN and issue a separate token for each agent. Refer to the packaged README and AGENTS.md.</p><p><a href="/health">Health check</a></p></section></html>`;
export default {
 async fetch(request,env,ctx) {
  const url=new URL(request.url);
  if(url.pathname==="/"&&request.method==="GET") return new Response(landing,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}});
  if(url.pathname==="/health"&&request.method==="GET") return json({service:"agenthub",configured:typeof env.ADMIN_TOKEN==="string"&&env.ADMIN_TOKEN.length>=32});
  if ([protectedPath,protectedPath+"/mcp"].includes(url.pathname)) {
    const headers={"Access-Control-Allow-Origin":"*","Cache-Control":"no-store","Access-Control-Allow-Methods":"GET,HEAD,OPTIONS"};
    if (request.method==="OPTIONS"||request.method==="HEAD") return new Response(null,{headers});
    if (request.method!=="GET") return json({error:"Use GET"},405);
    return Response.json({resource:url.origin+"/mcp",authorization_servers:[url.origin],scopes_supported:["mcp"],
      resource_name:"AgentHub",bearer_methods_supported:["header"]},{headers});
  }
  const challenge=()=>Response.json({error:"Bearer token required"},{status:401,headers:{
    "Cache-Control":"no-store","WWW-Authenticate":'Bearer realm="AgentHub", resource_metadata="'+url.origin+protectedPath+'/mcp", scope="mcp"'
  }});
  const token=bearer(request);
  const stub=env.HUB.get(env.HUB.idFromName("private-workspace"));
  try {
    if (oauthRoutes.has(url.pathname) || url.pathname===discoveryPath+"/mcp") {
      if (url.pathname===discoveryPath+"/mcp") return await stub.fetch(new Request(url.origin+discoveryPath,request));
      return await stub.fetch(request);
    }
    if(!["/api","/mcp"].includes(url.pathname)) return json({error:"Not found"},404);
    if(!token || token.length>256) return url.pathname==="/mcp" ? challenge() : json({error:"Bearer token required"},401);
    if(url.pathname==="/api"){
      if(request.method!=="POST") return json({error:"Use POST"},405);
      const data=await body(request);
      return json({ok:true,result:await callHub(stub,token,data.action,data.params)});
    }
    // Fail closed before MCP negotiation. Tool methods use the same actor token.
    await callHub(stub,token,"whoami",{},url.origin);
    if(request.method==="POST"){
      const bytes = await bounded(request);
      request = new Request(request.url,{method:"POST",headers:request.headers,body:bytes});
    }
    return await createMcpHandler(()=>createServer(stub,token,url.origin))(request,env,ctx);
  } catch(e) {
    if(url.pathname==="/mcp" && e instanceof HubError && e.status===401) return challenge();
    return errorResponse(e);
  }
 }
};
