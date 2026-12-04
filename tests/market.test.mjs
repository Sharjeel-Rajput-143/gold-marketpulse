import {test} from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {TIMEFRAMES}=await load('market');
test('signals cover every chart timeframe, shortest to longest',()=>assert.deepEqual(TIMEFRAMES,['1m','2m','5m','15m','30m','1h','4h','1d']));
