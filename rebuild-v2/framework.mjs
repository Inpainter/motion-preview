// Visual taxonomy, not combat rules. Shared preset keys are renderer slots.
export const VERSION=2;
const module=(channel,cues,entries)=>Object.freeze({channel,cues:Object.freeze(cues.split(' ')),entries:Object.freeze(entries.split(' '))});
export const MODULES=Object.freeze({
  hand:module('hand','source hand-slot commit','hand.draw hand.insert hand.reorder hand.select hand.discard hand.burn'),
  enter:module('body','appear contact settled','enter.deploy enter.summon enter.revive enter.legendary'),
  stance:module('overlay','start active end','stance.idle stance.hover stance.select stance.legal-target stance.invalid-target stance.ready stance.exhausted'),
  action:module('body','windup release hit recovered','action.melee action.ranged action.cast action.skill action.retaliate'),
  delivery:module('effect','release arrive','delivery.projectile delivery.beam delivery.area delivery.instant'),
  response:module('body','contact handoff recovered','response.survived response.blocked response.shield-break response.immune response.defeated'),
  sustain:module('overlay','apply tick expire','sustain.heal sustain.shield sustain.freeze sustain.thaw sustain.poison sustain.lifesteal sustain.preparation sustain.time-lock sustain.buff sustain.debuff sustain.expire'),
  exit:module('body','handoff remove','exit.defeat exit.recall exit.consume exit.transform exit.banish exit.expire exit.remove'),
  field:module('scene','begin emphasis end','field.turn-start field.turn-end field.tile-effect field.camera-accent'),
  elemental:module('effect','anchor fade','elemental.trail elemental.contact-light elemental.ground-wave elemental.particles elemental.material-mark')
});
export const EXIT_REASONS=Object.freeze(['defeat','recall','consume','transform','banish','expire','remove']);
const BASE=Object.freeze({defeat:'collapse',recall:'recall',consume:'consume',transform:'transform',banish:'banish',expire:'expire',remove:'remove'});
const DEFEAT=Object.freeze({
  stone:Object.freeze({heavy:'stone-shatter',default:'stone-crumble'}),
  spirit:Object.freeze({default:'spirit-drift'}),
  lava:Object.freeze({heavy:'lava-fracture',default:'lava-cool'}),
  metal:Object.freeze({heavy:'metal-break',default:'metal-drop'})
});
const own=(obj,key)=>obj&&Object.prototype.hasOwnProperty.call(obj,key)?obj[key]:undefined;
export function resolveExit(event,unit={}) {
  const {reason,impact,element}=event;
  if(!EXIT_REASONS.includes(reason)) throw new RangeError('Unrecognized exit reason: '+reason);
  const material=unit.material??unit.speciesStyle?.material??unit.tierStyle?.material??'default';
  const fixed=unit.exit?.fixedPreset;
  const variants=reason==='defeat'?own(DEFEAT,material):undefined;
  const preset=fixed??own(unit.exit?.byReason,reason)??own(unit.speciesStyle?.exitByReason,reason)??own(variants,impact)??variants?.default??BASE[reason];
  return {reason,death:reason==='defeat',preset,material,accent:!fixed&&reason==='defeat'?(element??null):null};
}
// Synthetic preview inputs only; the game adapter must supply authoritative reasons.
export function exitPreviewCases(unit) {
  const events=EXIT_REASONS.map(reason=>({reason}));
  events.push({reason:'defeat',impact:'heavy'},{reason:'defeat',impact:'heavy',element:'fire'});
  return events.map(event=>resolveExit(event,unit));
}
