import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {api,readPrivate} from "../scripts/common.mjs";
const {url,token}=readPrivate(".agenthub-agent-gemini.json");
const {id,admin}=await api(url,token,"whoami");
if(id!=="gemini"||admin)throw Error("Identity mismatch");
const cwd=mkdtempSync(join(tmpdir(),"agenthub-gemini-"));
try{
  const dir=join(cwd,".gemini");
  mkdirSync(dir);
  const marker="AH-GEM-"+crypto.randomUUID().slice(0,8);
  const settings={mcpServers:{agenthub:{httpUrl:url+"/mcp",headers:{Authorization:"Bearer ${AGENTHUB_GEMINI_BEARER}"},includeTools:["whoami","send_message"]}},tools:{core:[]}};
  writeFileSync(join(dir,"settings.json"),JSON.stringify(settings),{mode:0o600});
  const cli=resolve(".agenthub-tools/gemini/node_modules/.bin/gemini");
  const env={HOME:process.env.HOME,PATH:process.env.PATH,LANG:process.env.LANG,TMPDIR:tmpdir(),AGENTHUB_GEMINI_BEARER:token};
  const prompt="Only use the agenthub MCP server. Call whoami, only if gemini send_message to codex with body exactly "+marker+". Do not use other tools. Return verified ID and sent or error. No secrets.";
  const r=spawnSync(cli,["--skip-trust","--allowed-mcp-server-names","agenthub","--allowed-tools","mcp__agenthub__whoami,mcp__agenthub__send_message","-p",prompt],{cwd,env,encoding:"utf8",timeout:90000});
  const {url:dest,token:receiver}=readPrivate(".agenthub-agent-codex.json");
  const received=(await api(dest,receiver,"get_inbox")).find(m=>m.from==="gemini"&&m.body===marker);
  const reason=(r.stderr+" "+r.stdout).match(/This client is no longer supported for Gemini Code Assist for individuals|Please set an Auth method|Login required|could not authenticate|sign in|authentication timed out|unauthorized|permission denied|rate limit|quota|not found/i);
  console.log("Gemini CLI",r.status,"received",!!received,received?.id||reason?.[0]||"no matching message");
  if(!received)process.exitCode=1;
}finally{rmSync(cwd,{recursive:true,force:true});}
