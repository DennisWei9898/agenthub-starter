// Video seeking for players that require byte-range responses.
// The only binding is this site's public asset directory.
export function byteRange(value,size){
  const match=/^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if(!match||(!match[1]&&!match[2]))return null;
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
  const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
  return start<=end&&start>=0&&start<size?{start,end}:null;
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname!=="/agenthub-quickstart.mp4"||!["GET","HEAD"].includes(request.method))return env.ASSETS.fetch(request);
    const asset=await env.ASSETS.fetch(new Request(url,{method:request.method}));
    if(asset.status!==200)return asset;
    const headers=new Headers(asset.headers);
    headers.set("Accept-Ranges","bytes");
    const range=request.headers.get("Range");
    const ifRange=request.headers.get("If-Range");
    if(!range||request.method==="HEAD"||(ifRange&&ifRange!==headers.get("ETag")))
      return new Response(asset.body,{status:200,headers});
    // A single small, fixed MP4. Do not use a caller-supplied file path.
    const bytes=await asset.arrayBuffer();
    const size=bytes.byteLength, parts=byteRange(range,size);
    headers.delete("Content-Encoding");
    if(!parts){
      headers.set("Content-Range","bytes */"+size);
      headers.set("Content-Length","0");
      return new Response(null,{status:416,headers});
    }
    const {start,end}=parts;
    headers.set("Content-Range","bytes "+start+"-"+end+"/"+size);
    headers.set("Content-Length",String(end-start+1));
    return new Response(bytes.slice(start,end+1),{status:206,headers});
  }
};
