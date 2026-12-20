import test from "node:test";
import {clientEnvironment} from "../scripts/common.mjs";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:http";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("single-run worker exits and does not pass Hub or other provider secrets to a mock CLI",
  {skip:process.platform==="win32",timeout:12000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"agenthub-runner-test-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,"codex"),'#!/bin/sh\ncat >/dev/null\nif [ -n "$HUB_TOKEN$ANTHROPIC_API_KEY$ADMIN_TOKEN" ]; then exit 8; fi\nprintf "51"\n',{mode:0o700});
  const actions=[];
  let report;
  const server=createServer(async(req,res)=>{
    let body="";
    for await(const chunk of req)body+=chunk;
    const {action,params}=JSON.parse(body);
    actions.push(action);
    if(action==="finish_task")report=params;
    const result=action==="whoami"?{id:"codex",admin:false}:action==="claim_task"?
      {id:"example",lease_id:"test-lease",prompt:"17*3"}:{};
    res.end(JSON.stringify({ok:true,result}));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>server.close());
  const env={PATH:dir+":/usr/bin:/bin",HUB_TOKEN:"fake",ADMIN_TOKEN:"fake",ANTHROPIC_API_KEY:"fake",HUB_URL:"http://127.0.0.1:"+server.address().port};
  const proc=spawn(process.execPath,["scripts/runner.mjs","codex","codex","--once"],{env,stdio:"ignore",timeout:8000});
  const [code]=await once(proc,"close");
  assert.equal(code,0);
  assert.deepEqual(actions,["whoami","claim_task","finish_task"]);
  assert.deepEqual(report,{id:"example",lease_id:"test-lease",status:"completed",result:"51"});
});

test("scoped clients retain the login user without inheriting other credentials",()=>{
  const parent={USER:"example-user",HOME:"/home/example-user",PATH:"/bin",TERM:"test",
    OPENAI_API_KEY:"mock-openai",ANTHROPIC_API_KEY:"mock-claude",HUB_TOKEN:"mock-hub",
    ADMIN_TOKEN:"mock-admin",AGENTHUB_DOTS_BEARER:"mock-dots"};
  const base={USER:parent.USER,HOME:parent.HOME,PATH:parent.PATH};
  assert.deepEqual(clientEnvironment(["TERM"],parent),{...base,TERM:"test"});
  assert.deepEqual(clientEnvironment(["ANTHROPIC_API_KEY"],parent),{...base,ANTHROPIC_API_KEY:"mock-claude"});
  assert.deepEqual(clientEnvironment(["OPENAI_API_KEY"],parent),{...base,OPENAI_API_KEY:"mock-openai"});
});

import {executeText} from "../scripts/isolated.mjs";
test("automatic execution uses stdin only, applies tool limits, isolates credentials and bounds replies",
  {skip:process.platform==="win32",timeout:14000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"agenthub-exec-test-"));
  const before=process.env;
  t.after(()=>{process.env=before;rmSync(dir,{recursive:true,force:true});});
  process.env={...before,PATH:dir+":/usr/bin:/bin",OPENAI_API_KEY:"dummy",ANTHROPIC_API_KEY:"dummy",
    ADMIN_TOKEN:"dummy",HUB_TOKEN:"dummy",AGENTHUB_CODEX_BEARER:"dummy",AGENTHUB_CLAUDE_BEARER:"dummy"};
  const fake=(name,body)=>writeFileSync(join(dir,name),"#!/bin/sh\n"+body+"\n",{mode:0o700});
  const guard=`if [ -n "$OPENAI_API_KEY$ANTHROPIC_API_KEY$HUB_TOKEN$ADMIN_TOKEN$AGENTHUB_CODEX_BEARER$AGENTHUB_CLAUDE_BEARER" ]; then exit 8; fi
case "$*" in *stdin-probe*) exit 9;; esac
case "$PWD" in */agenthub-job-*) ;; *) exit 10;; esac
grep -q stdin-probe || exit 11
`;
  fake("claude",guard+'case "$*" in *"--tools  --strict-mcp-config"*"--permission-mode dontAsk"*) echo OK;; *) exit 12;; esac');
  fake("codex",guard+'case "$*" in *"--disable shell_tool"*"--sandbox read-only"*) echo OK;; *) exit 13;; esac');
  for(const name of ["codex","claude"])assert.deepEqual(await executeText(name,"stdin-probe"),{status:"completed",result:"OK"});
  fake("claude","echo private-error >&2; echo unexpected; exit 1");
  const result=await executeText("claude","fail");
  assert.equal(result.status,"failed");
  assert.doesNotMatch(result.result,/private-error|unexpected/);
  fake("claude","printf '%017000d' 1");
  assert.match((await executeText("claude","long")).result,/exceeded/);
  fake("claude","exec sleep 10");
  assert.match((await executeText("claude","halt",()=>true)).result,/stopped/);
  assert.equal((await executeText("unknown","test")).status,"failed");
  assert.equal((await executeText("codex","x".repeat(16001))).status,"failed");
});
