import { MODULES, VERSION, EXIT_REASONS, resolveExit } from './framework.mjs';

// One source of truth. "timed" means the presentation clock is wired, not that art exists.
const timed=new Set(['enter.deploy','action.melee','action.ranged','delivery.projectile',
  'response.survived','response.blocked','response.defeated',...EXIT_REASONS.map(x=>'exit.'+x)]);
export const REGISTRY=Object.freeze(Object.fromEntries(Object.values(MODULES).flatMap(
  ({entries,channel,cues})=>entries.map(id=>[id,Object.freeze({channel,cues,timed:timed.has(id)})])
)));
export const CATALOG=Object.freeze(Object.fromEntries(Object.entries(MODULES).map(
  ([group,m])=>[group,Object.freeze(m.entries.map(id=>id.slice(group.length+1)))]
)));
export const PROFILES = Object.freeze({
  scout: Object.freeze({entry:400,land:255,recoil:15,impulse:0.38,anticipation:105,drive:96,recover:165,material:'wind'}),
  guard: Object.freeze({entry:675,land:435,recoil:10,impulse:0.81,anticipation:190,drive:118,recover:250,material:'stone'})
});
const segment=(id,template,profile,start,duration,offsets)=>({
  id,template,profile,start,end:start+duration,
  cues:Object.entries(offsets).map(([id,offset])=>({id,at:start+offset}))
});
const profile=id=>{const p=PROFILES[id];if(!Object.hasOwn(PROFILES,id))throw RangeError('Unknown profile: '+id);return p};
export function deploy({id,actor,at}) {
  const p=profile(actor);
  return segment(id,'enter.deploy',actor,at,p.entry,{appear:0,contact:p.land,settled:p.entry});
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
  const impact=segment(id+'.impact','response.'+outcome,outcome,at,window,{contact:0,[outcome==='defeated'?'handoff':'recovered']:window});
  if(outcome!=='defeated')return [impact];
  const event=exitEvent??{reason:'defeat'};
  if(event.reason!=='defeat') throw new RangeError('Lethal handoff requires a defeat event');
  return [impact,exitTrack(id+'.exit',impact.end,event,unit)];
}

function exitTrack(id,at,event,unit) {
  const selection=resolveExit(event,unit);
  if(typeof selection.preset!=='string'||!selection.preset.trim()) throw RangeError('Missing exit preset');
  return {...segment(id,'exit.'+selection.reason,'recover-current-pose',at,440,{handoff:0,remove:440}),selection};
}
const validKey=k=>typeof k==='string'&&k.trim().length>0;
const atCue=(s,key)=>s.cues.find(c=>c.id===key).at;

// Strict presentation batch, in causal order. IDs identify unit incarnations, not card types.
// A linked response inherits its arrival time. A standalone response needs an explicit time.
// Concurrent moves on the same body are rejected rather than silently retimed.
export function compile({version,units,events}) {
  if(version!==VERSION||!units||typeof units!=='object'||Array.isArray(units)||!Array.isArray(events))
    throw TypeError('Invalid motion batch');
  const styles=new Map(Object.entries(units).map(([key,u])=>{
    if(!validKey(key)||!validKey(u?.profile)) throw TypeError('Missing unit or profile');
    const defaults=profile(u.profile);
    const material=u.material??u.speciesStyle?.material??u.tierStyle?.material??defaults.material;
    return [key,{...u,material}];
  }));
  const tracks=[], ids=new Set(), trackIds=new Set(), shots=new Map(), exited=new Set(), busy=new Map(), settled=new Map();
  function add(t,e) {
    const entry=REGISTRY[t.template];
    if(trackIds.has(t.id)||!entry?.timed||!Number.isFinite(t.end)||t.end<=t.start||
      t.cues.some(c=>!entry.cues.includes(c.id)||!Number.isFinite(c.at)||c.at<t.start||c.at>t.end))
      throw RangeError('Invalid track '+t.id);
    if(entry.channel==='body'){
      if(t.start<(busy.get(e.unit)??0))throw RangeError('Overlapping body on '+e.unit);
      busy.set(e.unit,t.end);
    }
    trackIds.add(t.id);
    tracks.push({...t,channel:entry.channel,unit:e.unit,eventId:e.id,
      ...(e.target!=null?{target:e.target}:{})});
    if(t.template.startsWith('exit.'))exited.add(e.unit);
  }
  for(const e of events){
    const {id,type,unit,target,source}=e;
    if(!validKey(id)||ids.has(id)||!styles.has(unit)) throw RangeError('Invalid event or unit');
    ids.add(id);
    if(exited.has(unit))throw RangeError('Unit already exited: '+unit);
    if(!validKey(type)||!Object.hasOwn(REGISTRY,type)||!REGISTRY[type].timed)throw RangeError('Template not timed: '+type);
    const style=styles.get(unit), actor=style.profile;
    let at=e.at;
    if(source!==undefined){
      const shot=shots.get(source);
      if(!type.startsWith('response.')||at!==undefined||!shot||shot.target!==unit)
        throw RangeError('Invalid response source');
      at=shot.hit;
      shots.delete(source);
    }
    if(!Number.isFinite(at)||at<0)throw RangeError('Invalid event time');
    if(type==='enter.deploy'){
      if(busy.has(unit))throw RangeError('Repeated deployment for same incarnation');
      const entry=deploy({id,actor,at});
      settled.set(unit,atCue(entry,'settled'));
      add(entry,e);
    }
    else if(type.startsWith('action.')){
      if(!styles.has(target)||exited.has(target))throw RangeError('Unknown or removed target');
      if(at<(settled.get(target)??0))throw RangeError('Target has not settled');
      const a=attack({id,actor,at,kind:type.slice(7),flight:e.flight});
      add(a,e);
      const hit=atCue(a,'hit'), release=atCue(a,'release');
      shots.set(id,{hit,target});
      if(hit>release) add(segment(id+'.delivery','delivery.projectile',actor,release,hit-release,
        {release:0,arrive:hit-release}),e);
    } else if(type.startsWith('response.')){
      const outcome=type.slice(9);
      const exitEvent={reason:'defeat',impact:e.impact,element:e.element};
      for(const t of response({id,at,outcome,unit:style,exitEvent})) add(t,e);
    } else if(type.startsWith('exit.')){
      add(exitTrack(id,at,{reason:type.slice(5),impact:e.impact,element:e.element},style),e);
    } else throw RangeError('Generated track only: '+type);
  }
  return tracks.sort((a,b)=>a.start-b.start);
}

// Standalone/sequence preview fixtures share compile(); no damage simulation.
export function example({deployAt=0,strikeAt=1800,defenderOutcome,attacker='guard',defender='scout',attackKind='melee'}) {
  return compile({version:VERSION,units:{attacker:{profile:attacker},defender:{profile:defender}},events:[
    {id:'attacker.deploy',type:'enter.deploy',unit:'attacker',at:deployAt},
    {id:'defender.deploy',type:'enter.deploy',unit:'defender',at:deployAt+100},
    {id:'attacker.attack',type:'action.'+attackKind,unit:'attacker',target:'defender',at:strikeAt},
    {id:'defender',type:'response.'+defenderOutcome,unit:'defender',source:'attacker.attack'}
  ]});
}
