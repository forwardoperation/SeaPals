import {createWhalePose} from './livingReefWhalePose.mjs';

// Species keep their own authored meshes, anatomical pivots and skin weights.
// They share only the dorsoventral propulsion controller, with a cadence suited
// to the smaller animals. Neither this wrapper nor the rig moves the route.
export const CETACEAN_PROFILES=Object.freeze({
  bottlenose:Object.freeze({cadenceScale:2.8,cruiseBodyLengths:.45}),
  'pilot-whale':Object.freeze({cadenceScale:1.65,cruiseBodyLengths:.27}),
  orca:Object.freeze({cadenceScale:1.9,cruiseBodyLengths:.30}),
  'sperm-whale':Object.freeze({cadenceScale:.9,cruiseBodyLengths:.16}),
  spinner:Object.freeze({cadenceScale:3.2,cruiseBodyLengths:.55}),
});

export function createCetaceanPose({THREE,object,seed=.5,profile='bottlenose'}={}) {
  const gait=CETACEAN_PROFILES[profile];
  if(!gait)throw new RangeError(`Unknown authored cetacean profile: ${profile}`);
  const pose=createWhalePose({THREE,object,seed});if(!pose)return null;
  const stats={...pose.stats,profile,cadenceScale:gait.cadenceScale};
  const input={};let disposed=false;
  const sync=()=>{Object.assign(stats,pose.stats);stats.strokeHz=pose.stats.strokeHz*gait.cadenceScale;return stats;};
  return {stats,update({delta=0,moving=true,time=0,speedBodyLengths=gait.cruiseBodyLengths,
    driveBodyLengths=speedBodyLengths,turnRate=0,pitch=0,cycle=0}={}){
    if(disposed)return stats;
    Object.assign(input,{moving,time,speedBodyLengths,driveBodyLengths,turnRate,pitch,cycle});
    let remaining=moving&&Number.isFinite(delta)?Math.min(.1,Math.max(0,delta))*gait.cadenceScale:0;
    // The underlying controller caps a step at100ms. Subdivide accelerated
    // cadence so a30Hz phone and120Hz desktop advance the same physical time.
    if(remaining===0){input.delta=0;pose.update(input);return sync();}
    while(remaining>1e-9){input.delta=Math.min(.05,remaining);pose.update(input);remaining-=input.delta;}
    return sync();
  },dispose(){if(disposed)return;disposed=true;pose.dispose();}};
}
