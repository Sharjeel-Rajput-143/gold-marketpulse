import {assertSafeUrl} from './security/url';
import type {SourceConfig,SourceType} from './types';

const ID=/^[a-z0-9-]{2,40}$/;
const MIN_INTERVAL:Record<SourceType,number>={'news-rss':60,'news-gdelt':300,price:30,calendar:600};
const clean=(s:unknown,max:number)=>typeof s==='string'?s.replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,max):'';

/**
 * Validates an admin-supplied source. Built-in sources can only change enabled / interval / priority, so a stored URL can
 * never be pointed at a different parser's target. New sources are limited to RSS/Atom and GDELT, and must pass the SSRF check.
 */
export async function validateSource(body:unknown,existing?:SourceConfig):Promise<SourceConfig>{
 const o=(body&&typeof body==='object'?body:{}) as Record<string,unknown>;
 const base:SourceConfig|undefined=existing;
 const type=(base?.type??o.type) as SourceType;
 if(!base&&type!=='news-rss'&&type!=='news-gdelt')throw Error('Only news-rss and news-gdelt sources can be added');
 const id=base?.id??clean(o.id,40);if(!ID.test(id))throw Error('id must be 2–40 chars: a-z, 0-9, hyphen');
 const intervalSec=Math.round(Number(o.intervalSec??base?.intervalSec));
 if(!Number.isFinite(intervalSec)||intervalSec<MIN_INTERVAL[type]||intervalSec>86400)throw Error(`intervalSec must be ${MIN_INTERVAL[type]}–86400 for ${type}`);
 const priority=Math.round(Number(o.priority??base?.priority??5));
 if(!Number.isFinite(priority)||priority<1||priority>99)throw Error('priority must be 1–99');
 const enabled=typeof o.enabled==='boolean'?o.enabled:base?.enabled??true;
 if(base?.builtin)return {...base,enabled,intervalSec,priority};
 const url=String(o.url??'');await assertSafeUrl(url);
 const name=clean(o.name,60);if(!name)throw Error('name is required');
 const asset=(['BTC','GOLD','BOTH'] as const).find(a=>a===o.asset);if(!asset)throw Error('asset must be BTC, GOLD or BOTH');
 return {id,name,type,url,asset,enabled,intervalSec,priority,official:false,builtin:false,note:clean(o.note,200)||undefined};
}
