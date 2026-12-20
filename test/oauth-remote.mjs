// Read-only check of the public discovery chain. No credentials are requested.
import assert from "node:assert/strict";
import {readPrivate} from "../scripts/common.mjs";
const {url}=readPrivate(".agenthub-local.json");
const api=url+"/mcp";
const request=path=>fetch(path,{redirect:"error",signal:AbortSignal.timeout(15000)});
const unauth=await request(api);
assert.equal(unauth.status,401);
const metadataURL=unauth.headers.get("www-authenticate")?.match(/resource_metadata="([^"]+)"/)?.[1];
assert.equal(metadataURL,url+"/.well-known/oauth-protected-resource/mcp");
console.log("/mcp unauthenticated -> 401 + discovery challenge");
for (const path of [metadataURL,url+"/.well-known/oauth-protected-resource"]){
  const r=await request(path);
  assert.equal(r.status,200);
  const metadata=await r.json();
  assert.equal(metadata.resource,api);
  assert.deepEqual(metadata.authorization_servers,[url]);
  console.log(new URL(path).pathname,"200 OK");
}
for (const suffix of ["","/mcp"]) {
  const r=await request(url+"/.well-known/oauth-authorization-server"+suffix);
  assert.equal(r.status,200);
  const m=await r.json();
  assert.equal(m.issuer,url);
  assert.equal(m.authorization_endpoint,url+"/authorize");
  assert.equal(m.registration_endpoint,url+"/oauth/register");
  assert.equal(m.token_endpoint,url+"/oauth/token");
  assert.ok(m.response_types_supported.includes("code"));
  assert.deepEqual(m.code_challenge_methods_supported,["S256"]);
  console.log(new URL(r.url).pathname,"200 OK, S256, registration, consent and token endpoints advertised");
}
