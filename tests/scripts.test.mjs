import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {SCRIPTS}=await load('scripts/catalog');

test('scripts: every strategy has a Pine v6 script and an Indie v5 script, both non-trivial',()=>{
 assert.ok(SCRIPTS.length>=8);
 for(const s of SCRIPTS){
  assert.ok(s.pine.startsWith('//@version=6'),`${s.id} pine header`);
  assert.ok(s.indie.startsWith('# indie:lang_version = 5'),`${s.id} indie header`);
  assert.ok(s.pine.split('\n').length>40&&s.indie.split('\n').length>25,s.id);
  assert.match(s.pine,/indicator\(/);assert.match(s.indie,/@indicator\(/);
 }
 assert.equal(new Set(SCRIPTS.map(s=>s.id)).size,SCRIPTS.length);
});
test('scripts: never place orders, always say analysis-only and label the cost as an assumption',()=>{
 for(const s of SCRIPTS){
  for(const code of [s.pine,s.indie]){
   assert.match(code,/never places orders/i,s.id);
   assert.doesNotMatch(code,/strategy\.(entry|order|close|exit)|place_order|\.submit\(/,`${s.id} must not trade`);
  }
  if(!/W1/.test(s.id.toUpperCase().replace('-','')))assert.match(s.pine,/NOT the live Exness spread/i,s.id);
 }
});
test('scripts: Pine uses completed candles only (barstate.isconfirmed) and previous-bar higher-timeframe values',()=>{
 for(const s of SCRIPTS){
  if(s.id==='mp-w1-04'){assert.match(s.pine,/barstate\.isconfirmed/);continue;}
  assert.match(s.pine,/barstate\.isconfirmed/,s.id);
  if(/request\.security/.test(s.pine)&&!/"D"/.test(s.pine))assert.match(s.pine,/\[1\]/,s.id);
 }
});
test('scripts: Indie decorators and returned values are matched one-to-one (the documented rule)',()=>{
 for(const s of SCRIPTS){
  const code=s.indie,plots=(code.match(/^@plot\.(line|marker|columns|histogram)\(/gm)??[]).length;
  const ret=code.split('\n').filter(l=>/^\s+return /.test(l)).pop()??'';
  // count top-level comma separated values in the final return, ignoring commas inside brackets
  let depth=0,n=1;for(const ch of ret.replace(/^\s+return /,'')){if('([{'.includes(ch))depth++;else if(')]}'.includes(ch))depth--;else if(ch===','&&depth===0)n++;}
  const isSecCtx=ret.includes('adx[1]')&&!ret.includes('plot.');
  if(isSecCtx)continue;
  assert.equal(n,plots,`${s.id}: ${plots} plot decorators but ${n} returned values`);
 }
});
test('scripts: brackets and parentheses are balanced in every Pine and Indie source',()=>{
 const bal=(code)=>{let a=0,b=0,c=0;for(const ch of code.replace(/"[^"\n]*"|'[^'\n]*'/g,'').replace(/\/\/.*$|#.*$/gm,'')){if(ch==='(')a++;if(ch===')')a--;if(ch==='[')b++;if(ch===']')b--;if(ch==='{')c++;if(ch==='}')c--;if(a<0||b<0||c<0)return false;}return a===0&&b===0&&c===0;};
 for(const s of SCRIPTS){assert.ok(bal(s.pine),`${s.id} pine`);assert.ok(bal(s.indie),`${s.id} indie`);}
});
test('scripts: Indie has no chained comparisons or unsupported shapes; Pine has no tab characters',()=>{
 for(const s of SCRIPTS){
  assert.doesNotMatch(s.indie,/\b[\w\]\[\.]+\s*[<>]=?\s*[\w\]\[\.]+\s*[<>]=?\s*[\w\]\[\.]+\s*(?:$|:)/m,`${s.id} chained comparison`);
  assert.doesNotMatch(s.indie,/marker_style\.(TRIANGLE|ARROW)/);
  assert.ok(!s.pine.includes('\t'),`${s.id} tabs`);
 }
});
