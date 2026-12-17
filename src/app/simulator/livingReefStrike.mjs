import { reefHash, reefSpecies } from './livingReefState.mjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const STRIKE_CONTACT=1.12, STRIKE_DURATION=2.12;

// This is a read-only selection from the existing result checkpoint. A public
// online roll can arrive in the same update that removed its target.
export function reefStrikeCue(checkpoint,creatures,cards) {
  if(!checkpoint||checkpoint.tutorialTeachingStep!=null)return null;
  const {event={},playerRole,outcome,discardCue}=checkpoint;
  if(event.type!=='faceoff-result'||!['attack-succeeded','defense-broken'].includes(outcome))return null;
  const from=playerRole==='attacker'?'player':'opponent',to=from==='player'?'opponent':'player';
  if(!event.reefDestroyed&&(!discardCue||discardCue.sourceOwner!==to||discardCue.cardId!==event.defenderCardId))return null;
  function participant(cardId,side,rawId){
    const card=cards[cardId];if(card?.kind!=='creature')return null;
    const candidates=creatures.filter(c=>c.side===side&&c.cardId===cardId);
    const instance=String(rawId??'').replace(/^slot-card:/,'');
    const exact=candidates.find(c=>c.id===side+':'+instance);
    if(exact)return exact;
    if(!instance)return candidates.length===1?candidates[0]:null;
    if(!event.reefDestroyed&&candidates.length===1)return candidates[0];
    // Recreate only a named, publicly resolved actor. Never infer a kill
    // from a missing card, HP change, hidden hand or the next board revision.
    const id=side+':'+instance;
    return {id,side,cardId,seed:reefHash(id),species:reefSpecies(card),category:card.category};
  }
  const attacker=participant(event.sourceCardId,from,event.attackerInstanceId);
  const prey=participant(event.defenderCardId,to,discardCue?.targetInstanceId??event.targetInstanceId);
  return attacker&&prey?{id:checkpoint.id,attacker,prey}:null;
}

// Stage two existing models in the same water and light as the board. The
// camera remains fixed. Use the real prey position whenever the shot is clear.
export function createStrikePass({THREE:T,camera,preyPosition,seed=.5,attackerSpan,preySpan,leadIn=0}){
  const right=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
  const up=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
  const forward=camera.getWorldDirection(new T.Vector3());
  const projected=preyPosition?.clone().project(camera);
  const onScreen=!!projected&&Math.abs(projected.x)<.90&&Math.abs(projected.y)<.83&&Math.abs(projected.z)<1;
  const aim=onScreen?preyPosition.clone():camera.position.clone().addScaledVector(forward,camera.isOrthographicCamera?33:2.6);
  const depth=aim.clone().sub(camera.position).dot(forward);
  const width=2*(camera.isOrthographicCamera?1:depth)/camera.projectionMatrix.elements[0];
  const height=width*camera.projectionMatrix.elements[0]/camera.projectionMatrix.elements[5];
  const span=Math.min(width,height*1.5);
  if(!onScreen)aim.addScaledVector(up,-.08*height);
  const dir=onScreen&&Math.abs(projected.x)>.12?-Math.sign(projected.x):seed>.5?1:-1;
  const size=clamp(attackerSpan,span*.37,span*.78);
  const bite=onScreen?preySpan:clamp(preySpan,span*.073,Math.min(size*.62,span*.28));
  const line=right.multiplyScalar(dir);
  // A visible target starts exactly where it was swimming. A replay without
  // a resident target lets the fish swim into frame ahead of its pursuer.
  const travel=onScreen?Math.min(.17*span,.76*bite):.64*width;
  aim.addScaledVector(line,onScreen?travel:.055*width);
  const target=new T.Vector3(),source=new T.Vector3(),direction=new T.Vector3(),preyDirection=new T.Vector3();
  const offset=onScreen?projected.x*dir*.5+travel/width:.055;
  const run=(.67+offset)*width+.22*size,exit=(.7-offset)*width+size;
  // Both halves have the same forward speed at impact. The mouth reaches
  // the target before the animal's centre crosses it.
  const speed=Math.min(1.9*run/STRIKE_CONTACT,1.85*exit/(STRIKE_DURATION-STRIKE_CONTACT));
  const sample={target,source,direction,preyDirection,size,bite,onScreen};
  return age=>{
    const pre=age<STRIKE_CONTACT,t=age-STRIKE_CONTACT;
    const duration=pre?STRIKE_CONTACT:STRIKE_DURATION-STRIKE_CONTACT;
    const accel=pre?(speed*duration-run)/(duration*duration):(exit-speed*duration)/(duration*duration);
    const chaseTime=Math.max(-STRIKE_CONTACT,t),along=speed+2*accel*chaseTime;
    const displacement=speed*chaseTime+accel*chaseTime*chaseTime;
    const arch=span*(pre?.12:-.068);
    const depthRate=-.085*span;
    direction.copy(line).multiplyScalar(along).addScaledVector(up,2*arch*chaseTime).addScaledVector(forward,depthRate).normalize();
    source.copy(aim).addScaledVector(line,displacement-size*.435).addScaledVector(up,arch*chaseTime*chaseTime)
      .addScaledVector(forward,depthRate*(chaseTime-size*.435/speed));
    // A small accelerating escape stroke follows a shallow arc. Both the
    // target's heading and its tail cadence follow its actual velocity.
    const total=STRIKE_CONTACT+leadIn,q=clamp(1+t/total,0,1);
    const stride=.84*q+.16*q**5,drift=travel*(.84+.8*q**4);
    const wave=(onScreen?.15*travel:.046*span),bend=Math.PI*q;
    target.copy(aim).addScaledVector(line,(stride-1)*travel).addScaledVector(up,wave*Math.sin(bend));
    preyDirection.copy(line).multiplyScalar(drift).addScaledVector(up,wave*Math.PI*Math.cos(bend));
    sample.preySpeed=preyDirection.length()/total;preyDirection.normalize();
    sample.speed=Math.hypot(along,2*arch*chaseTime,depthRate);
    sample.attackerVisible=age>=0;
    sample.phase=age>=STRIKE_DURATION?'complete':pre?'approach':'contact';
    sample.preyVisible=pre;return sample;
  };
}

export function createStrikeDirector({THREE:T,life,host,createActor,release,scatter}){
  let active=null,lastId=null;
  const upright=new T.Vector3(0,1,0),zero=new T.Vector3(),look=new T.Matrix4();
  function clearActors(){
    if(!active?.actors)return;
    for(const actor of active.actors){life.remove(actor.group);release(actor.visual);}
    active.actors=null;
  }
  function finish(){
    if(!active?.actors)return;
    clearActors();host.dataset.reefStrike='complete';active.notify?.(false);
  }
  function clear(){
    finish();active=null;delete host.dataset.reefStrike;
  }
  function sync(cue,notify,camera,creatures,clock,enabled){
    if(!cue||!enabled){clear();return;}
    if(cue.id===lastId)return;
    clear();lastId=cue.id;
    const attacker=createActor(cue.attacker),prey=createActor(cue.prey);
    if(!attacker||!prey){if(attacker)release(attacker.visual);if(prey)release(prey.visual);return;}
    const original=creatures.get(cue.prey.id);
    const leadIn=clamp(cue.leadIn??0,0,2);
    const pass=createStrikePass({THREE:T,camera,seed:cue.attacker.seed,preyPosition:original?.group.visible?original.group.position:null,
      attackerSpan:attacker.span,preySpan:original?.group.visible?original.group.scale.x*2:prey.span,leadIn});
    const impact=pass(STRIKE_CONTACT);
    if(impact.onScreen)prey.initialRotation=original.group.quaternion.clone();
    active={cue,notify,pass,actors:[attacker,prey],clock:clock+leadIn,
      origin:impact.target.clone(),direction:impact.direction.clone()};
    life.add(attacker.group,prey.group);
    host.dataset.reefStrike='approach';notify?.(true);
  }
  function update(clock,delta,creatures){
    if(!active)return;
    const {cue,pass,actors}=active;
    const victim=creatures.get(cue.prey.id);
    if(victim){victim.group.visible=false;if(victim.crevice)victim.crevice.object.visible=false;}
    if(!actors)return;
    const age=clock-active.clock,s=pass(age);
    if(s.phase==='complete'){finish();return;}
    if(!active.alarmed&&age>=.39){
      active.alarmed=true;
      scatter(cue.attacker.id,{origin:active.origin,direction:active.direction,
        length:actors[0].span,species:cue.attacker.species,cardId:cue.attacker.cardId});
    }
    host.dataset.reefStrike=s.phase;
    const source=creatures.get(cue.attacker.id);
    if(source){source.group.visible=false;if(source.crevice)source.crevice.object.visible=false;}
    for(const [i,actor] of actors.entries()){
      const {group,visual}=actor;
      group.visible=i?s.preyVisible:s.attackerVisible;
      if(!group.visible)continue;
      group.position.copy(i?s.target:s.source);group.scale.setScalar(.5*(i?s.bite:s.size));
      const travel=i?s.preyDirection:s.direction;
      look.lookAt(zero,travel,upright);group.quaternion.setFromRotationMatrix(look);
      if(actor.initialRotation){
        const t=clamp(age/.42,0,1);
        group.quaternion.slerp(actor.initialRotation,1-t*t*(3-2*t));
      }
      const heading=Math.atan2(-travel.x,-travel.z),turn=heading-(actor.heading??heading);
      actor.heading=heading;
      const rate=clamp(i?s.preySpeed/s.bite:s.speed/s.size,.24,2.4);
      actor.swimTime=(actor.swimTime??0)+delta*(.6+.55*rate);
      visual.userData.poseController?.update({moving:true,delta,time:actor.swimTime,speedBodyLengths:rate,driveBodyLengths:rate,effort:1.2,
        heading,turnRate:delta>0?Math.atan2(Math.sin(turn),Math.cos(turn))/delta:0,pitch:Math.asin(travel.y),cycle:0});
      for(const mixer of visual.userData.mixers??[])mixer.setTime(actor.swimTime);
    }
  }
  return {sync,update,finish,clear};
}
