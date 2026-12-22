import test from 'node:test';
import assert from 'node:assert/strict';
import {totals,playerTotals,eligibleCorners,validateEvent,validateImport,parseTime} from '../public/domain.js';
import {parseRange} from '../server-utils.mjs';
const event=(id,type,time,extra={})=>({id,type,time,team:'home',player:'',assist:'',note:'',cornerId:null,...extra});
test('corner conversion counts linked corners, not all goals; team totals stay separate',()=>{
 const events=[event('c','corner',10),event('c2','corner',30),event('g','goal',15,{player:'Alex',assist:'Sam',cornerId:'c'}),event('g2','goal',50,{player:'Alex'}),event('a','goal',60,{team:'away'}),event('f','foul',70,{player:'Sam'})];
 assert.deepEqual(totals(events),{goals:2,assists:1,corners:2,fouls:1,converted:1,conversion:50});
 assert.equal(totals(events,'away').goals,1);assert.equal(totals([]).conversion,null);
 assert.deepEqual(playerTotals(events),[{name:'Alex',goals:2,assists:0,fouls:0},{name:'Sam',goals:0,assists:1,fouls:1}]);
});
test('goals can link only earlier unused same-team corners, including while editing',()=>{
 const events=[event('c','corner',10),event('late','corner',50),event('away','corner',5,{team:'away'}),event('g','goal',20,{cornerId:'c'})];
 assert.equal(eligibleCorners(events,event('new','goal',30)).length,0);
 assert.deepEqual(eligibleCorners(events,events[3]).map(c=>c.id),['c']);
 assert.match(validateEvent(event('x','goal',30,{cornerId:'away'}),events,100),/earlier/);
 assert.match(validateEvent(event('x','goal',101),events,100),/timestamp/);
 assert.match(validateEvent(event('x','goal',20,{player:'Alex',assist:'alex'}),events,100),/different/);
});
test('imports reject broken links, duplicate IDs, malformed players and out-of-range events',()=>{
 const c=event('c','corner',10),g=event('g','goal',20,{cornerId:'c'});
 assert.equal(validateImport({version:1,events:[c,g]},60),'');
 assert.ok(validateImport({version:1,events:[g]},60));
 assert.ok(validateImport({version:1,events:[c,c]},60));
 assert.ok(validateImport({version:1,events:[{...c,player:null}]},60));
 assert.ok(validateImport({version:1,events:[c,g]},15));
 assert.equal(parseTime('15:48'),948);assert.ok(Number.isNaN(parseTime('15:99')));
});
test('range handling supports browser seeking, suffixes, and rejects invalid ranges',()=>{
 assert.deepEqual(parseRange('bytes=10-19',100),{start:10,end:19,partial:true});
 assert.deepEqual(parseRange('bytes=90-',100),{start:90,end:99,partial:true});
 assert.deepEqual(parseRange('bytes=-10',100),{start:90,end:99,partial:true});
 assert.deepEqual(parseRange('bytes=0-999',100),{start:0,end:99,partial:true});
 for(const r of ['bytes=100-','bytes=20-10','bytes=-0','bytes=1-2,5-6','bytes=-','wrong'])assert.equal(parseRange(r,100),null);
});
