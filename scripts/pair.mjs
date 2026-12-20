import {api,readPrivate} from "./common.mjs";
const [agent,reference]=process.argv.slice(2);
if (!["dots","gemini"].includes(agent)||!(reference==="--revoke"||/^[0-9a-f]{24}$/.test(reference)))
  throw new Error("Usage: node scripts/pair.mjs dots|gemini <pairing reference or --revoke>");
const {url,token}=readPrivate(".agenthub-local.json");
const result=await api(url,token,reference==="--revoke"?"revoke_oauth":"pair_oauth",{agent,reference});
console.log(result.paired ? "Paired "+agent+" for "+result.host+". Finish in the original browser." : "Revoked OAuth access for "+agent);
