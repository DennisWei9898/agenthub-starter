import {test} from "node:test";
import {strict as assert} from "node:assert";
import {mkdtempSync,rmSync,writeFileSync,existsSync,readFileSync,statSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
test("one-click onboarding masks input, requires admin, refuses redirects or overwritten settings",t=>{
  const cwd=mkdtempSync(join(tmpdir(),"attach-test-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const token="test-only-".repeat(6);
  const file=join(cwd,".agenthub-local.json");
  const harness=join(cwd,"harness.mjs");
  writeFileSync(harness,`
    import {stdin} from "node:process";
    Object.defineProperty(stdin,"isTTY",{value:true});
    stdin.setRawMode=()=>{};
    global.fetch=async(url,opts)=>{
      if(opts.redirect!=="error")throw Error("unsafe redirect");
      if(String(url).endsWith("/health"))return Response.json({service:"agenthub",configured:true});
      if(String(url)!=="https://my-hub.example.workers.dev/api"||opts.headers.Authorization!=="Bearer ${token}")throw Error("wrong request");
      return Response.json({ok:true,result:{id:"admin",admin:process.env.TEST_ADMIN==="yes"}});
    };
  `);
  function run(url,admin="yes"){
    const result=spawnSync(process.execPath,["--import",harness,resolve("scripts/attach.mjs"),url],
      {env:{TEST_ADMIN:admin},cwd,input:token+"\n",timeout:8000,encoding:"utf8"});
    assert.ok(!(result.stdout+result.stderr).includes(token));
    return result.status;
  }
  const url="https://my-hub.example.workers.dev";
  assert.notEqual(run(url+".invalid"),0);
  assert.notEqual(run(url,"no"),0);
  assert.ok(!existsSync(file));
  assert.equal(run(url),0);
  assert.deepEqual(JSON.parse(readFileSync(file,"utf8")),{name:"my-hub",url,token});
  if(process.platform!=="win32")assert.equal(statSync(file).mode&0o077,0);
  assert.notEqual(run(url),0);
});
