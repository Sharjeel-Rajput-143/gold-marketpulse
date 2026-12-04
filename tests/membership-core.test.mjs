import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {activeUntil,checkoutUrl,paidOrder,orderId}=await load('membership-core');
const id='0123456789abcdef0123456789abcdef',merchant='123456789',p={status:'PAID',merchantTradeNo:id,merchantId:merchant,currency:'USDT',totalFee:'4.99000000',prepayId:'123456',transactionId:'789123'};
test('membership expiry is strictly enforced',()=>{assert.equal(activeUntil('2026-12-04T10:00:00Z',Date.parse('2026-12-04T10:00:00Z')),false);assert.equal(activeUntil(null),false);assert.equal(activeUntil('2026-12-05T10:00:00Z',Date.parse('2026-12-04T10:00:00Z')),true)});
test('checkout allowlist rejects lookalikes and redirects',()=>{assert.ok(checkoutUrl('https://pay.binance.com/checkout/test'));for(const url of ['http://pay.binance.com/','https://pay.binance.com.evil.example/','https://evil.example/?pay.binance.com','https://abc@pay.binance.com/'])assert.equal(checkoutUrl(url),null);assert.ok(orderId(id));});
test('only exact paid order, currency, amount, merchant and prepay can grant access',()=>{assert.deepEqual(paidOrder(p,id,merchant,'123456'),{transaction:'789123',prepay:'123456'});for(const changes of [{status:'PENDING'},{merchantTradeNo:'other'},{merchantId:'999'},{currency:'BTC'},{totalFee:4.98},{transactionId:''},{prepayId:'wrong'}])assert.equal(paidOrder({...p,...changes},id,merchant,'123456'),null);});
