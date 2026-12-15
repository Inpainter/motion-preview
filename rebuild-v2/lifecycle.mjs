import { resolveExit } from './framework.mjs';
// Passwatch Motion V2. Presentation accepts authoritative game events; it never computes outcomes.
export const CATALOG = Object.freeze({
  hand: ['draw', 'insert', 'reorder', 'activate', 'discard', 'burn'],
  enter: ['deploy', 'summon', 'revive', 'legendary-entry'],
  stance: ['idle', 'hover', 'select', 'legal-target', 'invalid-target', 'attack-ready', 'exhausted'],
  action: ['melee', 'ranged', 'cast', 'skill', 'retaliate'],
  delivery: ['projectile', 'beam', 'area', 'instant'],
  response: ['survived', 'blocked', 'shield-break', 'immune', 'defeated'],
  sustain: ['heal', 'shield', 'freeze', 'thaw', 'poison', 'lifesteal', 'preparation', 'time-lock', 'buff', 'debuff', 'expire'],
  exit: ['defeat', 'recall', 'consume', 'transform', 'banish', 'remove'],
  field: ['turn-start', 'turn-end', 'tile-effect', 'camera-accent'],
  elemental: ['trail', 'contact-light', 'ground-wave', 'particles', 'material-mark']
});
export const PROFILES = Object.freeze({
  scout: Object.freeze({entry:400,land:255,recoil:15,impulse:0.38,anticipation:105,drive:96,recover:165,material:'wind'}),
  guard: Object.freeze({entry:675,land:435,recoil:10,impulse:0.81,anticipation:190,drive:118,recover:250,material:'stone'})
});
const segment=(id,template,profile,start,duration,offsets)=>({
  id,template,profile,start,end:start+duration,
  cues:Object.entries(offsets).map(([id,offset])=>({id,at:start+offset}))
});
const profile=id=>{const p=PROFILES[id];if(!p)throw RangeError('Unknown profile: '+id);return p};
export function deploy({id,actor,at}) {
  const p=profile(actor);
  return segment(id,'enter.deploy',actor,at,p.entry,{begin:0,contact:p.land,settled:p.entry});
}
export function attack({id,actor,at,kind,flight=200}) {
  const p=profile(actor);
  if(kind!=='melee'&&kind!=='ranged')throw RangeError('Unsupported first-slice attack: '+kind);
  if(!Number.isFinite(flight)||flight<=0)throw RangeError('Invalid flight time');
  const release=p.anticipation+p.drive,hit=release+(kind==='ranged'?flight:0),end=hit+p.recover;
  return segment(id,'action.'+kind,actor,at,end,{windup:0,release,hit,recovered:end});
}
export function response({id,at,outcome,unit,exitEvent}) {
  if(!['defeated','blocked','survived'].includes(outcome))throw RangeError('Unsupported first-slice outcome');
  const window=outcome==='defeated'?95:outcome==='blocked'?140:230;
  const impact=segment(id+'.impact','response.'+outcome,outcome,at,window,{contact:0,handoff:window});
  if(outcome!=='defeated')return [impact];
  const exit=segment(id+'.exit','exit.defeat','recover-current-pose',impact.end,440,{begin:0,remove:440});
  const event=exitEvent??{reason:'defeat'};
  if(event.reason!=='defeat') throw new RangeError('Lethal handoff requires a defeat event');
  return [impact,{...exit,selection:resolveExit(event,unit)}];
}
// Fixture for QA; production should map confirmed game-event sequences to these segments.
export function example({deployAt=0,strikeAt=1800,defenderOutcome,attacker='guard',defender='scout',attackKind='melee'}) {
  const a=deploy({id:'attacker.deploy',actor:attacker,at:deployAt});
  const b=deploy({id:'defender.deploy',actor:defender,at:deployAt+100});
  const strike=attack({id:'attacker.attack',actor:attacker,at:strikeAt,kind:attackKind});
  if(strike.start<Math.max(a.end,b.end)) throw RangeError('Attack starts before both units settle');
  const hit=strike.cues.find(x=>x.id==='hit').at;
  return [a,b,strike,...response({id:'defender',at:hit,outcome:defenderOutcome})];
}
