import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, example, compile, REGISTRY } from './lifecycle.mjs';
import { MODULES, EXIT_REASONS } from './framework.mjs';

const units = {a:{profile:'scout'}, b:{profile:'guard'}};
const shot = {id:'arrow', unit:'a', target:'b', type:'action.ranged', at:0};
const hurt = {id:'wound', unit:'b', source:'arrow', type:'response.defeated', impact:'heavy'};
const play = (...events) => compile({version:2,units,events});
const cue = (t,id) => t.cues.find(c => c.id===id).at;

test('one authoritative catalog; distinguish timing routes from unimplemented slots',()=>{
  for(const [group,m] of Object.entries(MODULES)) {
    assert.deepEqual(CATALOG[group].map(k=>group+'.'+k),m.entries);
    for(const k of m.entries) assert.equal(REGISTRY[k].channel,m.channel);
  }
  assert.equal(REGISTRY['action.cast'].timed,false);
  assert.throws(()=>play({...shot,type:'action.cast'}),/not timed/);
});
test('isolated previews use sequence timing and target-bound selection',()=>{
  const tracks=play(shot,hurt);
  const [a,bolt,impact,exit]=tracks;
  assert.deepEqual(play(shot),tracks.slice(0,2));
  assert.equal(bolt.template,'delivery.projectile');
  assert.equal(cue(a,'release'),bolt.start);
  assert.equal(cue(a,'hit'),bolt.end);
  assert.equal(impact.start,bolt.end);
  assert.equal(exit.start,cue(impact,'handoff'));
  assert.equal(exit.selection.preset,'stone-shatter');
  assert.equal(exit.unit,'b');
  assert.equal(example({defender:'guard',defenderOutcome:'defeated'}).at(-1).selection.preset,'stone-crumble');
  for(const t of tracks) for(const c of t.cues) assert.ok(REGISTRY[t.template].cues.includes(c.id));
});
test('all exits use one selector; no rank-specific behavior and no extra death',()=>{
  const unit={profile:'guard',tier:'common',exit:{fixedPreset:'veil'}};
  for(const reason of EXIT_REASONS) {
    const tracks=compile({version:2,units:{b:unit},events:[{id:'x',type:'exit.'+reason,unit:'b',at:0}]});
    assert.equal(tracks.length,1);
    assert.equal(tracks[0].selection.preset,'veil');
    assert.equal(tracks[0].selection.death,reason==='defeat');
  }
});
test('no inferred kill or retaliation and no post-exit body motion',()=>{
  const events=play(shot,{...hurt,type:'response.blocked'});
  assert.deepEqual(events.map(t=>t.template),['action.ranged','delivery.projectile','response.blocked']);
  assert.throws(()=>play(shot,hurt,{id:'extra',type:'exit.defeat',unit:'b',at:2000}),/exited/);
});
test('reject invalid, contradictory or ambiguous events before playback',()=>{
  for(const events of [[shot,shot],[shot,{...hurt,unit:'a'}],[hurt],[shot,{...hurt,at:999}],
    [{...shot,at:NaN}],[{...shot,unit:'constructor'}],[{...shot,target:'ghost'}],
    [shot,{...shot,id:'other',at:10}],[{...shot,type:'constructor'}]]) {
    assert.throws(()=>play(...events));
  }
  assert.throws(()=>compile({version:1,units,events:[]}));
  assert.throws(()=>compile({version:2,units:{a:{profile:'constructor'}},events:[]}));
});

test('a longer flight must not hide an attack before defender settlement',()=>{
  assert.throws(()=>example({attacker:'scout',defender:'guard',strikeAt:500,attackKind:'ranged',defenderOutcome:'survived'}),/settle/);
});
test('responsible source can be consumed only once',()=>{
  const block={...hurt,type:'response.blocked'};
  assert.throws(()=>play(shot,block,{...block,id:'second'}),/source/);
});
