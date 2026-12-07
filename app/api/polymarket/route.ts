import {NextResponse} from 'next/server';
import {fetchPredictionMarkets} from '../../../lib/polymarket-provider';
export const dynamic='force-dynamic';

/** Public prediction markets are context, never an executable trade signal. */
export async function GET(){
 try{
  const markets=await fetchPredictionMarkets(100);
  const macro=/federal reserve|fed rate|interest rate|inflation|\\bcpi\\b|consumer price|nonfarm|non-farm|jobs report|unemployment|\\bfomc\\b|recession|treasury|gold price/i;
  const relevant=markets.filter(m=>macro.test(m.question));
  return NextResponse.json({
   markets:relevant,scanned:markets.length,updatedAt:new Date().toISOString(),
   source:'Polymarket public Gamma API',
   coverage:'Sample of up to 100 active markets; absence does not imply no relevant market exists.',
   signal:'WAIT',
   note:'Prediction-market outcome probabilities are not probabilities of gold price direction. No BUY/SELL signal is inferred.'
  },{headers:{'Cache-Control':'public, s-maxage=60, stale-while-revalidate=120'}});
 }catch(error){
  return NextResponse.json({markets:[],error:error instanceof Error?error.message:'Feed unavailable',source:'Polymarket public Gamma API',signal:'WAIT'},{status:503});
 }
}
