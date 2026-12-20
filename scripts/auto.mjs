// Install two visible, per-user macOS LaunchAgents. No admin credential or
// secret is included in the plists, environment, arguments or job history.
import fs from "node:fs";
import {join,dirname,basename} from "node:path";
import {homedir,userInfo} from "node:os";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {api,readPrivate} from "./common.mjs";
if(process.platform!=="darwin")throw Error("Automatic login service requires macOS");
const action=process.argv[2];
if(!["install","status","stop"].includes(action))throw Error("Use install, status or stop");
process.umask(0o077);
const home=homedir(),domain="gui/"+process.getuid(),roles=["codex","claude"];
const lib=join(home,"Library"),where=join(lib,"LaunchAgents");
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const base=join(lib,"Application Support","AgentHub");
const label=role=>"dev.agenthub.autorun."+role;
const file=role=>join(where,label(role)+".plist");
const credential=id=>".agenthub-agent-"+id+".json";
const launch=(...args)=>spawnSync("/bin/launchctl",args,{encoding:"utf8"});
const loaded=id=>launch("print",domain+"/"+label(id)).status===0;
const readState=id=>{
  try{return readPrivate(join(base,id+".state.json"));}catch{return null;}
};
const write=(path,data)=>{
  const tmp=path+"."+process.pid+".tmp";
  fs.writeFileSync(tmp,data,{flag:"wx",mode:0o600});
  fs.renameSync(tmp,path);
};
function executable(name){
  const r=spawnSync("/usr/bin/which",[name],{encoding:"utf8"});
  if(r.status!==0||!r.stdout.startsWith("/"))throw Error("Missing "+name);
  return r.stdout.trim();
}
function plist(id,node,path){
  const obj={Label:label(id),ProgramArguments:[node,join(base,"auto-worker.mjs"),id],
    WorkingDirectory:base,RunAtLoad:true,StartInterval:15,ProcessType:"Background",
    EnvironmentVariables:{PATH:path,HOME:home,USER:userInfo().username,LANG:"en_US.UTF-8"},
    StandardOutPath:"/dev/null",StandardErrorPath:"/dev/null",ExitTimeOut:20};
  const r=spawnSync("/usr/bin/plutil",["-convert","xml1","-o","-","-"],{input:JSON.stringify(obj)});
  if(r.status!==0)throw Error("Could not build launchd file");
  return r.stdout;
}
function owned(id){
  const p=file(id);
  return fs.existsSync(p)&&!fs.lstatSync(p).isSymbolicLink()&&fs.readFileSync(p,"utf8").includes(join(base,"auto-worker.mjs"));
}
function stop(id){
  if(!owned(id))return;
  if(loaded(id)&&launch("bootout",domain+"/"+label(id)).status!==0)throw Error("Unable to stop "+id);
  fs.unlinkSync(file(id));
  const copy=join(base,credential(id));
  if(fs.existsSync(copy))fs.unlinkSync(copy);
}
if(action==="install"){
  const node=executable("node");
  const dirs=[dirname(node),...roles.map(r=>dirname(executable(r))),"/opt/homebrew/bin","/usr/local/bin","/usr/bin","/bin","/usr/sbin","/sbin"];
  const path=[...new Set(dirs.filter(p=>basename(p)!==".bin"))].join(":");
  const configs=[];
  for(const id of roles){
    if(fs.existsSync(file(id))||loaded(id))throw Error("Already installed. Check auto:status or run auto:stop before reinstalling.");
    const p=join(root,credential(id));
    if(fs.statSync(p).mode&0o077)throw Error("Private agent files must have mode 600");
    const {agent,url,token}=readPrivate(p);
    if(agent!==id||!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url))throw Error("Check local agent URL or ID");
    const who=await api(url,token,"whoami");
    if(who.admin||who.id!==id)throw Error("Unexpected agent identity");
    configs.push({agent,url,token});
  }
  if(configs[0].url!==configs[1].url||configs[0].token===configs[1].token)throw Error("Check private agent settings");
  for(const args of [["claude","auth","status","--json"],["codex","login","status"]]){
    const r=spawnSync(args[0],args.slice(1),{encoding:"utf8",env:{HOME:home,USER:userInfo().username,PATH:path}});
    if(r.status!==0||(args[0]==="claude"&&!JSON.parse(r.stdout).loggedIn))throw Error("First sign in to "+args[0]);
  }
  fs.mkdirSync(where,{recursive:true});
  fs.mkdirSync(base,{recursive:true,mode:0o700});
  const stat=fs.lstatSync(base);
  if(!stat.isDirectory()||stat.uid!==process.getuid()||stat.mode&0o077)throw Error("Unsafe installation folder");
  for(const f of ["common.mjs","isolated.mjs","auto-worker.mjs"])write(join(base,f),fs.readFileSync(join(root,"scripts",f)));
  try{
    for(const config of configs){
      const id=config.agent;
      write(file(id),plist(id,node,path));
      write(join(base,credential(id)),JSON.stringify(config));
      write(join(base,id+".state.json"),JSON.stringify({at:new Date().toISOString(),phase:"starting"}));
      if(launch("bootstrap",domain,file(id)).status!==0)throw Error("macOS could not load "+id+" service. Check Login Items.");
      console.log("Installed",label(id));
    }
  }catch(e){for(const id of roles)stop(id);throw e;}
  // A freshly loaded service has not necessarily completed its first poll yet.
  for(let i=0;i<50&&roles.some(id=>readState(id)?.phase==="starting");i++)await sleep(200);
  for(const id of roles){
    const phase=readState(id)?.phase;
    console.log(id,["running","idle","completed"].includes(phase)?"running":"check auto:status",phase==="running"?"processing":phase);
  }
}else if(action==="stop"){
  for(const id of roles)stop(id);
  console.log("Unloaded owned login jobs and removed their credential copies. Project credentials retained.");
}else{
  for(const id of roles){
    const s=readState(id),age=s?Math.round((Date.now()-Date.parse(s.at))/1000):null;
    const active=loaded(id)&&owned(id);
    const healthy=active&&s&&age<(s.phase==="running"?720:100)&&["idle","running","completed"].includes(s.phase);
    console.log(id,active?(healthy?"running":"check"):"stopped",active&&s?[s.phase==="running"?"processing":s.phase,age+"s",s.task||""].join(" "):"");
    if(!healthy)process.exitCode=1;
  }
}
