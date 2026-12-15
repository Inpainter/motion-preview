import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from './lifecycle.mjs';
(api=>{
const a=(x,m)=>{if(!x)throw Error(m)};
const base={deployAt:0,strikeAt:1800,defenderOutcome:'defeated',attacker:'guard',defender:'scout',attackKind:'melee'};
const make=api.example;
a(typeof make==='function','missing clean lifecycle');
const x=make(base), y=make({...base,attacker:'scout',defenderOutcome:'blocked'}), f=make({...base,attackKind:'ranged',defenderOutcome:'survived'});
const one=(k)=>x.find(s=>s.id===k), point=(shot,k)=>shot.cues.find(c=>c.id===k).at;
a(point(one('attacker.deploy'),'contact')<point(one('attacker.deploy'),'settled'),'deploy has contact before settled');
a(point(one('attacker.attack'),'hit')===one('defender.impact').start,'source of truth for hit');
a(point(one('defender.impact'),'handoff')===one('defender.exit').start,'no snap back before death');
a(!y.some(s=>s.id==='defender.exit')&&y.at(-1).profile==='blocked','outcome from game');
a(x[0].template===y[0].template&&x[0].profile!==y[0].profile,'units use same motion with different preset');
const ra=f.find(s=>s.id==='attacker.attack');
a(point(ra,'release')<point(ra,'hit'),'ranged hit follows release');
a(!f.some(s=>s.id==='defender.exit'),'survivor remains on board');
a(x.every(s=>s.cues.every(c=>c.at>=s.start&&c.at<=s.end)),'cues all in range');
})(api);
console.log('PASS motion V2 lifecycle slice');

test('lethal handoff uses configurable selection; blocked hit never schedules an exit',()=>{
  const args={id:'u',at:10,outcome:'defeated',unit:{tier:'common',exit:{fixedPreset:'veil'}},exitEvent:{reason:'defeat',impact:'heavy'}};
  const [hit,exit]=api.response(args);
  assert.equal(exit.start,hit.end);
  assert.equal(exit.selection.preset,'veil');
  assert.equal(api.response({...args,outcome:'blocked'}).length,1);
  assert.throws(()=>api.response({...args,exitEvent:{reason:'banish'}}),RangeError);
});
