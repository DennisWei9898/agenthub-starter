// Storage-independent mailbox and task operations. The caller supplies transactional storage.
import { timingSafeEqual } from "node:crypto";
export const MAX_TEXT = 16000;
const MAX_ITEMS = 100;
const MAX_TASK_ATTEMPTS = 3;
const AUTO_LIMIT = 20; // executions per actor per UTC day, including retries
export function peer(id) {
  return id==="claude" ? "codex" : id==="codex" ? "claude" : null;
}
export class HubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, msg) => { throw new HubError(status, msg); };
const validName = n => typeof n === "string" && /^[a-z][a-z0-9_-]{0,31}$/.test(n);
function field(v, label, max = MAX_TEXT) {
  if (typeof v !== "string" || !v.trim() || v.length > max) fail(400, label + " must be nonempty and at most " + max + " characters");
  return v;
}
function name(v) { if (!validName(v) || v === "admin") fail(400, "Invalid agent name"); return v; }
export async function digest(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
}
function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,"0")).join("");
}
export async function authenticate(store, token, adminToken) {
  if (!adminToken || adminToken.length < 32) fail(503, "Set a strong ADMIN_TOKEN secret first");
  if (!token || token.length > 256) fail(401, "Bearer token required");
  const hash = await digest(token);
  const enc = new TextEncoder();
  if (timingSafeEqual(enc.encode(hash),enc.encode(await digest(adminToken)))) return { id:"admin", admin:true };
  const actor = await store.get("token:" + hash);
  if (!actor) fail(401, "Invalid token");
  return {id:actor,admin:false};
}
async function exists(s, n) {
  if (!validName(n)) fail(400,"Invalid recipient");
  if (n !== "admin" && !await s.get("agent:" + n)) fail(404,"Unknown agent: " + n);
}
async function list(s,prefix) {
  const m = await s.list({prefix,limit:MAX_ITEMS,reverse:true});
  return [...m.values()];
}
function taskKey(id) {
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) fail(400,"Invalid task ID");
  return "task:" + id;
}
// Only claim_task returns the short-lived capability used to finish work.
function visibleTask(task) {
  const copy = {...task};
  delete copy.lease_id;
  return copy;
}
function finishedTask(task,status,result,stamp) {
  const copy = visibleTask(task);
  delete copy.lease_until;
  return {...copy,status,result,updated_at:stamp};
}
async function saveTerminal(s,actor,updated) {
  await s.put(taskKey(updated.id),updated);
  if (updated.automatic && updated.creator===peer(actor.id)) {
    // Inbox notices never embed untrusted model output. Use get_task for the text.
    await operate(s,actor,"send_message",{to:updated.creator,body:"AgentHub "+updated.status+" "+updated.id});
  }
  await s.delete(await s.get("claimkey:"+updated.id));
  await s.delete("claimkey:"+updated.id);
  return updated;
}
/** @param {Record<string, unknown>} [p] */
export async function operate(s, actor, action, p={}) {
  if (!p || typeof p !== "object" || Array.isArray(p)) fail(400,"params must be an object");
  const now = Date.now(), stamp = new Date(now).toISOString();
  switch(action) {
    case "whoami": return actor;
    case "register_agent": {
      if (!actor.admin) fail(403,"Admin only");
      const id = name(p.name);
      if (await s.get("agent:"+id)) fail(409,"Agent already registered");
      const agents = await list(s,"agent:");
      if (agents.length >= 50) fail(409,"Workspace agent limit reached");
      const token = newToken(), hash = await digest(token);
      await s.put("agent:"+id,{id,created_at:stamp,hash});
      await s.put("token:"+hash,id);
      return {id,token,warning:"Save this token securely; it is shown only once."};
    }
    case "rotate_agent_token": {
      if (!actor.admin) fail(403,"Admin only");
      const id=name(p.name), record=await s.get("agent:"+id);
      if (!record) fail(404,"Unknown agent");
      const token=newToken(), hash=await digest(token);
      await s.delete("token:"+record.hash);
      await s.put("token:"+hash,id);
      await s.put("agent:"+id,{...record,hash});
      return {id,token};
    }
    case "list_agents": return (await list(s,"agent:")).map(({id,created_at})=>({id,created_at}));
    case "send_message": {
      const to=field(p.to,"to",32); await exists(s,to);
      const message={id:crypto.randomUUID(),from:actor.id,to,body:field(p.body,"body"),created_at:stamp};
      await s.put("message:"+to+":"+String(now).padStart(13,"0")+":"+message.id,message);
      return message;
    }
    case "get_inbox": return await list(s,"message:"+actor.id+":");
    case "create_task": {
      const to=field(p.assignee,"assignee",32); await exists(s,to);
      if (to==="admin") fail(400,"Assign tasks to a registered agent");
      if ((await list(s,"claim:"+to+":")).length >= MAX_ITEMS) fail(409,"Too many unfinished tasks for this agent");
      const id=crypto.randomUUID(), task={id,creator:actor.id,assignee:to,title:field(p.title,"title",160),
        prompt:field(p.prompt,"prompt"),status:"pending",attempts:0,created_at:stamp,updated_at:stamp};
      await s.put(taskKey(id),task);
      // Each agent has a bounded, indexed task listing, independent of other agents.
      const idx=String(now).padStart(13,"0")+":"+id;
      await s.put("taskindex:"+to+":"+idx,id);
      await s.put("claim:"+to+":"+idx,id);
      await s.put("claimkey:"+id,"claim:"+to+":"+idx);
      return task;
    }
    case "get_task": {
      const t=await s.get(taskKey(p.id)); if (!t) fail(404,"Task not found");
      if (!actor.admin && ![t.creator,t.assignee].includes(actor.id)) fail(403,"Task access denied");
      return visibleTask(t);
    }
    case "list_tasks": {
      const owner=actor.admin ? field(p.assignee,"assignee",32) : actor.id;
      if (actor.admin) await exists(s,owner);
      const ids=await list(s,"taskindex:"+owner+":");
      return Promise.all(ids.map(async id=>visibleTask(await s.get(taskKey(id)))));
    }
    case "claim_peer_task":
    case "claim_task": {
      // Filter atomically before leasing. Other agents can still assign manual work.
      const automatic=action==="claim_peer_task";
      const from=peer(actor.id);
      if(automatic && !from) fail(403,"Only Codex and Claude Code can run paired tasks");
      if (actor.admin) fail(403,"Admin cannot claim");
      const ids=(await list(s,"claim:"+actor.id+":")).reverse();
      for (const id of ids) {
        const t=await s.get(taskKey(id));
        if (!t || t.assignee!==actor.id || (automatic && t.creator!==from) || !(t.status==="pending" || (t.status==="running" && t.lease_until<=now))) continue;
        if (t.attempts>=MAX_TASK_ATTEMPTS) {
          await saveTerminal(s,actor,finishedTask(t,"failed","Maximum attempts reached",stamp));
          continue;
        }
        const claimed={...t,status:"running",attempts:t.attempts+1,lease_id:crypto.randomUUID(),
          lease_until:now+20*60*1000,updated_at:stamp,claimed_at:stamp,automatic};
        if (automatic) {
          const key="auto-budget:"+actor.id, day=stamp.slice(0,10);
          const budget=await s.get(key);
          const count=budget?.day===day ? budget.count : 0;
          if (count>=AUTO_LIMIT) fail(429,"Daily automatic task limit reached");
          await s.put(key,{day,count:count+1});
        }
        await s.put(taskKey(id),claimed); return claimed;
      }
      return null;
    }
    case "finish_task": {
      const t=await s.get(taskKey(p.id)); if(!t) fail(404,"Task not found");
      if(t.assignee!==actor.id || actor.admin) fail(403,"Only the assigned agent can finish");
      if(p.status!=="completed" && p.status!=="failed") fail(400,"Invalid final status");
      if(t.status!=="running" || t.lease_id!==p.lease_id || t.lease_until<=now) fail(409,"Task lease invalid or expired");
      const updated=finishedTask(t,p.status,field(p.result,"result"),stamp);
      return saveTerminal(s,actor,updated);
    }
    default: fail(400,"Unknown action");
  }
}
