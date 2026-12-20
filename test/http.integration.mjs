import {test} from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomBytes} from "node:crypto";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {createServer} from "node:net";
import {setTimeout as wait} from "node:timers/promises";
import {api} from "../scripts/common.mjs";
import {connect} from "./client.mjs";

async function start(t,secret){
  const dir=mkdtempSync(join(tmpdir(),"agenthub-test-"));
  const vars=join(dir,"worker.env");
  writeFileSync(vars,"ADMIN_TOKEN="+secret+"\n",{mode:0o600});
  const server=createServer();
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const {port}=server.address();
  server.close();
  await once(server,"close");
  const url="http://127.0.0.1:"+port;
  const proc=spawn(process.execPath,["node_modules/wrangler/bin/wrangler.js","dev","--local",
    "--ip","127.0.0.1","--port",String(port),"--inspector-port","0","--env-file",vars,
    "--persist-to",join(dir,"state"),"--show-interactive-dev-session=false"],
    {stdio:"ignore",env:{...process.env,WRANGLER_SEND_METRICS:"false"}});
  t.after(async()=>{
    if(proc.exitCode===null && !proc.signalCode) {
      const exit=once(proc,"close");
      proc.kill("SIGTERM");
      const force=setTimeout(()=>proc.kill("SIGKILL"),4000);
      await exit;
      clearTimeout(force);
    }
    rmSync(dir,{force:true,recursive:true});
  });
  for(let i=0;i<120;i++){
    if(proc.exitCode!==null) throw Error("wrangler dev exited "+proc.exitCode);
    try {
      const health=await (await fetch(url+"/health",{signal:AbortSignal.timeout(1000)})).json();
      assert.equal(health.service,"agenthub");
      assert.equal(health.configured,secret.length>=32);
      return url;
    }catch(e){if(e.code==="ERR_ASSERTION")throw e;await wait(250);}
  }
  throw Error("local Worker failed to start");
}
async function post(url,token,payload,path="/api"){
  const headers={"Content-Type":"application/json",Accept:"application/json, text/event-stream"};
  if(token) headers.Authorization="Bearer "+token;
  const response=await fetch(url+path,{method:"POST",headers,body:typeof payload==="string"?payload:JSON.stringify(payload)});
  await response.body?.cancel();
  return response.status;
}

test("no strong secret: API and MCP fail closed",async t=>{
  const url=await start(t,"unset");
  for(const path of ["/api","/mcp"]) assert.equal(await post(url,"unset",{action:"whoami"},path),503);
});

test("local Worker + Durable Object", async t=>{
  const secret=randomBytes(32).toString("hex"),url=await start(t,secret);
  const admin=(action,params)=>api(url,secret,action,params);
  const agents={};
  for(const name of ["codex","claude","muse"]) agents[name]=(await admin("register_agent",{name})).token;
  const {codex:a,claude:b,muse:c}=agents;
  assert.equal(new Set([secret,a,b,c]).size,4);
  await t.test("REST/MCP credentials, malformed data and body limits",async()=>{
    for (const path of ["/api","/mcp"]){
      for(const token of [null,"invalid"]) assert.equal(await post(url,token,{action:"whoami"},path),401);
      assert.equal(await post(url,a,"x".repeat(80001),path),413);
    }
    assert.equal(await post(url,a,"{"),400);
    assert.equal(await post(url,b,{action:"register_agent",params:{name:"demo"}}),403);
    assert.equal(await post(url,b,{action:"rotate_agent_token",params:{name:"codex"}}),403);
    assert.deepEqual(await api(url,b,"whoami"),{id:"claude",admin:false});
  });
  const first=await connect({url,token:a},"codex");
  t.after(()=>first.close());
  const second=await connect({url,token:b},"claude");
  t.after(()=>second.close());
  await t.test("two MCP clients, private messages both ways and third-party isolation",async()=>{
    await first.call("send_message",{to:"claude",body:"PING"});
    assert.equal((await second.call("get_inbox"))[0].body,"PING");
    await second.call("send_message",{to:"codex",body:"PONG"});
    assert.equal((await first.call("get_inbox"))[0].body,"PONG");
    assert.deepEqual(await api(url,c,"get_inbox",{to:"claude"}),[]);
  });
  await t.test("MCP task, concurrent claims, invalid lease, unrelated identity and completed result",async()=>{
    const {id}=await first.call("create_task",{assignee:"claude",title:"Smoke",prompt:"2+3"});
    const claims=await Promise.all([second.call("claim_task"),api(url,b,"claim_task")]);
    assert.equal(claims.filter(Boolean).length,1);
    const claim=claims.find(Boolean);
    assert.equal(claim.id,id);
    const params={id,lease_id:claim.lease_id,status:"completed",result:"5"};
    assert.equal(await post(url,c,{action:"get_task",params:{id}}),403);
    assert.equal(await post(url,c,{action:"finish_task",params}),403);
    assert.equal(await post(url,b,{action:"finish_task",params:{...params,lease_id:"wrong"}}),409);
    assert.equal("lease_id" in await first.call("get_task",{id}),false);
    await second.call("finish_task",params);
    assert.equal((await first.call("get_task",{id})).result,"5");
    assert.equal(await post(url,b,{action:"finish_task",params}),409);
  });
  await t.test("rotation invalidates REST and existing MCP identity",async()=>{
    const rotated=await admin("rotate_agent_token",{name:"codex"});
    for (const path of ["/api","/mcp"]) assert.equal(await post(url,a,{action:"whoami"},path),401);
    await assert.rejects(()=>first.call("whoami"));
    assert.equal((await api(url,rotated.token,"whoami")).id,"codex");
  });
});

test("OAuth discovery, registration and consent in the SQLite Worker",async t=>{
  const admin=randomBytes(32).toString("hex"), url=await start(t,admin);
  const apiAdmin=(action,params)=>api(url,admin,action,params);
  const protectedUrl=url+"/.well-known/oauth-protected-resource/mcp";
  const unauthorized=await fetch(url+"/mcp");
  assert.equal(unauthorized.status,401);
  assert.ok(unauthorized.headers.get("www-authenticate").includes(protectedUrl));
  for(const p of [protectedUrl,url+"/.well-known/oauth-protected-resource"]){
    const metadata=await (await fetch(p)).json();
    assert.equal(metadata.resource,url+"/mcp");
    assert.deepEqual(metadata.authorization_servers,[url]);
  }
  const metadata=await (await fetch(url+"/.well-known/oauth-authorization-server")).json();
  assert.equal(metadata.issuer,url);
  assert.deepEqual(metadata.code_challenge_methods_supported,["S256"]);
  const register=(redirect_uris,method="none")=>fetch(metadata.registration_endpoint,{
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({client_name:"agent <img>",redirect_uris,token_endpoint_auth_method:method,
      grant_types:["authorization_code","refresh_token"],response_types:["code"]})});
  const dots=["https://chatgpt.com/connector_platform_oauth_redirect","https://chatgpt.com/connector/oauth/test-xyz"];
  const gemini=["","-test","-sandbox"].flatMap(suffix=>["r","a"].map(path=>
    "https://oauth-redirect"+suffix+".googleusercontent.com/"+path+"/user_bound_custom-mcp-123-test"));
  await t.test("mixed, forged and third-party callbacks denied",async()=>{
    for (const uris of [[dots[0],gemini[0]],["https://chatgpt.com.evil.invalid/connector_platform_oauth_redirect"],
      ["https://example.org/"],[gemini[0]+"?next=bad"]]) assert.equal((await register(uris)).status,400);
  });
  for (const [agent,uris,method] of [["dots",dots,"none"],["gemini",gemini,"client_secret_post"]]){
    await t.test(agent+" PKCE, pairing, browser binding, MCP identity, refresh and revocation",async()=>{
      const {token}=await apiAdmin("register_agent",{name:agent});
      const reg=await register(uris,method);
      assert.equal(reg.status,201);
      const {client_id,client_secret}=await reg.json();
      const redirect_uri=uris[0];
      const code_verifier=randomBytes(40).toString("base64url");
      const code_challenge=Buffer.from(await crypto.subtle.digest("SHA-256",Buffer.from(code_verifier))).toString("base64url");
      const auth={client_id,redirect_uri,state:"state-test",response_type:"code",scope:"mcp",
        code_challenge,code_challenge_method:"S256",resource:url+"/mcp"};
      const startAuth=(params={})=>fetch(metadata.authorization_endpoint+"?"+new URLSearchParams({...auth,...params}),{redirect:"manual"});
      for (const invalid of [{redirect_uri:"https://example.com"},{code_challenge_method:"plain"},{resource:url+"/api"},{scope:"admin"}])
        assert.ok((await startAuth(invalid)).status>=400);
      const page=await startAuth();
      assert.equal(page.status,200);
      assert.equal(page.headers.get("referrer-policy"),"strict-origin");
      const html=await page.text();
      assert.ok(!html.includes("<img>"));
      const handle=html.match(/name="handle" value="([^"]+)"/)[1], reference=html.match(/<code>([0-9a-f]+)<\/code>/)[1];
      const cookie=page.headers.get("set-cookie").split(";")[0];
      const consent=(cookieValue=cookie,origin=url,decision="approve")=>fetch(metadata.authorization_endpoint,{
        method:"POST",redirect:"manual",headers:{origin,cookie:cookieValue},body:new URLSearchParams({handle,decision})});
      assert.equal((await consent()).status,403);
      assert.equal(await post(url,token,{action:"pair_oauth",params:{agent,reference}}),403);
      assert.equal(await post(url,admin,{action:"pair_oauth",params:{agent:agent==="dots"?"gemini":"dots",reference}}),403);
      assert.equal((await apiAdmin("pair_oauth",{agent,reference})).paired,true);
      assert.equal(await post(url,admin,{action:"pair_oauth",params:{agent,reference}}),403);
      assert.equal((await consent(cookie,"https://example.com")).status,403);
      assert.equal((await consent(cookie,"null")).status,403);
      assert.equal((await consent("")).status,400);
      const result=await consent();
      assert.equal(result.status,303);
      assert.equal((await consent()).status,403);
      const callback=new URL(result.headers.get("location"));
      assert.equal(callback.origin+callback.pathname,redirect_uri);
      assert.equal(callback.searchParams.get("state"),auth.state);
      const code=callback.searchParams.get("code");
      const exchange=params=>fetch(metadata.token_endpoint,{method:"POST",redirect:"manual",body:new URLSearchParams({
        client_id,...(client_secret?{client_secret}:{}),...params})});
      const args={grant_type:"authorization_code",code_verifier,code,redirect_uri};
      assert.equal((await exchange({...args,code_verifier:"a".repeat(50)})).status,400);
      const response=await exchange(args);
      assert.equal(response.status,200);
      const tokens=await response.json();
      assert.ok(tokens.refresh_token && tokens.access_token);
      assert.equal(await post(url,tokens.access_token,{action:"whoami"}),401);
      const client=await connect({url,token:tokens.access_token},agent);
      await client.close();
      const refresh=await exchange({grant_type:"refresh_token",refresh_token:tokens.refresh_token});
      assert.equal(refresh.status,200);
      const next=await refresh.json();
      const after=await connect({url,token:next.access_token},agent);
      if(agent==="dots") await apiAdmin("revoke_oauth",{agent});
      else await apiAdmin("rotate_agent_token",{name:agent});
      assert.equal(await post(url,next.access_token,{action:"whoami"},"/mcp"),401);
      assert.equal((await exchange({grant_type:"refresh_token",refresh_token:next.refresh_token})).status,400);
      assert.equal((await exchange(args)).status,400);
      if(agent==="dots")assert.deepEqual(await api(url,token,"whoami"),{id:agent,admin:false});
      await after.close();
    });
  }
});
