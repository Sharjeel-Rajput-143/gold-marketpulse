import {NextResponse} from 'next/server';
import {fetchPredictionMarkets} from '../../../lib/polymarket-provider';
export const dynamic='force-dynamic';
export async function GET(){
 try{
  const markets=await fetchPredictionMarkets(100);
  const macro=/federal reserve|fed rate|interest rate|inflation|cpi|consumer price|nonfarm|non-farm|jobs report|unemployment|fomc|recession|treasury|gold price/i;
  const relevant=markets.filter(m=>macro.test(m.question));
  return NextResponse.json({markets:relevant,scanned:markets.length,updatedAt:new Date().toISOString(),source:'Polymarket public Gamma API',note:'Market probabilities are expectations, not gold trading signals.'},{headers:{'Cache-Control':'public, s-maxage=60, stale-while-revalidate=120'}});
 }catch(error){return NextResponse.json({markets:[],error:error instanceof Error?error.message:'Feed unavailable',source:'Polymarket public Gamma API'},{status:503});}
}
