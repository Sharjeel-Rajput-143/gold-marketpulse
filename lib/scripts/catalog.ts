import {PINE_M101,PINE_M103,PINE_M301,PINE_M303,PINE_M304} from './pine-a';
import {PINE_W102,PINE_W103,PINE_W104} from './pine-b';
import {INDIE_M101,INDIE_M103,INDIE_M301,INDIE_M303,INDIE_M304} from './indie-a';
import {INDIE_W102,INDIE_W103,INDIE_W104} from './indie-b';
import {SCRIPT_META,type ScriptMeta} from './meta';

export type ScriptEntry=ScriptMeta&{pine:string;indie:string};
const CODE:Record<string,{pine:string;indie:string}>={
 'mp-m1-01':{pine:PINE_M101,indie:INDIE_M101},
 'mp-m1-03':{pine:PINE_M103,indie:INDIE_M103},
 'mp-m3-01':{pine:PINE_M301,indie:INDIE_M301},
 'mp-m3-03':{pine:PINE_M303,indie:INDIE_M303},
 'mp-m3-04':{pine:PINE_M304,indie:INDIE_M304},
 'mp-w1-02':{pine:PINE_W102,indie:INDIE_W102},
 'mp-w1-03':{pine:PINE_W103,indie:INDIE_W103},
 'mp-w1-04':{pine:PINE_W104,indie:INDIE_W104},
};
/**
 * Chart-ready scripts for the MarketPulse strategies (SERVER ONLY: never import this from a client component; use meta.ts there).
 * Each one follows the strategy's rules on the site but is a SEPARATE implementation: it has no news-window filter, no paper-trading
 * record and no consensus. None has been compiled or run on TradingView or the Exness Terminal by the project authors, so they are
 * offered as starting points.
 */
export const SCRIPTS:ScriptEntry[]=SCRIPT_META.map(m=>({...m,...CODE[m.id]}));
