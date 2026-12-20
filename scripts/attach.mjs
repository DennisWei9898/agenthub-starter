// Associate a fresh local checkout with the user's existing workers.dev install.
import {existsSync} from "node:fs";
const {stdin,stderr}=process;
import {api,writePrivate} from "./common.mjs";

async function readHidden(){
  if(!stdin.isTTY)throw Error("Run in an interactive terminal. Never put credentials in arguments.");
  stderr.write("Paste the ADMIN_TOKEN you set in Cloudflare, then press Return (hidden): ");
  let value="";
  const initial=Boolean(stdin.isRaw);
  stdin.setRawMode(true);
  try{
    for await(const chunk of stdin.iterator({destroyOnReturn:false})){
      for(const c of chunk.toString("utf8")){
        if(c==="\r"||c==="\n")return value;
        if(c==="\x03"||c==="\x04")throw Error("Cancelled");
        if(c==="\x7F"||c==="\b"){value=value.slice(0,-1);continue;}
        if(!/[a-zA-Z0-9._~-]/.test(c)||value.length>=256)throw Error("Expected a URL-safe token of 32 to 256 characters.");
        value+=c;
      }
    }
    throw Error("Input ended unexpectedly");
  }finally{
    stdin.setRawMode(initial);
    stdin.pause();
    stderr.write("\n");
  }
}
const file=".agenthub-local.json";
const url=(process.argv[2]||"").replace(/\/$/,"");
if(existsSync(file))throw Error("This checkout already has local settings. Nothing changed.");
const match=/^https:\/\/([a-z0-9-]+)\.[a-z0-9-]+\.workers\.dev$/.exec(url);
if(!match||process.argv.length!==3)throw Error("Usage: npm run attach -- https://your-worker.your-account.workers.dev");
const health=await fetch(url+"/health",{redirect:"error",signal:AbortSignal.timeout(12000)});
const info=await health.json();
if(!health.ok||info.service!=="agenthub"||info.configured!==true)throw Error("Check the deployed Worker and its ADMIN_TOKEN in Cloudflare.");
stderr.write("Verify this is your own Worker before entering the secret: "+url+"\n");
const token=await readHidden();
if(token.length<32)throw Error("Use a strong secret of 32 to 256 characters.");
const who=await api(url,token,"whoami").catch(()=>null);
if(who?.id!=="admin"||who.admin!==true)throw Error("Could not verify admin. No settings saved.");
writePrivate(file,{name:match[1],url,token});
console.log("AgentHub ready. Register only new agents. Do not rerun setup.");
