import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './helpers.mjs';
const {dashboardPath,dashboardTab,legacyDashboardPath}=await load('dashboard-routes');
test('every dashboard tab has a canonical pathname',()=>{
 for(const [tab,path] of Object.entries({overview:'/',markets:'/markets',news:'/news',calendar:'/calendar',alerts:'/alerts'})){
  assert.equal(dashboardPath(tab),path);
  assert.equal(dashboardTab(path),tab);
  assert.equal(dashboardTab(path+'/'),tab);
 }
});
test('legacy root bookmarks migrate to canonical paths',()=>{
 for(const tab of ['overview','markets','news','calendar','alerts'])assert.equal(legacyDashboardPath('/','#'+tab),dashboardPath(tab));
});
test('unrecognized hashes and section anchors on other pages are not redirected',()=>{
 for(const hash of ['', '#signals','#__proto__','#javascript:alert(1)','#%2Fadmin'])assert.equal(legacyDashboardPath('/',hash),null);
 assert.equal(legacyDashboardPath('/strategies','#markets'),null);
 assert.equal(legacyDashboardPath('/markets','#news'),null);
});
