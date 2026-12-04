import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {feedHealth}=await load('feed-health');
const healthy={status:'healthy',ok:true};
test('15 healthy of 16 active yields 93.8 percent',()=>{assert.equal(feedHealth([...Array(15).fill(healthy),{status:'offline',ok:false}],true).percent,93.8)});
test('disabled and missing key excluded; stale counted unhealthy',()=>{assert.equal(feedHealth([healthy,{status:'healthy',ok:true,stale:true},{status:'disabled',ok:false},{status:'needs-key',ok:false}],true).percent,50)});
test('unavailable and no active sources yield null; all down yields zero',()=>{assert.equal(feedHealth([healthy],false).percent,null);assert.equal(feedHealth([],true).percent,null);assert.equal(feedHealth([{status:'offline',ok:false}],true).percent,0)});
