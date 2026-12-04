import {requireMember} from '../../../../lib/membership';
import {SCRIPT_META} from '../../../../lib/scripts/meta';
import {PRICE_USD,loadSettings} from '../../../../lib/scripts/orders';
import {store} from '../../../../lib/storage';
import {publicLimit} from '../../../../lib/security/guard';
export const runtime='nodejs';
/** Public: script names and summaries (never the code), the price and the admin's payment instructions. */
export async function GET(req:Request){
 const membership=await requireMember(req);if(membership)return membership;
 const limited=publicLimit(req);if(limited)return limited;
 const s=await loadSettings();
 return Response.json({priceUsd:PRICE_USD,scripts:SCRIPT_META,paymentInstructions:s.paymentInstructions,persistent:store().mode==='local-json'},{headers:{'Cache-Control':'no-store'}});
}
