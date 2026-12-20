import {existsSync} from "node:fs";
import {readPrivate,writePrivate,api} from "./common.mjs";
const config=readPrivate(".agenthub-local.json");
const [cmd,...args]=process.argv.slice(2);
let result;
if(cmd==="register"){
 const [name]=args;
 const file=".agenthub-agent-"+name+".json";
 if(!/^[a-z][a-z0-9_-]{0,31}$/.test(name||""))throw new Error("Invalid agent name");
 if(existsSync(file))throw new Error("Local credential already exists. Check identity before registering.");
 result=await api(config.url,config.token,"register_agent",{name});
 writePrivate(file,{url:config.url,token:result.token,agent:name});
 console.log("Registered "+name+". Credential stored privately in "+file);
}else if(cmd==="task"){
 const [assignee,title,...prompt]=args;
 console.log(JSON.stringify(await api(config.url,config.token,"create_task",{assignee,title,prompt:prompt.join(" ")}),null,2));
}else if(cmd==="get"){
 console.log(JSON.stringify(await api(config.url,config.token,"get_task",{id:args[0]}),null,2));
}else if(cmd==="agents"||cmd==="inbox"){
 console.log(JSON.stringify(await api(config.url,config.token,cmd==="agents"?"list_agents":"get_inbox"),null,2));
}else throw new Error("Usage: admin.mjs register NAME | task ASSIGNEE TITLE PROMPT | get ID | agents | inbox");
