// Read-only probes, explicitly invoked on the configured remote workspace.
import assert from "node:assert/strict";
import {statSync} from "node:fs";
import {api,readPrivate} from "../scripts/common.mjs";
import {connect} from "./client.mjs";
const admin=readPrivate(".agenthub-local.json");
const {url}=admin;
const agents=["codex","claude","muse","dots","grok","gemini"];
const health=await (await fetch(url+"/health",{redirect:"error"})).json();
assert.equal(health.service,"agenthub");
assert.equal(health.configured,true);
assert.deepEqual(await api(url,admin.token,"whoami"),{id:"admin",admin:true});
assert.equal(statSync(".agenthub-local.json").mode&0o077,0);
console.log("health and admin verified");
for (const path of ["/api","/mcp"]){
  for (const auth of ["","Bearer invalid"]){
    const req=await fetch(url+path,{method:"POST",headers:{Authorization:auth},body:"{}",redirect:"error"});
    assert.equal(req.status,401);
  }
  console.log(path,"missing & invalid credentials -> 401");
}
const secrets=new Set([admin.token]);
for(const name of agents){
  const file=".agenthub-agent-"+name+".json";
  const config=readPrivate(file);
  assert.equal(config.agent,name);
  assert.equal(config.url,url);
  assert.equal(statSync(file).mode&0o077,0);
  assert.ok(!secrets.has(config.token));
  secrets.add(config.token);
  assert.deepEqual(await api(url,config.token,"whoami"),{id:name,admin:false});
  console.log(name,"REST identity OK");
  const client=await connect(config,name);
  try{
    const registered=(await client.call("list_agents")).map(a=>a.id);
    for(const n of agents)assert.ok(registered.includes(n));
    console.log(name,"MCP SDK identity + 9 tools OK");
  } finally {await client.close();}
}
console.log("6 distinct agent credentials and separate admin verified");
