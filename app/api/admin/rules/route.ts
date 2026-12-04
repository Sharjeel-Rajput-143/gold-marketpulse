import {compileRules,type RuleConfig} from '../../../../lib/analysis';
import {store} from '../../../../lib/storage';
import {requireAdmin,jsonBody,fail,noStore} from '../../../../lib/security/guard';
import {log,invalidateSnapshot} from '../../../../lib/sync';
export const runtime='nodejs';
export async function GET(req:Request){const d=requireAdmin(req);if(d)return d;return Response.json(await store().read<RuleConfig[]>('analysis-rules',[]),{headers:noStore});}
/** Replaces the rule set. Every rule must compile and pass the safety checks, otherwise nothing is saved. Re-run "reprocess" to apply to stored news. */
export async function PUT(req:Request){
 const d=requireAdmin(req);if(d)return d;
 try{
  const rules=await jsonBody(req) as RuleConfig[];
  if(!Array.isArray(rules)||rules.length>200)throw Error('Expected an array of at most 200 rules');
  const ok=compileRules(rules);
  if(ok.length!==rules.length)throw Error(`${rules.length-ok.length} rule(s) are invalid or unsafe (pattern too long/nested quantifier, weight 0–5, effects −3…3)`);
  await store().write('analysis-rules',rules);invalidateSnapshot();await log('info','admin',`analysis rules saved (${rules.length})`);
  return Response.json({ok:true,count:rules.length},{headers:noStore});
 }catch(e){return fail(e);}
}
