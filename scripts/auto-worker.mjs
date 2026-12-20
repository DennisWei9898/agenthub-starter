// One launchd invocation can only lease one queued task from the opposite role.
import {appendFileSync,writeFileSync,renameSync,statSync,existsSync} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
import {executeText} from "./isolated.mjs";
import {api,readPrivate} from "./common.mjs";
const id=process.argv[2];
if(!["codex","claude"].includes(id))throw Error("Unknown role");
process.umask(0o077);
const role=id==="codex"?"claude":"codex";
const status=id+".state.json",log=id+".events.jsonl";
let stopped=false;
process.on("SIGTERM",()=>{stopped=true;});
function record(phase,job=null){
  const event={at:new Date().toISOString(),actor:id,phase,...(job?{task:job.id,creator:job.creator,attempt:job.attempts}:{})};
  writeFileSync(status+".new",JSON.stringify(event)+"\n");
  renameSync(status+".new",status);
  if(phase!=="idle"){
    if(existsSync(log)&&statSync(log).size>1024*1024)renameSync(log,log+".old");
    appendFileSync(log,JSON.stringify(event)+"\n");
  }
}
async function work(){
  const file=".agenthub-agent-"+id+".json";
  if(statSync(file).mode&0o077)throw Error("credential mode");
  const {agent,url,token}=readPrivate(file);
  if(agent!==id||!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url))throw Error("identity");
  const call=(action,params={})=>api(url,token,action,params);
  const task=await call("claim_peer_task");
  if(!task)return record("idle");
  if(task.assignee!==id||task.creator!==role||!task.automatic||!task.lease_id||typeof task.prompt!=="string")throw Error("denied");
  record("running",task);
  const outcome=await executeText(id,task.prompt,()=>stopped);
  for(let attempt=0;attempt<4;attempt++){
    try{
      const receipt=await call("finish_task",{id:task.id,lease_id:task.lease_id,...outcome});
      if(receipt.status===outcome.status)return record(receipt.status,task);
    }catch{
      // Lost response after a successful commit: read back before retrying.
      const known=await call("get_task",{id:task.id}).catch(()=>null);
      if(known?.status===outcome.status&&known.attempts===task.attempts&&known.result===outcome.result)
        return record(known.status,task);
      if(known?.attempts>task.attempts||Date.now()>=task.lease_until)break;
      await sleep(1000*2**attempt);
    }
  }
  record("delivery_failed",task);
}
work().catch(e=>record(e.message==="Daily automatic task limit reached"?"daily_limit":"unavailable"));
