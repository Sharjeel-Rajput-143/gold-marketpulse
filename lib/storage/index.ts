import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import path from 'node:path';

/**
 * Storage abstraction. Everything in the app talks to this interface, so the JSON implementation can later be swapped
 * for PostgreSQL / MongoDB / Supabase without touching callers.
 *
 *  - 'local-json': reads and atomically writes data/<name>.json (single process, local development only).
 *  - 'memory'    : reads the deployed seed file, keeps writes in memory only. Used on Vercel, where the filesystem is not
 *                  persistent. Runtime changes are lost on cold start and are NOT shared between instances.
 */
export interface Store{
 readonly mode:'local-json'|'memory';
 read<T>(name:string,fallback:T):Promise<T>;
 write<T>(name:string,value:T):Promise<void>;
 /** Serialized read-modify-write: concurrent updates to the same collection never interleave. */
 update<T>(name:string,fallback:T,fn:(current:T)=>T|Promise<T>):Promise<T>;
}

const NAME=/^[a-z0-9-]{1,40}$/;
export const capped=<T>(items:T[],max:number)=>items.length>max?items.slice(0,max):items;

class JsonStore implements Store{
 readonly mode:'local-json'|'memory';
 private overlay=new Map<string,unknown>();
 private locks=new Map<string,Promise<unknown>>();
 constructor(private dir:string,persist:boolean){this.mode=persist?'local-json':'memory';}
 private file(name:string){if(!NAME.test(name))throw Error('Invalid collection name');return path.join(this.dir,name+'.json');}
 async read<T>(name:string,fallback:T):Promise<T>{
  if(this.overlay.has(name))return structuredClone(this.overlay.get(name) as T);
  try{const v=JSON.parse(await readFile(this.file(name),'utf8')) as T;this.overlay.set(name,v);return structuredClone(v);}
  catch{return structuredClone(fallback);}
 }
 async write<T>(name:string,value:T):Promise<void>{
  const f=this.file(name);
  this.overlay.set(name,structuredClone(value));
  if(this.mode==='local-json'){
   await mkdir(this.dir,{recursive:true});
   const tmp=`${f}.${process.pid}.tmp`;
   await writeFile(tmp,JSON.stringify(value,null,2));
   await rename(tmp,f); // atomic replace: readers never see a half-written file
  }
 }
 update<T>(name:string,fallback:T,fn:(current:T)=>T|Promise<T>):Promise<T>{
  const prev=this.locks.get(name)??Promise.resolve();
  const run=prev.catch(()=>{}).then(async()=>{const next=await fn(await this.read(name,fallback));await this.write(name,next);return next;});
  this.locks.set(name,run);
  return run;
 }
}

// Kept on globalThis: Next.js can bundle each API route separately, and every copy of this module must share one store (and one overlay).
const G=globalThis as unknown as {__mpStore?:Store};
export function store():Store{
 // Persist only when explicitly enabled locally and not on Vercel.
 return G.__mpStore??=new JsonStore(path.join(process.cwd(),'data'),process.env.LOCAL_JSON_WRITE==='true'&&!process.env.VERCEL);
}
export function createStore(dir:string,persist:boolean):Store{return new JsonStore(dir,persist);}
