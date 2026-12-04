import ts from 'typescript';
import {existsSync,mkdirSync,readdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// One output folder per test process: `node --test` runs files in parallel, so a shared folder would race.
const out=path.join(root,'.test-build',String(process.pid));
process.on('exit',()=>{try{rmSync(out,{recursive:true,force:true});}catch{}});
let built;
function walk(dir){return readdirSync(dir).flatMap(f=>{const p=path.join(dir,f);return statSync(p).isDirectory()?walk(p):p.endsWith('.ts')?[p]:[];});}
/** Transpiles lib/**.ts to .test-build/*.mjs (rewriting relative imports) so tests can import real modules without a bundler. */
function build(){
 if(built)return built;
 rmSync(out,{recursive:true,force:true});
 for(const file of walk(path.join(root,'lib'))){
  const rel=path.relative(root,file);
  let js=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  js=js.replace(/(from\s+|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g,(m,pre,spec)=>{
   const abs=path.resolve(path.dirname(file),spec);
   const target=existsSync(abs+'.ts')?spec+'.mjs':existsSync(path.join(abs,'index.ts'))?spec+'/index.mjs':spec;
   return `${pre}'${target}'`;
  });
  const dest=path.join(out,rel.replace(/\.ts$/,'.mjs'));
  mkdirSync(path.dirname(dest),{recursive:true});writeFileSync(dest,js);
 }
 return built=true;
}
export async function load(name){build();return import(pathToFileURL(path.join(out,'lib',name+'.mjs')).href);}
export const fixture=name=>readFileSync(path.join(root,'tests/fixtures',name),'utf8');
export const rulesJson=()=>JSON.parse(readFileSync(path.join(root,'data/analysis-rules.json'),'utf8'));
