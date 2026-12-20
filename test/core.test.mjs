import test from "node:test";
import assert from "node:assert/strict";
import {authenticate,operate} from "../src/core.js";
class Mem {
  constructor(){this.m=new Map();}
  async get(k){return this.m.get(k);}
  async put(k,v){this.m.set(k,structuredClone(v));}
  async delete(k){this.m.delete(k);}
  async list({prefix,limit,reverse}){let x=[...this.m].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a.localeCompare(b));if(reverse)x.reverse();return new Map(x.slice(0,limit));}
}
test("auth, direct messages, assignment, claim, finish, access control and rotate",async()=>{
 const s=new Mem(),secret="a".repeat(64);
 const admin=await authenticate(s,secret,secret);
 await assert.rejects(()=>authenticate(s,"bad",secret),{status:401});
 await assert.rejects(()=>authenticate(s,secret,""),{status:503});
 const a=await operate(s,admin,"register_agent",{name:"codex"});
 const b=await operate(s,admin,"register_agent",{name:"claude"});
 const c=await operate(s,admin,"register_agent",{name:"muse"});
 const aa=await authenticate(s,a.token,secret), bb=await authenticate(s,b.token,secret),cc=await authenticate(s,c.token,secret);
 await assert.rejects(()=>operate(s,aa,"register_agent",{name:"fake"}),{status:403});
 await operate(s,aa,"send_message",{to:"claude",body:"review me"});
 assert.equal((await operate(s,bb,"get_inbox"))[0].body,"review me");
 assert.equal((await operate(s,cc,"get_inbox")).length,0);
 const t=await operate(s,aa,"create_task",{assignee:"claude",title:"check",prompt:"Review"});
 assert.equal(await operate(s,cc,"claim_task"),null);
 await assert.rejects(()=>operate(s,cc,"get_task",{id:t.id}),{status:403});
 const claim=await operate(s,bb,"claim_task");
 assert.equal(claim.id,t.id);
 assert.equal(await operate(s,bb,"claim_task"),null);
 await assert.rejects(()=>operate(s,aa,"finish_task",{id:t.id,status:"completed",lease_id:claim.lease_id,result:"bad"}),{status:403});
 await assert.rejects(()=>operate(s,bb,"finish_task",{id:t.id,status:"completed",lease_id:"wrong",result:"bad"}),{status:409});
 await operate(s,bb,"finish_task",{id:t.id,status:"completed",lease_id:claim.lease_id,result:"OK"});
 assert.equal((await operate(s,aa,"get_task",{id:t.id})).result,"OK");
 const rotated=await operate(s,admin,"rotate_agent_token",{name:"codex"});
 await assert.rejects(()=>authenticate(s,a.token,secret),{status:401});
 assert.equal((await authenticate(s,rotated.token,secret)).id,"codex");
});

test("a lease expires at the exact deadline and cannot be reused", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const s = new Mem(), a = {id:"codex",admin:false}, b = {id:"claude",admin:false};
  await operate(s, {id:"admin",admin:true}, "register_agent", {name:b.id});
  const {id} = await operate(s,a,"create_task",{assignee:b.id,title:"test",prompt:"test"});
  const first = await operate(s,b,"claim_task");
  const finish = lease_id => operate(s,b,"finish_task",{id,lease_id,status:"completed",result:"done"});
  assert.equal(first.lease_until, now + 20*60*1000);
  assert.equal("lease_id" in await operate(s,a,"get_task",{id}), false);
  assert.equal("lease_id" in (await operate(s,b,"list_tasks"))[0], false);
  now = first.lease_until;
  await assert.rejects(() => finish(first.lease_id), {status:409});
  const next = await operate(s,b,"claim_task");
  assert.equal(next.attempts,2);
  assert.notEqual(first.lease_id,next.lease_id);
  await assert.rejects(() => finish(first.lease_id), {status:409});
  now = next.lease_until + 1;
  const last = await operate(s,b,"claim_task");
  assert.equal(last.attempts,3);
  now = last.lease_until;
  assert.equal(await operate(s,b,"claim_task"),null);
  const failed = await operate(s,a,"get_task",{id});
  assert.equal(failed.status,"failed");
  assert.equal("lease_until" in failed,false);
  assert.equal(s.m.has("claimkey:"+id),false);
  await assert.rejects(() => finish(last.lease_id), {status:409});
});

test("recipient names and private fields stay within the workspace schema", async () => {
  const s = new Mem(), admin = {id:"admin",admin:true};
  await operate(s,admin,"register_agent",{name:"bee"});
  await assert.rejects(()=>operate(s,admin,"register_agent",{name:"bee"}),{status:409});
  await assert.rejects(()=>operate(s,admin,"register_agent",{name:"admin"}),{status:400});
  await assert.rejects(()=>operate(s,admin,"send_message",{to:"bee:foo",body:"x"}),{status:400});
  assert.deepEqual(Object.keys((await operate(s,admin,"list_agents"))[0]).sort(),["created_at","id"]);
  await assert.rejects(()=>operate(s,admin,"send_message",{to:"bee",body:"A".repeat(16001)}),{status:400});
  await assert.rejects(()=>operate(s,admin,"claim_task"),{status:403});
});

test("automatic pickup only leases the peer, never executes messages or other creators, and notifies once",async()=>{
  const s=new Mem(), admin={id:"admin",admin:true};
  const codex={id:"codex"}, claude={id:"claude"}, muse={id:"muse"};
  for(const name of ["codex","claude","muse"])await operate(s,admin,"register_agent",{name});
  const create=actor=>operate(s,actor,"create_task",{assignee:"claude",title:"test",prompt:"test"});
  const manual=await create(muse);
  await operate(s,codex,"send_message",{to:"claude",body:"just a message"});
  assert.equal(await operate(s,claude,"claim_peer_task"),null);
  await assert.rejects(operate(s,muse,"claim_peer_task"),{status:403});
  const task=await create(codex);
  const claimed=await operate(s,claude,"claim_peer_task");
  assert.equal(claimed.id,task.id);
  assert.equal(claimed.automatic,true);
  assert.equal(await operate(s,claude,"claim_peer_task"),null);
  assert.equal((await operate(s,muse,"get_task",{id:manual.id})).status,"pending");
  const args={id:task.id,lease_id:claimed.lease_id,status:"completed",result:"test"};
  await operate(s,claude,"finish_task",args);
  await assert.rejects(operate(s,claude,"finish_task",args),{status:409});
  const inbox=await operate(s,codex,"get_inbox");
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].body,"AgentHub completed "+task.id);
  assert.equal((await operate(s,claude,"claim_task")).id,manual.id);
});

test("automatic daily limit leaves excess jobs queued until UTC rollover",async t=>{
  const s=new Mem(),a={id:"codex"},b={id:"claude"};
  let now=Date.UTC(2026,11,20);
  t.mock.method(Date,"now",()=>now);
  for(const name of ["codex","claude"])await operate(s,{admin:true},"register_agent",{name});
  for(let i=0;i<20;i++){
    await operate(s,b,"create_task",{assignee:a.id,title:"limit",prompt:"count"});
    const job=await operate(s,a,"claim_peer_task");
    await operate(s,a,"finish_task",{id:job.id,status:"completed",result:"ok",lease_id:job.lease_id});
  }
  const extra=await operate(s,b,"create_task",{assignee:a.id,title:"later",prompt:"count"});
  await assert.rejects(operate(s,a,"claim_peer_task"),{status:429});
  assert.equal((await operate(s,b,"get_task",{id:extra.id})).status,"pending");
  now+=86400000;
  assert.equal((await operate(s,a,"claim_peer_task")).id,extra.id);
});

test("exhausted auto leases notify the creator once; a manual reclaim is marked manual",async t=>{
  const s=new Mem(),a={id:"codex"},b={id:"claude"};
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  for(const name of ["codex","claude"])await operate(s,{admin:true},"register_agent",{name});
  const queue=()=>operate(s,a,"create_task",{assignee:b.id,title:"expire",prompt:"expire"});
  const first=await queue();
  for(let i=0;i<3;i++){
    const lease=await operate(s,b,"claim_peer_task");
    now=lease.lease_until;
  }
  assert.equal(await operate(s,b,"claim_peer_task"),null);
  assert.equal(await operate(s,b,"claim_peer_task"),null);
  const inbox=await operate(s,a,"get_inbox");
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].body,"AgentHub failed "+first.id);
  const second=await queue();
  now=(await operate(s,b,"claim_peer_task")).lease_until;
  const manual=await operate(s,b,"claim_task");
  assert.equal(manual.automatic,false);
  assert.equal(manual.claimed_at,new Date(now).toISOString());
  await operate(s,b,"finish_task",{id:second.id,lease_id:manual.lease_id,status:"completed",result:"done"});
  assert.equal((await operate(s,a,"get_inbox")).length,1);
});
