import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {store,type Store} from '../storage';
import {SCRIPT_IDS} from './meta';

/**
 * Paid access to the chart scripts. There is NO payment processor here: the customer pays the admin by whatever method the admin
 * names, and the admin confirms by hand. An order is approved only when the admin states that payment was received, and the
 * server then releases exactly the scripts that were granted, to whoever holds the order ID and its private access code.
 * Only a hash of the access code is stored; the code itself is shown to the customer once.
 */
export const PRICE_USD=(()=>{const n=Number(process.env.SCRIPT_PRICE_USD);return Number.isFinite(n)&&n>0&&n<=1000?n:10;})();
export const MAX_ITEMS=SCRIPT_IDS.length,MAX_ORDERS=1000,MAX_PENDING=300;
export const DEFAULT_PAYMENT_INSTRUCTIONS='The admin will contact you with payment details after you send your request.';

export type OrderStatus='pending'|'approved'|'rejected'|'revoked';
export type Order={
 id:string;createdAt:string;updatedAt:string;name:string;contact:string;note:string;
 items:string[];/** scripts the admin has released (subset of items) */granted:string[];
 priceUsd:number;amountUsd:number;codeHash:string;status:OrderStatus;paid:boolean;paidAt:string|null;paymentRef:string;
 /** a short message the customer can see (e.g. why a request was declined) */adminNote:string;decidedAt:string|null;
};
/** What a customer may see about their own order. No contact details, no hash. */
export type PublicOrder=Pick<Order,'id'|'status'|'items'|'granted'|'priceUsd'|'amountUsd'|'paid'|'createdAt'|'adminNote'>;
export type Created={order:Order;/** formatted, shown to the customer once */code:string};

const COLLECTION='script-orders',SETTINGS='script-settings';
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols, no 0/O/1/I: a byte & 31 is uniform
const rand=(n:number)=>{const b=randomBytes(n);let s='';for(let i=0;i<n;i++)s+=ALPHABET[b[i]&31];return s;};
export const newOrderId=()=>'SO-'+rand(8);
export const ORDER_ID=/^SO-[A-Z2-9]{8}$/;
export const newCode=()=>rand(16);
export const formatCode=(c:string)=>c.match(/.{1,4}/g)!.join('-');
export const normCode=(s:unknown)=>String(s??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
export const hashCode=(id:string,code:string)=>createHash('sha256').update(id+':'+normCode(code)).digest('hex');
const sameHash=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
export const amountFor=(n:number)=>+(n*PRICE_USD).toFixed(2);

const clean=(v:unknown,max:number)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
const EMAIL=/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/,PHONE=/^\+?[\d\s\-()]{7,20}$/,HANDLE=/^@[\w.]{3,40}$/;
export function validateRequest(b:unknown):{name:string;contact:string;note:string;items:string[]}{
 const o=(b&&typeof b==='object'?b:{}) as Record<string,unknown>;
 const name=clean(o.name,80),contact=clean(o.contact,120),note=clean(o.note,500);
 if(name.length<2)throw Error('Enter your name.');
 if(!(EMAIL.test(contact)||PHONE.test(contact)||HANDLE.test(contact)))throw Error('Enter a contact the admin can reach you on: an email address, a phone / WhatsApp number, or an @handle.');
 if(!Array.isArray(o.items)||!o.items.length)throw Error('Choose at least one script.');
 const items=[...new Set(o.items.map(String))];
 if(items.length>MAX_ITEMS||items.some(i=>!SCRIPT_IDS.includes(i)))throw Error('Unknown script in the request.');
 return {name,contact,note,items};
}

export async function createOrder(body:unknown,st:Store=store(),now=new Date()):Promise<Created>{
 const v=validateRequest(body),id=newOrderId(),code=newCode(),iso=now.toISOString();
 const order:Order={id,createdAt:iso,updatedAt:iso,...v,granted:[],priceUsd:PRICE_USD,amountUsd:amountFor(v.items.length),codeHash:hashCode(id,code),status:'pending',paid:false,paidAt:null,paymentRef:'',adminNote:'',decidedAt:null};
 await st.update<Order[]>(COLLECTION,[],list=>{
  if(list.length>=MAX_ORDERS)throw Error('Requests are temporarily closed. Please contact the admin directly.');
  if(list.filter(o=>o.status==='pending').length>=MAX_PENDING)throw Error('Too many open requests right now. Please try again later.');
  return [order,...list];
 });
 return {order,code:formatCode(code)};
}

export const publicView=(o:Order):PublicOrder=>({id:o.id,status:o.status,items:o.items,granted:o.granted,priceUsd:o.priceUsd,amountUsd:o.amountUsd,paid:o.paid,createdAt:o.createdAt,adminNote:o.adminNote});

/** Returns the order only when the ID exists AND the code matches. A wrong ID costs the same hash work, so timing does not reveal which IDs exist. */
export async function findOrder(id:unknown,code:unknown,st:Store=store()):Promise<Order|null>{
 const i=typeof id==='string'?id.trim().toUpperCase():'';
 const list=ORDER_ID.test(i)?await st.read<Order[]>(COLLECTION,[]):[];
 const o=list.find(x=>x.id===i);
 const ok=sameHash(hashCode(o?.id??'SO-00000000',String(code)),o?.codeHash??'0'.repeat(64));
 return o&&ok?o:null;
}
/** The one rule that releases a script: approved, paid, and that script was granted on this order. */
export const mayCopy=(o:Order,scriptId:string)=>o.status==='approved'&&o.paid&&o.granted.includes(scriptId);

export type Decision={action:'approve'|'reject'|'revoke'|'reset-code';paymentReceived?:boolean;paymentRef?:string;adminNote?:string;grant?:string[]};
export async function decide(id:string,d:Decision,st:Store=store(),now=new Date()):Promise<{order:Order;code?:string}>{
 let issued:string|undefined,result!:Order;
 await st.update<Order[]>(COLLECTION,[],list=>{
  const o=list.find(x=>x.id===id);if(!o)throw Error('Order not found');
  const iso=now.toISOString();
  if(d.action==='approve'){
   if(d.paymentReceived!==true)throw Error('Confirm that payment was received before approving.');
   const grant=d.grant?.length?[...new Set(d.grant)]:o.items;
   if(grant.some(g=>!o.items.includes(g)))throw Error('You can only release scripts that were requested.');
   o.status='approved';o.paid=true;o.paidAt=iso;o.granted=grant;o.amountUsd=amountFor(grant.length);o.paymentRef=clean(d.paymentRef,120);
  }else if(d.action==='reject'){o.status='rejected';o.granted=[];}
  else if(d.action==='revoke'){o.status='revoked';o.granted=[];}
  else if(d.action==='reset-code'){const c=newCode();o.codeHash=hashCode(o.id,c);issued=formatCode(c);}
  else throw Error('Unknown action');
  if(d.action!=='reset-code'){o.decidedAt=iso;if(d.adminNote!==undefined)o.adminNote=clean(d.adminNote,300);}
  o.updatedAt=iso;result=structuredClone(o);return list;
 });
 return {order:result,code:issued};
}

export const listOrders=async(st:Store=store())=>(await st.read<Order[]>(COLLECTION,[])).map(({codeHash:_h,...o})=>o);

export type Settings={paymentInstructions:string};
export const loadSettings=(st:Store=store())=>st.read<Settings>(SETTINGS,{paymentInstructions:DEFAULT_PAYMENT_INSTRUCTIONS});
export async function saveSettings(b:unknown,st:Store=store()):Promise<Settings>{
 const text=typeof b==='object'&&b?String((b as Record<string,unknown>).paymentInstructions??''):'';
 const t=text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').trim().slice(0,1500);
 const v:Settings={paymentInstructions:t||DEFAULT_PAYMENT_INSTRUCTIONS};await st.write(SETTINGS,v);return v;
}
