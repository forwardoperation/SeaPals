import { reefHash, reefSpecies } from './livingReefState.mjs';
import { createStrikeApproach, createStrikeRejoin, strikeExitSide, STRIKE_TURN } from './livingReefStrikeApproach.mjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const STRIKE_CONTACT=1.12, STRIKE_DURATION=2.12;
export const STRIKE_ARRIVAL_WAIT=8, STRIKE_MAX_DURATION=15;

export function deferStrikeRelease(visual){
  if(!visual.userData.reefStrikeLeased)return false;
  visual.userData.reefStrikeReleasePending=true;return true;
}

// Borrow the already animated mesh rather than respawning its skeleton at a
// default stroke phase. Board removal can defer disposal until the shot ends.
export function leaseStrikeActor({THREE:T,record,isCurrent,release}){
  const visual=record?.visual;
  if(!visual?.userData.authored||visual.userData.reefStrikeLeased)return null;
  const group=new T.Group();group.position.copy(record.group.position);
  group.quaternion.copy(record.group.quaternion);group.scale.copy(record.group.scale);
  visual.userData.reefStrikeLeased=true;group.add(visual);let restored=false;
  return {group,visual,record,isCurrent,span:record.ground?.span??record.group.scale.x*2,restore(){
    if(restored)return;restored=true;delete visual.userData.reefStrikeLeased;
    const pending=visual.userData.reefStrikeReleasePending;delete visual.userData.reefStrikeReleasePending;
    if(!pending&&isCurrent()&&record.visual===visual){record.group.add(visual);record.group.visible=false;}
    else release(visual);
  }};
}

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
export function createStrikePass({THREE:T,camera,preyPosition,seed=.5,attackerSpan,preySpan,leadIn=0,entrySide,preserveSpan=false,ledgeFloor}){
  const right=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,0);
  const up=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,1);
  const forward=camera.getWorldDirection(new T.Vector3());
  const projected=preyPosition?.clone().project(camera);
  const onScreen=!!projected&&Math.abs(projected.x)<.90&&Math.abs(projected.y)<.83&&Math.abs(projected.z)<1;
  const aim=onScreen?preyPosition.clone():camera.position.clone().addScaledVector(forward,camera.isOrthographicCamera?33:2.6);
  // A fish near the camera breaks cover into open water while the predator
  // banks away. Keep the shark at its real size and its belly above the
  // ledge, even if the fish began only centimetres above the sand.
  let escape=null;
  if(onScreen&&ledgeFloor&&preserveSpan&&camera.isPerspectiveCamera){
    const floor=ledgeFloor(aim.x,aim.z);
    if(Number.isFinite(floor)){
      const distance=aim.clone().sub(camera.position).dot(forward);
      const safeDepth=attackerSpan*camera.projectionMatrix.elements[0]*.45;
      aim.addScaledVector(forward,Math.max(0,safeDepth-distance));
      aim.y=Math.max(aim.y,Math.max(floor,ledgeFloor(aim.x,aim.z))+.22*attackerSpan+.05);
      escape=aim.clone().sub(preyPosition);
    }
  }
  const depth=aim.clone().sub(camera.position).dot(forward);
  const width=2*(camera.isOrthographicCamera?1:depth)/camera.projectionMatrix.elements[0];
  const height=width*camera.projectionMatrix.elements[0]/camera.projectionMatrix.elements[5];
  const span=Math.min(width,height*1.5);
  if(!onScreen)aim.addScaledVector(up,-.08*height);
  const dir=entrySide?-entrySide:onScreen&&Math.abs(projected.x)>.12?-Math.sign(projected.x):seed>.5?1:-1;
  const size=preserveSpan?attackerSpan:clamp(attackerSpan,span*.37,span*.78);
  const bite=onScreen?preySpan:clamp(preySpan,span*.073,Math.min(size*.62,span*.28));
  const line=right.multiplyScalar(dir);
  // A visible target starts exactly where it was swimming. A replay without
  // a resident target lets the fish swim into frame ahead of its pursuer.
  const travel=onScreen?Math.min(.17*span,.76*bite):.64*width;
  aim.addScaledVector(line,onScreen?travel:.055*width);
  const target=new T.Vector3(),source=new T.Vector3(),direction=new T.Vector3(),velocity=new T.Vector3(),acceleration=new T.Vector3(),preyDirection=new T.Vector3();
  const offset=onScreen?aim.clone().project(camera).x*dir*.5:.055;
  let run=(.67+offset)*width+(entrySide?.72:.22)*size,exit=(.7-offset)*width+size;
  // Both halves have the same forward speed at impact. The mouth reaches
  // the target before the animal's centre crosses it.
  const after=STRIKE_DURATION-STRIKE_CONTACT;
  let speed=Math.min(1.9*run/STRIKE_CONTACT,1.85*exit/after);
  if(entrySide){
    const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const edge=frustum.planes[entrySide>0?0:1];
    const control=new T.Vector3();
    for(let attempt=0;attempt<4;attempt++){
      exit=Math.max(exit,run*after/STRIKE_CONTACT*1.03);
      speed=Math.min(1.9*run/STRIKE_CONTACT,1.85*exit/after);
      source.copy(aim).addScaledVector(line,-run-size*.435).addScaledVector(up,span*.12*STRIKE_CONTACT**2)
        .addScaledVector(forward,-.085*span*(-STRIKE_CONTACT-size*.435/speed));
      // The full animal, not just its centre, stays behind the offscreen
      // turnaround. Wide landscape FOVs need more lateral space than phones.
      const accel=(speed*STRIKE_CONTACT-run)/(STRIKE_CONTACT*STRIKE_CONTACT);
      velocity.copy(line).multiplyScalar(speed-2*accel*STRIKE_CONTACT).addScaledVector(up,-2*span*.12*STRIKE_CONTACT).addScaledVector(forward,-.085*span);
      acceleration.copy(line).multiplyScalar(2*accel).addScaledVector(up,2*span*.12);
      const support=size*.62+.10;
      const missing=Math.max(edge.distanceToPoint(source),
        edge.distanceToPoint(control.copy(source).addScaledVector(velocity,-STRIKE_TURN/5)),
        edge.distanceToPoint(control.copy(source).addScaledVector(velocity,-2*STRIKE_TURN/5).addScaledVector(acceleration,STRIKE_TURN**2/20)))+support;
      if(missing<=0)break;
      run+=missing/Math.max(.05,edge.normal.dot(line))+.02;
    }
    exit=Math.max(exit,run*after/STRIKE_CONTACT*1.03);
    speed=Math.min(1.9*run/STRIKE_CONTACT,1.85*exit/after);
  }
  const sample={target,source,direction,velocity,acceleration,preyDirection,size,bite,onScreen};
  return (age,departure=0)=>{
    const pre=age<STRIKE_CONTACT,t=age-STRIKE_CONTACT;
    const duration=pre?STRIKE_CONTACT:STRIKE_DURATION-STRIKE_CONTACT;
    const accel=pre?(speed*duration-run)/(duration*duration):(exit-speed*duration)/(duration*duration);
    const chaseTime=Math.max(-STRIKE_CONTACT,t),along=speed+2*accel*chaseTime;
    const displacement=speed*chaseTime+accel*chaseTime*chaseTime;
    const arch=span*(pre ? .12 : escape ? .06 : -.068);
    const depthRate=-.085*span;
    velocity.copy(line).multiplyScalar(along).addScaledVector(up,2*arch*chaseTime).addScaledVector(forward,depthRate);
    acceleration.copy(line).multiplyScalar(2*accel).addScaledVector(up,2*arch);
    direction.copy(velocity).normalize();
    source.copy(aim).addScaledVector(line,displacement-size*.435).addScaledVector(up,arch*chaseTime*chaseTime)
      .addScaledVector(forward,depthRate*(chaseTime-size*.435/speed));
    // A small accelerating escape stroke follows a shallow arc. Both the
    // target's heading and its tail cadence follow its actual velocity.
    const total=STRIKE_CONTACT+leadIn+(onScreen?departure:0),q=clamp(1+t/total,0,1);
    const stride=.84*q+.16*q**5,drift=travel*(.84+.8*q**4);
    const wave=(onScreen?.15*travel:.046*span),bend=Math.PI*q;
    target.copy(aim).addScaledVector(line,(stride-1)*travel).addScaledVector(up,wave*Math.sin(bend));
    preyDirection.copy(line).multiplyScalar(drift).addScaledVector(up,wave*Math.PI*Math.cos(bend));
    if(escape){
      target.addScaledVector(escape,q*q*q*(10+q*(-15+6*q))-1);
      preyDirection.addScaledVector(escape,30*q*q*(1-q)*(1-q));
    }
    sample.preySpeed=preyDirection.length()/total;preyDirection.normalize();
    sample.speed=Math.hypot(along,2*arch*chaseTime,depthRate);
    sample.attackerVisible=age>=0;
    sample.phase=age>=STRIKE_DURATION?'complete':pre?'approach':'contact';
    sample.preyVisible=pre;return sample;
  };
}

export function createStrikeDirector({THREE:T,life,host,createActor,release,scatter,ledgeFloor}){
  let active=null,lastId=null,now=0;
  const upright=new T.Vector3(0,1,0),zero=new T.Vector3(),look=new T.Matrix4(),returning=new Map();
  const owns=id=>!!active&&(!!active.actors&&(id===active.cue.attacker.id||id===active.cue.prey.id)||!!active.waitingPrey&&id===active.cue.prey.id);
  function clearActors(){
    if(!active)return;
    for(const actor of [...(active.actors??[]),active.waitingPrey].filter(Boolean)){
      life.remove(actor.group);if(actor.restore)actor.restore();else release(actor.visual);
    }
    active.actors=null;active.waitingPrey=null;
  }
  function finish(){
    if(!active||active.finished)return;
    const actor=active.actors?.[0];
    const rejoin=actor?.record&&actor.isCurrent()&&!actor.visual.userData.reefStrikeReleasePending;
    if(rejoin){
      const velocity=actor.lastVelocity??actor.record.pose?.velocity??zero;
      returning.set(active.cue.attacker.id,{actor,clock:now,velocity:new T.Vector3(),
        normalPosition:actor.record.group.position.clone(),normalRotation:actor.record.group.quaternion.clone(),
        path:createStrikeRejoin({THREE:T,camera:active.camera,position:actor.group.position,velocity,
          acceleration:actor.lastAcceleration,span:actor.span})});
    }
    clearActors();active.finished=true;active.waiting=false;
    if(rejoin){
      actor.record.group.position.copy(actor.group.position);actor.record.group.quaternion.copy(actor.group.quaternion);
      actor.record.group.scale.copy(actor.group.scale);actor.record.group.visible=true;
    }
    host.dataset.reefStrike='complete';active.notify?.(false);
  }
  function clear(){
    finish();active=null;
    // Reduced motion, camera changes and pausing cancel the return immediately
    // at the last sampled normal pose, rather than stranding it offscreen.
    for(const {actor,normalPosition,normalRotation} of returning.values())if(actor.isCurrent()){
      actor.record.group.position.copy(normalPosition);actor.record.group.quaternion.copy(normalRotation);
      if(actor.record.pose)actor.record.pose.swimTime=actor.swimTime;
    }
    returning.clear();delete host.dataset.reefStrike;delete host.dataset.reefStrikeTarget;
  }
  function begin(creatures,clock){
    const {cue,camera}=active,source=creatures.get(cue.attacker.id),original=creatures.get(cue.prey.id);
    returning.delete(cue.attacker.id);returning.delete(cue.prey.id);
    const liveSource=source?.group.visible?source:null,livePrey=active.waitingPrey?{group:active.waitingPrey.group,pose:active.waitingPrey.pose}:original?.group.visible?original:null;
    const attacker=createActor(cue.attacker,liveSource),prey=active.waitingPrey??createActor(cue.prey,livePrey);
    active.waitingPrey=null;
    if(!attacker||!prey){
      for(const actor of [attacker,prey].filter(Boolean)){life.remove(actor.group);if(actor.restore)actor.restore();else release(actor.visual);}
      finish();return;
    }
    const leadIn=clamp(cue.leadIn??0,0,2);
    const exitSide=liveSource?strikeExitSide({THREE:T,camera,position:source.group.position,velocity:source.pose?.velocity,seed:cue.attacker.seed}):undefined;
    const pass=createStrikePass({THREE:T,camera,seed:cue.attacker.seed,preyPosition:livePrey?.group.position,
      ledgeFloor:livePrey?.pose&&!liveSource?.groundProfile?ledgeFloor:null,
      attackerSpan:attacker.span,preySpan:livePrey?livePrey.group.scale.x*2:prey.span,leadIn,entrySide:exitSide,preserveSpan:!!liveSource});
    const approach=liveSource?createStrikeApproach({THREE:T,camera,position:source.group.position,
      velocity:source.pose?.velocity??new T.Vector3(0,0,-1).applyQuaternion(source.group.quaternion).multiplyScalar(attacker.span*.3),span:attacker.span,side:exitSide,pass}):null;
    const impact=pass(STRIKE_CONTACT);
    if(impact.onScreen)prey.initialRotation=livePrey.group.quaternion.clone();
    if(approach)attacker.initialRotation=source.group.quaternion.clone();
    host.dataset.reefStrikeTarget=livePrey?'resident':'replay';
    Object.assign(active,{pass,approach,actors:[attacker,prey],clock:clock+leadIn,waiting:false,
      origin:impact.target.clone(),direction:impact.direction.clone()});
    for(const [actor,record] of [[attacker,liveSource],[prey,livePrey]]){
      actor.swimTime??=record?.pose?.swimTime??0;actor.cycle??=record?.pose?.cycle??0;
      if(record){
        const direction=record.pose?.velocity??new T.Vector3(0,0,-1).applyQuaternion(record.group.quaternion);
        actor.heading=Math.atan2(-direction.x,-direction.z);
      }
    }
    life.add(attacker.group,prey.group);
    host.dataset.reefStrike=approach?'departing':'approach';
  }
  function sync(cue,notify,camera,creatures,clock,enabled){
    now=clock;
    if(!enabled){clear();return;}
    if(!cue){finish();active=null;delete host.dataset.reefStrike;delete host.dataset.reefStrikeTarget;return;}
    if(cue.id===lastId)return;
    finish();active=null;lastId=cue.id;
    active={cue,notify,camera,waitStart:clock,waiting:!!creatures.get(cue.attacker.id)?.pose?.arriving};
    notify?.(true);
    if(active.waiting){
      host.dataset.reefStrike='waiting';
      const original=creatures.get(cue.prey.id);
      if(original?.group.visible){
        const prey=createActor(cue.prey,original);
        if(prey){
          prey.group.position.copy(original.group.position);prey.group.quaternion.copy(original.group.quaternion);prey.group.scale.copy(original.group.scale);
          prey.pose=original.pose;prey.swimTime=original.pose?.swimTime??0;prey.cycle=original.pose?.cycle??0;
          active.waitingPrey=prey;life.add(prey.group);original.group.visible=false;
        }
      }
    }else begin(creatures,clock);
  }
  function animate(actor,travel,speed,span,delta){
    const heading=Math.atan2(-travel.x,-travel.z),turn=heading-(actor.heading??heading);
    actor.heading=heading;
    const rate=clamp(speed/span,.24,2.4);
    actor.swimTime=(actor.swimTime??0)+delta*(.6+.55*rate);
    actor.visual.userData.clipSteering?.restore();
    actor.visual.userData.poseController?.update({moving:true,delta,time:actor.swimTime,speedBodyLengths:rate,driveBodyLengths:rate,effort:1.2,
      heading,turnRate:delta>0?Math.atan2(Math.sin(turn),Math.cos(turn))/delta:0,pitch:Math.asin(clamp(travel.y,-1,1)),cycle:actor.cycle});
    for(const mixer of actor.visual.userData.mixers??[])mixer.setTime(actor.swimTime);
  }
  function updateReturns(clock,delta,creatures){
    for(const [id,rejoin] of returning){
      const {actor,path,velocity}=rejoin,record=creatures.get(id);
      if(record!==actor.record||record.visual!==actor.visual){returning.delete(id);continue;}
      const age=clock-rejoin.clock;velocity.copy(record.pose?.velocity??zero);
      rejoin.normalPosition.copy(record.group.position);rejoin.normalRotation.copy(record.group.quaternion);
      path.sample(age,record.group.position,velocity);
      const speed=velocity.length(),travel=velocity.normalize();
      record.group.visible=true;look.lookAt(zero,travel,upright);record.group.quaternion.setFromRotationMatrix(look);
      animate(actor,travel,speed,actor.span,delta);
      if(age>=path.seconds){if(record.pose)record.pose.swimTime=actor.swimTime;returning.delete(id);}
    }
  }
  function update(clock,delta,creatures){
    now=clock;updateReturns(clock,delta,creatures);
    if(!active)return;
    if(active.waiting){
      const victim=creatures.get(active.cue.prey.id);if(victim)victim.group.visible=false;
      const prey=active.waitingPrey;
      if(prey){
        const rate=clamp(prey.pose?.speedBodyLengths??.25,.08,1);
        prey.swimTime+=delta*(.6+.55*rate);
        prey.visual.userData.poseController?.update({...prey.pose,moving:true,delta,time:prey.swimTime,
          speedBodyLengths:rate,driveBodyLengths:rate,turnRate:0,cycle:prey.cycle});
        for(const mixer of prey.visual.userData.mixers??[])mixer.setTime(prey.swimTime);
      }
      if(creatures.get(active.cue.attacker.id)?.pose?.arriving&&clock-active.waitStart<STRIKE_ARRIVAL_WAIT)return;
      begin(creatures,clock);
    }
    const {cue,pass,actors,approach}=active;
    const victim=creatures.get(cue.prey.id);
    if(victim){victim.group.visible=false;if(victim.crevice)victim.crevice.object.visible=false;}
    if(!actors)return;
    const age=clock-active.clock,attackAge=age-(approach?.duration??0),s=pass(attackAge,approach?.duration??0);
    if(approach&&age<approach.duration){
      const exit=approach.sample(age);
      s.source.copy(exit.source);s.direction.copy(exit.direction);s.speed=exit.speed;
      s.acceleration.copy(exit.acceleration);
      s.phase=exit.phase;s.attackerVisible=true;
    }
    if(s.phase==='complete'){finish();return;}
    if(!active.alarmed&&attackAge>=.39){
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
      if(!i){
        (actor.lastVelocity??=new T.Vector3()).copy(travel).multiplyScalar(s.speed);
        (actor.lastAcceleration??=new T.Vector3()).copy(s.acceleration);
      }
      animate(actor,travel,i?s.preySpeed:s.speed,i?s.bite:s.size,delta);
    }
  }
  return {sync,update,finish,clear,owns,rejoining:id=>returning.has(id)};
}
