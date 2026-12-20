// Optional worker for a user's already-installed CLI. Only claims explicitly assigned tasks.
// Default read-only review/text mode. No automatic shell permission escalation.
import {executeText} from "./isolated.mjs";
import {readPrivate,api} from "./common.mjs";
const [agent,driver,mode]=process.argv.slice(2);
if((mode!==undefined && mode!=="--once")||!/^[a-z][a-z0-9_-]{0,31}$/.test(agent||"")||!["codex","claude"].includes(driver))throw new Error("Usage: npm run worker -- AGENT_NAME codex|claude [--once]");
const config=process.env.HUB_URL&&process.env.HUB_TOKEN?{url:process.env.HUB_URL,token:process.env.HUB_TOKEN}:readPrivate(".agenthub-agent-"+agent+".json");
const ident=await api(config.url,config.token,"whoami");
if(ident.id!==agent||ident.admin)throw new Error("Agent identity mismatch");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let stopped=false;
process.on("SIGINT",()=>{stopped=true;});process.on("SIGTERM",()=>{stopped=true;});
console.log("Polling as "+agent+" (read-only; Ctrl-C to stop).");
for(let count=0;count<20&&!stopped;){
 try{
  const task=await api(config.url,config.token,"claim_task");
  if(!task){if(mode==="--once")break;await sleep(10000);continue;}
  count++;
  console.log("Claimed "+task.id);
  const result=await executeText(driver,task.prompt,()=>stopped,true);
  await api(config.url,config.token,"finish_task",{id:task.id,lease_id:task.lease_id,...result});
  console.log("Finished "+task.id+" ("+result.status+")");
  if(mode==="--once"){if(result.status!=="completed")process.exitCode=1;break;}
 }catch(e){console.error("Worker error: "+e.message);if(mode==="--once"){process.exitCode=1;break;}await sleep(10000);}
}
