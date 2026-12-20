// Exercise the official CLIs' MCP discovery without using any model.
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync,mkdirSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {readPrivate} from "../scripts/common.mjs";
const gemini=resolve(".agenthub-tools/gemini/node_modules/.bin/gemini");
for (const name of ["claude","gemini"]) {
  const {token,url}=readPrivate(".agenthub-agent-"+name+".json");
  const cwd=mkdtempSync(join(tmpdir(),"agenthub-discovery-"));
  const key="AGENTHUB_"+name.toUpperCase()+"_BEARER";
  mkdirSync(join(cwd,"isolated"));
  const env={PATH:process.env.PATH,HOME:cwd,TMPDIR:tmpdir(),LANG:"en_US.UTF-8",CLAUDE_CONFIG_DIR:join(cwd,".claude"),[key]:token};
  const headers={Authorization:"Bearer ${"+key+"}"};
  const run=(args,input)=>spawnSync(name==="claude"?"claude":gemini,args,{encoding:"utf8",cwd:join(cwd,"isolated"),env,input,timeout:45000});
  try{
    if(name==="claude"){
      const added=run(["mcp","add-json","--scope","user","agenthub","-"],JSON.stringify({type:"http",url:url+"/mcp",headers}));
      if(added.status!==0)throw new Error("isolated client setup failed");
    } else {
      mkdirSync(join(cwd,".gemini"));
      writeFileSync(join(cwd,".gemini","settings.json"),JSON.stringify({security:{folderTrust:{enabled:true}},mcpServers:{agenthub:{httpUrl:url+"/mcp",headers}}}),{mode:0o600});
    }
    if(name==="gemini"){
      writeFileSync(join(cwd,".gemini","trustedFolders.json"),JSON.stringify({[join(cwd,"isolated")]:"TRUST_FOLDER"}),{mode:0o600});
    }
    const r=run(["mcp","list"]);
    const summary=(r.stdout+"\n"+r.stderr).replaceAll(token,"[hidden]").replace(/Bearer\s+[^"\s]+/gi,"[hidden]").split("\n").filter(x=>/agenthub|[0-9]+ tools|error|authentication|connect|no mcp/i.test(x)).join("\n");
    console.log(name,r.status,summary.slice(0,420));
    if(!/\bconnected\b/i.test(summary)||/not connected|disconnected|failed to connect/i.test(summary))process.exitCode=1;
  } finally {rmSync(cwd,{force:true,recursive:true});}
}
