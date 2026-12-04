import {createHmac,randomBytes} from 'node:crypto';
import {checkoutUrl,PRICE,CURRENCY,paidOrder} from './membership-core';
export function checkoutEnabled(){
 return process.env.MEMBERSHIP_MODE==='required'&&process.env.BINANCE_PAY_ENABLED==='true'&&!!(process.env.BINANCE_PAY_KEY&&process.env.BINANCE_PAY_SECRET&&process.env.BINANCE_PAY_MERCHANT_ID&&process.env.APP_ORIGIN&&process.env.BILLING_ALLOWED_COUNTRIES);
}
export function eligible(req:Request){
 // Use the Vercel edge's country only; no caller-supplied country or bypass when missing.
 const country=req.headers.get('x-vercel-ip-country')?.toUpperCase();
 const allowed=(process.env.BILLING_ALLOWED_COUNTRIES??'').split(',').map(s=>s.trim().toUpperCase()).filter(s=>/^[A-Z]{2}$/.test(s));
 return checkoutEnabled()&&process.env.VERCEL==='1'&&!!country&&allowed.includes(country);
}
async function pay(path:string,payload:object){
 if(!checkoutEnabled())throw Error('Checkout disabled');
 const body=JSON.stringify(payload),timestamp=String(Date.now()),nonce=randomBytes(16).toString('hex');
 const signature=createHmac('sha512',process.env.BINANCE_PAY_SECRET!).update(timestamp+'\n'+nonce+'\n'+body+'\n').digest('hex').toUpperCase();
 const r=await fetch('https://bpay.binanceapi.com/binancepay/openapi/'+path,{method:'POST',headers:{'Content-Type':'application/json','BinancePay-Timestamp':timestamp,'BinancePay-Nonce':nonce,'BinancePay-Certificate-SN':process.env.BINANCE_PAY_KEY!,'BinancePay-Signature':signature},body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
 const j=await r.json();
 if(!r.ok||j.status!=='SUCCESS'||j.code!=='000000'||!j.data)throw Error('Merchant request unavailable');
 return j.data as Record<string,unknown>;
}
export async function createCheckout(id:string){
 const origin=new URL(process.env.APP_ORIGIN!);
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/')throw Error('Invalid checkout origin');
 const url=origin.origin+'/account';
 const d=await pay('v3/order',{env:{terminalType:'WEB'},merchantTradeNo:id,orderAmount:PRICE,currency:CURRENCY,supportPayCurrency:CURRENCY,description:'SharkMarketPulse Pro 30 days',goodsDetails:[{goodsType:'02',goodsCategory:'Z000',referenceGoodsId:'SMPPRO30',goodsName:'SharkMarketPulse Pro',goodsDetail:'30 days market research access'}],returnUrl:url,cancelUrl:url});
 const link=checkoutUrl(d.checkoutUrl);
 if(!link||d.currency!==CURRENCY||Number(d.totalFee)!==PRICE||typeof d.prepayId!=='string'||!/^[A-Za-z0-9]{1,19}$/.test(d.prepayId))throw Error('Invalid checkout response');
 return {link,prepay:d.prepayId};
}
export async function verifyCheckout(id:string,prepay:string|null){
 const d=await pay('order/query',{merchantTradeNo:id});
 return paidOrder(d,id,process.env.BINANCE_PAY_MERCHANT_ID!,prepay);
}
