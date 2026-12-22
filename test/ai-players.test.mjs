import test from 'node:test';
import assert from 'node:assert/strict';
import {playerContributions} from '../public/ai-players.js';
const event=(type,extra={})=>({type,time:4,team:'home',player:'Home #9',player_identity:'jersey',recipient:'',recipient_identity:'unknown',assist:'',assist_identity:'unknown',confidence:'high',...extra});
test('a goal credits its scorer and assister separately, with replay evidence and pass roles',()=>{
 const result=playerContributions([
  event('pass',{player:'black #31',recipient:'black #9',recipient_identity:'jersey'}),
  event('goal',{assist:'Home #31',assist_identity:'jersey'}),
  event('goal',{time:8,player:'jersey 31',assist:'Home #9',assist_identity:'jersey'})
 ]);
 const scorer=result.players.find(p=>p.name==='#9'),assister=result.players.find(p=>p.name==='#31');
 assert.equal(result.players.length,2);assert.equal(scorer.goals,1);assert.equal(scorer.assists,1);assert.equal(scorer.received,1);assert.equal(assister.goals,1);assert.equal(assister.assists,1);assert.equal(assister.passes,1);
 assert.equal(assister.moments.find(m=>m.metric==='assists').index,1);assert.equal(result.unattributed.length,0);
});
test('same-number opponents stay separate; unclear teams and descriptions are not silently merged',()=>{
 const result=playerContributions([
  event('goal',{player:'Home #31'}),event('goal',{player:'Away #31',team:'away'}),
  event('goal',{player:'#31',team:'unknown'}),event('goal',{player:'#31',team:'unknown'}),
  event('goal',{player:'black midfielder',player_identity:'description'}),event('goal',{player:'black midfielder',player_identity:'description'})
 ]);
 assert.equal(result.players.length,4);assert.equal(result.players.find(p=>p.team==='home').goals,1);assert.equal(result.players.find(p=>p.team==='away').goals,1);
 assert.equal(result.unattributed.length,2);assert.deepEqual(result.unattributed.map(c=>c.index),[4,5]);
});
test('named identities require explicit attribution, and descriptive numbers stay unidentified',()=>{
 const result=playerContributions([
  event('goal',{player:'Alex',player_identity:'name',assist:'Maya',assist_identity:'name'}),
  event('goal',{player:'Alex',player_identity:'name'}),
  event('goal',{player:'player 1',player_identity:'description'}),
  event('goal',{player:'player 1',player_identity:undefined}),
  event('goal',{player:'black #9',player_identity:undefined})
 ]);
 assert.equal(result.players.find(p=>p.name==='Alex').goals,2);assert.equal(result.players.find(p=>p.name==='Maya').assists,1);assert.equal(result.players.find(p=>p.name==='#9').goals,1);assert.equal(result.unattributed.length,2);
});
