// Run after Cloudflare login. Generates a unique Worker name and a private admin key.
import fs from "node:fs";
import {randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {writePrivate,api} from "./common.mjs";
const file=".agenthub-local.json";
if(fs.existsSync(file)){console.error("Setup already started. See README recovery steps; do not overwrite credentials.");process.exit(1);}
const name="agenthub-"+randomBytes(5).toString("hex"), token=randomBytes(32).toString("hex");
const wrangler = "node_modules/wrangler/bin/wrangler.js";
function run(args,input){
 const result=spawnSync(process.execPath,[wrangler,...args],{input,encoding:"utf8",stdio:["pipe","pipe","pipe"],timeout:180000});
 if(result.error||result.status!==0) throw new Error("Wrangler failed ("+args[0]+"). Check Wrangler login and deployment permissions.");
 return result.stdout;
}
writePrivate(file,{name,token,url:null});
try{
 const deployed=run(["deploy","--name",name]);
 const url=deployed.match(/https:\/\/[a-z0-9.-]+\.workers\.dev\b/i)?.[0];
 if(!url || !url.startsWith("https://"+name+".")) throw new Error("Deployment URL not found; inspect Cloudflare dashboard for "+name);
 fs.writeFileSync(file,JSON.stringify({name,token,url},null,2)+"\n",{mode:0o600});
 run(["secret","put","ADMIN_TOKEN","--name",name],token+"\n");
 let verified=false;
 for(let i=0;i<6;i++) {
   try{const who=await api(url,token,"whoami");if(who.admin){verified=true;break;}}catch{ /* The secret may still be propagating. */ }
   await new Promise(r=>setTimeout(r,3000));
 }
 if(!verified) throw new Error("Worker deployed but authentication not verified; see README.");
 console.log("AgentHub ready: "+url+"\nMCP URL: "+url+"/mcp\nPrivate credentials saved to "+file+" (do not share or commit).");
}catch(e){console.error(e.message+"\nSaved setup metadata in "+file+". Do not delete or rerun blindly. Check your Cloudflare dashboard and follow recovery instructions.");process.exitCode=1;}
