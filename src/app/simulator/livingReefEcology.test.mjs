import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { buildReefSnapshot, reefTheme } from './livingReefState.mjs';
import { reefPopulation, habitatAdded, habitatLight } from './livingReefEcology.mjs';
import { createReefMotion } from './livingReefMotion.mjs';

const project = (arena, player = {}, condition = null, extra = {}) => reefPopulation({
  arena, snapshot: buildReefSnapshot({ player, ...extra }), theme: reefTheme(condition, arena),
});
test('empty boards have no tang school, Blue Tang summons its own species and removing the card releases it', () => {
  const player = { reefCreatureInstances: [{ cardId:'blue-tang', instanceId:'t' }] };
  const cardsById = { 'blue-tang': { id:'blue-tang',kind:'creature' } };
  for (const arena of ['reef','deep','open-ocean']) assert.deepEqual(project(arena).schools, []);
  const result = project('reef', player, null, { cardsById });
  assert.deepEqual(result.schools.map(s => s.key), ['blue-tang-school']);
  assert.equal(result.snapshot.creatures[0].id,'player:t');
  assert.deepEqual(project('reef', { hand: ['blue-tang'] }, null, { cardsById }).schools, []);
  assert.equal(project('reef', player, 'red-tide', { cardsById }).schools.length,0);
});
test('played habitats celebrate once in their own arena and never while restoring or changing views', () => {
  for(const [arena,cardId] of [['reef','coral-reef'],['deep','abyss'],['open-ocean','open-ocean']]){
    const player={habitatInstances:[{instanceId:'stable',cardId}]};
    const before=project(arena), after=project(arena,player);
    assert.equal(habitatAdded(before,after),true);
    assert.equal(after.thriving,true);
    if(arena==='reef'){
      assert.equal(after.coralHabitat,true);
      assert.deepEqual(after.schools,[]);
      assert.deepEqual(after.snapshot.creatures,[]);
    }else assert.ok(after.schools.length);
    assert.equal(habitatAdded({...before,paused:true},after),false);
    assert.equal(habitatAdded(after,project(arena,player)),false);
    assert.equal(habitatAdded({...after,arena:'other'},after),false);
    assert.equal(project(arena==='deep'?'reef':'deep',player).thriving,false);
    assert.equal(project(arena,player,'red-tide').schools.length,0);
    assert.equal(project(arena,player,'red-tide').theme.jelly,0);
  }
  assert.equal(habitatLight(.58),1);assert.equal(habitatLight(2.7),0);
});
test('independent discount uses survive new weather, coexist within one budget and end at consumption', () => {
  const opponent={conditionDensityUses:{}}, player={conditionDensityUses:{}};
  const persistentConditionIds=['sardine-run'];
  const scene=condition=>project('reef',player,condition,{opponent,persistentConditionIds});
  assert.equal(scene('clear-water').theme.fish,360);
  player.conditionDensityUses['sardine-run']=true;
  assert.equal(scene('hurricane').theme.fish,180);
  persistentConditionIds.push('krill-ball');
  const mixed=scene('sardine-run');
  assert.deepEqual(mixed.schools.map(s=>s.key),['searealm-sardine-ball','searealm-krill-bloom']);
  assert.ok(mixed.theme.fish<=420);
  opponent.conditionDensityUses['sardine-run']=true;
  assert.equal(scene('clear-water').theme.fish,420);
  player.conditionDensityUses['krill-ball']=opponent.conditionDensityUses['krill-ball']=true;
  assert.deepEqual(scene('krill-ball').schools,[]);
});
test('replay snapshots keep one persistent root per species and retain every hosted animal',()=>{
  const corals=Array.from({length:30},(_,i)=>({cardId:'brain-coral-stage-'+(1+i%2),stage:1+i%2,id:'brain'+i,form:'boulder'}));
  corals.push({cardId:'lettuce-coral-base',stage:0,id:'lettuce',form:'plate'});
  const creatures=corals.map((c,i)=>({id:'fish'+i,cardId:'queen-angelfish',coralId:c.id}));
  const read=rows=>reefPopulation({arena:'reef',theme:reefTheme(null),snapshot:{corals:rows,creatures}}).snapshot;
  const all=read(corals);
  assert.deepEqual(all.corals.map(c=>c.cardId),['brain-coral-stage-2','lettuce-coral-base']);
  assert.equal(all.creatures.length,31);
  assert.ok(all.creatures.slice(0,30).every(c=>c.coralId==='coral:brain-coral'));
  assert.equal(all.creatures.at(-1).coralId,'coral:lettuce-coral');
  assert.deepEqual(read([...corals].reverse()),all);
  assert.deepEqual(read(corals.slice(1,2)).corals[0],all.corals[0]);
  assert.equal(creatures[0].coralId,'brain0');
});
test('a coral habitat grows the reef without adding, removing or replacing played animals',()=>{
  const cardsById={'brain-coral-base':{id:'brain-coral-base',kind:'coral'},'blue-tang':{id:'blue-tang',kind:'creature'}};
  const player={corals:[{id:'base',cardId:'brain-coral-base',slots:[{cardId:'blue-tang',cardInstanceId:'fish'}]}]};
  const before=project('reef',player,null,{cardsById});
  player.habitatInstances=[{cardId:'coral-reef',instanceId:'a'},{cardId:'coral-reef',instanceId:'b'}];
  const after=project('reef',player,null,{cardsById});
  assert.equal(before.coralHabitat,false);assert.equal(after.coralHabitat,true);
  assert.equal(after.snapshot.creatures[0].coralId,'coral:brain-coral');
  assert.deepEqual(after.snapshot.creatures,before.snapshot.creatures);
  assert.deepEqual(after.schools,before.schools);
});
test('new plays begin behind the lens, follow their velocity, bank and merge without a teleport',()=>{
  const camera=new T.PerspectiveCamera(102.68,393/852,.15,300);
  camera.position.set(4.32437,.44314,-3.8115);
  const f=new T.Vector3(.56822,.29571,.76791).normalize();camera.lookAt(camera.position.clone().add(f));camera.updateMatrixWorld();
  for(const [species,scale,distance,speed] of [['whale',15,62,2.4],['shark',3.3,30,1.9],['fish',.65,12,.7]]){
    const motion=createReefMotion({THREE:T});const object=new T.Group();
    motion.setRouteProfile({origin:[camera.position.x,0,camera.position.z],yaw:Math.atan2(-f.x,-f.z),
      creatures:{default:{center:[0,0,-distance],width:distance*1.5,depth:8,speed}}});
    // Follow the large swimmers for their whole, speed-limited approach.
    // The whale must cover a much longer distance than the small reef fish.
    let previous,wasEntering=true,visible=0,joins=0,seconds=10;
    for(let i=0;i<seconds*60;i++){
      const age=i/60;motion.update({moving:true,clock:age,delta:1/60});
      const pose=motion.updateCreature(object,{seed:.72,species,large:species!=='fish'},{age,scale,arrivalCamera:camera});
      if(i===0){
        assert.ok(object.position.clone().sub(camera.position).dot(f)<0);
        if(pose.arrivalDuration){
          assert.ok(pose.arrivalDuration>0&&pose.arrivalDuration<45);
          seconds=pose.arrivalDuration+1;
        }
      }
      const p=object.position.clone().project(camera);
      if(Math.abs(p.x)<1&&Math.abs(p.y)<1&&p.z<1&&p.z>-1&&pose.arriving)visible++;
      assert.ok(new T.Vector3(0,0,-1).applyQuaternion(object.quaternion).dot(pose.velocity.clone().normalize())>.99999);
      if(previous)assert.ok(previous.distanceTo(object.position)<.6);
      if(wasEntering&&!pose.arriving)joins++;
      wasEntering=pose.arriving;previous=object.position.clone();
    }
    assert.ok(visible>30,species);assert.equal(joins,1);motion.dispose();
  }
});
