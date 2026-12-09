import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {positionPnl,totalPnl,pnlTone,fmtPnl}=await load('nq-pnl');
const buy=(o,l=0.1)=>({side:'BUY',lots:l,openPrice:o}),sell=(o,l=0.1)=>({side:'SELL',lots:l,openPrice:o});
test('BUY profits when the bid is above the open price, loses below',()=>{
 assert.equal(positionPnl(buy(26500),26600,26600.9),10);
 assert.equal(positionPnl(buy(26500),26450,26450.9),-5);
});
test('SELL profits when the ask is below the open price, loses above',()=>{
 assert.equal(positionPnl(sell(26600),26500,26500.9),9.91);
 assert.equal(positionPnl(sell(26600),26700,26700.9),-10.09);
});
test('same market move gives opposite colours for BUY and SELL',()=>{
 assert.equal(pnlTone(positionPnl(buy(26500),26550,26550.5)),'profit');
 assert.equal(pnlTone(positionPnl(sell(26500),26550,26550.5)),'loss');
});
test('no quote or no open price gives null, never zero',()=>{
 assert.equal(positionPnl(buy(26500),null,null),null);
 assert.equal(positionPnl({side:'SELL',lots:0.1,openPrice:null},1,1),null);
});
test('total uses equity - balance when only USTEC is open, estimate otherwise',()=>{
 const ps=[sell(26600),sell(26600)];
 assert.deepEqual(totalPnl(ps,26500,26500.9,{balance:100,equity:120.62,otherInstrumentPositions:0}),{value:20.62,basis:'account'});
 const t=totalPnl(ps,26500,26500.9,{balance:100,equity:120.62,otherInstrumentPositions:2});
 assert.deepEqual(t,{value:19.82,basis:'estimate'});
 assert.equal(totalPnl([],26500,26500,undefined),null);
 assert.equal(totalPnl(ps,null,null,{balance:1,equity:1,otherInstrumentPositions:1}),null);
});
test('format carries a sign and arrow, not only colour',()=>{
 assert.equal(fmtPnl(20.62),'▲ +20.62');assert.equal(fmtPnl(-3.1),'▼ −3.10');assert.equal(fmtPnl(null),'—');
});
