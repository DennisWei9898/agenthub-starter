import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export async function connect({url, token}, agent) {
  const client = new Client({name:"agenthub-test-"+agent,version:"1.0.0"});
  const transport = new StreamableHTTPClientTransport(new URL("/mcp",url),{
    requestInit: {headers: {Authorization:"Bearer "+token}, redirect:"error"}
  });
  try {
    await client.connect(transport);
    const {tools} = await client.listTools();
    assert.deepEqual(tools.map(t=>t.name).sort(),[
      "claim_task","create_task","finish_task","get_inbox","get_task","list_agents","list_tasks","send_message","whoami"
    ]);
    const call = async (name, args={})=>{
      const reply = await client.callTool({name,arguments:args});
      if(reply.isError)throw new Error("Tool rejected: "+name);
      return JSON.parse(reply.content[0].text);
    };
    assert.deepEqual(await call("whoami"),{id:agent,admin:false});
    return {call, close:()=>client.close()};
  } catch (e) {
    await client.close();
    throw e;
  }
}
