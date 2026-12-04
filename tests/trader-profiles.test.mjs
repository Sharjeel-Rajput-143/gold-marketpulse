import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {TRADER_PROFILES,profileLink}=await load('trader-profiles');
const {byId,isRunnable}=await load('strategies/registry');
test('profile links target existing runnable gold strategies and supported timeframe',()=>{
 for(const p of TRADER_PROFILES){const s=byId(p.strategyId);assert.ok(s,p.name);assert.ok(isRunnable(s));assert.ok(s.assets.includes('GOLD'));assert.ok(s.timeframes.includes(p.tf));assert.equal(new URL(profileLink(p),'https://example.test').searchParams.get('open'),p.strategyId);assert.equal(new URL(p.source).protocol,'https:');assert.ok(!p.portrait||p.portrait.credit&&p.portrait.licenseUrl);}
 assert.ok(TRADER_PROFILES.some(p=>p.region==='India'));assert.ok(TRADER_PROFILES.some(p=>p.region==='Worldwide'));
});
