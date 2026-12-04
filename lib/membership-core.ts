export const PRICE=4.99, CURRENCY='USDT', DAYS=30;
export const activeUntil=(expiry:string|null|undefined,now=Date.now())=>!!expiry&&Number.isFinite(Date.parse(expiry))&&Date.parse(expiry)>now;
export const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
export const orderId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
export function checkoutUrl(value:unknown):string|null{
 if(typeof value!=='string')return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname==='pay.binance.com'?u.href:null;}catch{return null;}
}
export function paidOrder(raw:unknown,id:string,merchant:string,prepay:string|null){
 if(!raw||typeof raw!=='object')return null;
 const d=raw as Record<string,unknown>;
 const amount=typeof d.totalFee==='number'||typeof d.totalFee==='string'?String(d.totalFee):'';
 if(d.status!=='PAID'||d.merchantTradeNo!==id||String(d.merchantId)!==merchant||d.currency!==CURRENCY||!/^4\.990*$/.test(amount)||typeof d.prepayId!=='string'||!/^[A-Za-z0-9]{1,19}$/.test(d.prepayId)||prepay&&d.prepayId!==prepay||typeof d.transactionId!=='string'||!/^[A-Za-z0-9]{1,32}$/.test(d.transactionId))return null;
 return {transaction:d.transactionId,prepay:d.prepayId};
}
