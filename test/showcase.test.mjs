import {test} from "node:test";
import {strict as assert} from "node:assert";
import site from "../showcase/serve.js";
test("public demo video supports full playback, seeking, suffix ranges and invalid requests",async()=>{
  const uri="https://public.example/agenthub-quickstart.mp4";
  const env={ASSETS:{fetch:r=>{
    assert.equal(r.url,uri);
    assert.equal(r.headers.get("Authorization"),null);
    return new Response("0123456789",{headers:{"Content-Type":"video/mp4","ETag":'"demo"'}});
  }}};
  const get=(headers={})=>site.fetch(new Request(uri,{headers:{Authorization:"unused",...headers}}),env);
  const full=await get();
  assert.equal(full.status,200);assert.equal(await full.text(),"0123456789");
  for(const [Range,expected,span] of [["bytes=2-5","2345","2-5"],["bytes=7-","789","7-9"],["bytes=-2","89","8-9"],["bytes=8-99","89","8-9"]]){
    const part=await get({Range});
    assert.equal(part.status,206);assert.equal(part.headers.get("Content-Range"),"bytes "+span+"/10");
    assert.equal(await part.text(),expected);
  }
  for(const Range of ["bytes=10-","bytes=3-2","bytes=-0","bytes=-","bytes=0-1,3-4"]){
    assert.equal((await get({Range})).status,416);
  }
  assert.equal((await get({Range:"bytes=0-1","If-Range":'"old"'})).status,200);
});
