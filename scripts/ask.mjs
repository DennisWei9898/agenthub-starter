// Direct dispatch for a trusted local user. Never ask a model to retype the payload.
import {api,readPrivate} from "./common.mjs";
import {setTimeout as sleep} from "node:timers/promises";
import {readFileSync,statSync} from "node:fs";
const [target,...args]=process.argv.slice(2);
const detached=args[0]==="--no-wait";
if(detached)args.shift();
const query=args[0]==="--get";
const prompt=args[0]==="--stdin"?readFileSync(0,"utf8"):args.join(" ");
if(!["claude","codex"].includes(target)||!prompt.trim()||prompt.length>16000||
   (query&&(!/^[a-f0-9-]{36}$/.test(args[1]||"")||args.length!==2||detached)))
  throw Error('Usage: npm run ask -- claude|codex [--no-wait] "question" or --stdin or --get TASK_ID');
const from=target==="claude"?"codex":"claude";
const file=".agenthub-agent-"+from+".json";
if(process.platform!=="win32" && statSync(file).mode&0o077)throw Error("Check credential permissions");
const {agent,url,token}=readPrivate(file);
if(agent!==from||!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url))throw Error("Invalid AgentHub settings");
const identity=await api(url,token,"whoami");
if(identity.id!==from||identity.admin)throw Error("Unexpected sender");
const task=query?{id:args[1]}:await api(url,token,"create_task",{assignee:target,title:"Ask "+target+" "+new Date().toISOString(),prompt});
if(!query){
  if(task.prompt!==prompt||task.creator!==from||task.assignee!==target)throw Error("Check submitted task "+task.id+" before resending");
  console.log(from+" → "+target+"  "+task.id+"  pending");
}
if(!detached){
  const end=Date.now()+12*60*1000;
  const later="npm run ask -- "+target+" --get "+task.id;
  for(;;){
    if(!query)await sleep(3000);
    let t;
    try{t=await api(url,token,"get_task",{id:task.id});}
    catch{console.error("Check the existing task with "+later);process.exitCode=2;break;}
    if(t.id!==task.id||t.assignee!==target||t.creator!==from)throw Error("Task does not match this sender and recipient");
    if(["completed","failed"].includes(t.status)){
      console.log(t.status,t.result.replace(/[^\P{Cc}\n\t]/gu,""));
      if(t.status==="failed")process.exitCode=1;
      break;
    }
    if(query||Date.now()>end){
      console.log(t.status+" · "+later);
      if(!query)process.exitCode=2;
      break;
    }
  }
}
