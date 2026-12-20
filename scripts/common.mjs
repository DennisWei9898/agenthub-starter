import fs from "node:fs";

export function readPrivate(file){return JSON.parse(fs.readFileSync(file,"utf8"));}
export function writePrivate(file,value){
  fs.writeFileSync(file,JSON.stringify(value,null,2)+"\n",{mode:0o600,flag:"wx"});
}
export async function api(url,token,action,params={}){
  const base=new URL(url);
  if(base.protocol!=="https:" && !(base.protocol==="http:"&&["localhost","127.0.0.1"].includes(base.hostname))) throw new Error("HTTPS required");
  const r=await fetch(new URL("/api",base),{method:"POST",redirect:"error",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action,params}),signal:AbortSignal.timeout(20000)});
  const data=await r.json();
  if(!r.ok||!data.ok)throw new Error(data.error||"HTTP "+r.status);
  return data.result;
}

// Claude Code uses USER to find the signed-in macOS account. Do not copy the
// entire parent environment into either CLI just to make login discovery work.
export function clientEnvironment(extra=[],source=process.env){
  const keys=["PATH","HOME","USER","USERPROFILE","TMPDIR","TMP","TEMP","SYSTEMROOT","COMSPEC","LANG","LC_ALL",...extra];
  return Object.fromEntries(keys.filter(k=>source[k]!==undefined).map(k=>[k,source[k]]));
}
