import {getExnessBars} from '../../exness/market';
import {reasonOf} from '../../exness/market';
import {buildReading,type Candle} from '../technical-rating';
import {cached} from '../cache';
import {TIMEFRAMES,unavailableReading,unavailableResult,withFreshStatus,type Provider,type ProviderResult,type Reading,type Tf} from './types';

/**
 * Exness USTEC (CFD) reference rating, calculated with the TradingView methodology from the account's own candles. This is the broker
 * price the bot trades on, shown beside the external sources; it is never counted as an external source and its prices are never replaced
 * by futures or cash-index prices.
 */
const META={id:'exness' as const,label:'Exness USTEC (CFD, calculated)',external:false,market:'Exness USTEC CFD (broker)' as const};
const TTL:Record<Tf,number>={M1:15_000,M5:30_000,M15:60_000,M30:90_000,H1:120_000,H4:300_000,D1:900_000};
const toCandles=(bars:{timestamp:number;open:number;high:number;low:number;close:number;closed:boolean}[]):Candle[]=>bars.filter(b=>b.closed).map(b=>({t:b.timestamp,o:b.open,h:b.high,l:b.low,c:b.close,v:null}));

export const exnessProvider:Provider={
 ...META,
 async fetch(now=Date.now()):Promise<ProviderResult>{
  const readings={} as Record<Tf,Reading>;let instrument:string|null=null,anyOk=false,firstError='';
  let daily:Candle[]|null=null;
  try{const d=await getExnessBars('USTEC','D1');instrument=d.instrument;daily=toCandles(d.bars);}catch(e){firstError=reasonOf(e);}
  await Promise.all(TIMEFRAMES.map(async tf=>{
   try{
    const r=await cached(`exness-rating:${tf}`,TTL[tf],async()=>{
     const b=await getExnessBars('USTEC',tf);instrument=b.instrument;
     return buildReading({provider:'exness',instrument:b.instrument,timeframe:tf,candles:toCandles(b.bars),daily,now:Date.now()});
    },{now});
    readings[tf]=withFreshStatus(r.value,now);if(r.value.rating!=='UNAVAILABLE')anyOk=true;
   }catch(e){const why=reasonOf(e)||'unavailable';firstError||=why;readings[tf]=unavailableReading('exness',instrument??'USTEC',tf,'Exness candles unavailable: '+why,now);}
  }));
  return {provider:'exness',label:META.label,instrument,market:META.market,external:false,available:anyOk,reason:anyOk?undefined:firstError||'Exness unavailable',fetchedAt:now,readings};
 },
};
export const exnessUnavailable=(reason:string,now=Date.now())=>unavailableResult(META,reason,null,now);
