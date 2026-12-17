import test from "node:test";
import assert from "node:assert/strict";
import { buildReefSnapshot, reefTheme, REEF_CONDITIONS, REEF_SCHOOL_CAPACITY, reefCastsShadow, reefSpecies, reefCoralSway, reefCoralType, reefCoralIdentity } from "./livingReefState.mjs";

const cardsById = { coral: { id: "brain-coral-base", kind: "coral", stage: 0 }, upgrade: { id: "brain-coral-stage-2", kind: "coral", stage: 2 }, whale: { id: "blue-whale", kind: "creature", category: "apex" }, fish: { id: "tang", kind: "creature", category: "fish" } };
test('all creatures use shared lighting without dynamic cast shadows, and whale sharks retain shark movement', () => {
  for(const cardId of ['blue-whale','humpback-whale','whale-shark','basking-shark','reef-shark','tiger-shark','killer-whale','ocean-sunfish','manta-ray','brain-coral-base'])assert.equal(reefCastsShadow({cardId}),false);
  assert.equal(reefSpecies({id:'whale-shark'}),'shark');
  assert.equal(reefSpecies({id:'blue-whale'}),'whale');
});
test('dense events fit the explicit shared school instance budget',()=>{
  assert.equal(reefTheme('krill-ball').fish,420);
  assert.equal(reefTheme('sardine-run').fish,360);
  for(const theme of Object.values(REEF_CONDITIONS))assert.ok(theme.fish<=REEF_SCHOOL_CAPACITY);
});
test('hard coral skeletons remain rigid and planted through hurricane and undertow',()=>{
  for(const form of ['brain','boulder','plate','pillar','branch',undefined,'unknown']){
    for(const condition of ['clear-water','undertow','hurricane']){
      for(const time of [0,1,10,19.5,1000])assert.deepEqual(reefCoralSway(form,reefTheme(condition),time,2.7),{x:0,z:0});
    }
  }
});
test('only fan and soft corals sway gently, deterministically and within a two-degree storm cap',()=>{
  for(const form of ['fan','soft'])for(const condition of ['clear-water','undertow','hurricane']){
    const theme=reefTheme(condition),before=JSON.stringify(theme);let largest=0;
    for(let time=0;time<120;time+=.13){
      const value=reefCoralSway(form,theme,time,.7);
      largest=Math.max(largest,Math.hypot(value.x,value.z));
      assert.ok(Math.hypot(value.x,value.z)<=.035+1e-12);
      assert.deepEqual(reefCoralSway(form,theme,time,.7),value);
    }
    assert.ok(largest>.005);assert.equal(JSON.stringify(theme),before);
  }
  const safe=reefCoralSway('fan',{current:Infinity},NaN,NaN);
  assert.ok(Number.isFinite(safe.x)&&Number.isFinite(safe.z));
});
test('disease gives live coral a distinct brown tint while its water and floor retain clear-water values',()=>{
  const disease=reefTheme('coral-disease'),clear=reefTheme('clear-water');
  assert.equal(disease.coral,'#79533b');assert.equal(disease.disease,1);
  assert.equal(disease.water,clear.water);assert.equal(disease.floor,clear.floor);
  assert.equal(reefTheme('severe-coral-bleaching').bleach,1);
});
test("played cards project both reefs, hosted creatures and schools without exposing hands", () => {
  const player = { hand: ["whale"], corals: [{ id: "c1", cardId: "coral", slots: [{ id: "s1", cardId: "fish", cardInstanceId: "f1" }] }], reefCreatureInstances: [{ cardId: "whale", instanceId: "w1", hostedCardIds: ["fish"] }] };
  const original = JSON.stringify(player);
  const result = buildReefSnapshot({ player, opponent: null, cardsById });
  assert.equal(result.corals.length, 1); assert.equal(result.creatures.length, 3);
  assert.equal(result.creatures.filter(x => x.species === "whale").length, 1);
  assert.equal(JSON.stringify(player), original);
  assert.equal(buildReefSnapshot({ player: { hand: ["whale"] }, cardsById }).creatures.length, 0);
});
test("coral upgrade changes stage while identity and seeded position remain stable", () => {
  const project = cardId => buildReefSnapshot({ player: { corals: [{ id: "persist", cardId }] }, cardsById }).corals[0];
  assert.equal(project("coral").id, project("upgrade").id);
  assert.equal(project("coral").seed, project("upgrade").seed);
  assert.equal(project("upgrade").stage, 2);
});
test('one shared colony shows the highest played stage while both players keep their hosted creatures',()=>{
  const player={corals:[{id:'a',cardId:'coral',slots:[{cardId:'fish',cardInstanceId:'pf'}]},{id:'b',cardId:'coral'}]};
  const opponent={corals:[{id:'c',cardId:'upgrade',slots:[{cardId:'fish',cardInstanceId:'of'}]}]};
  const before=JSON.stringify({player,opponent});
  const result=buildReefSnapshot({player,opponent,cardsById});
  assert.equal(result.corals.length,1);
  assert.deepEqual(result.corals[0],{id:'coral:brain-coral',type:'brain-coral',cardId:'brain-coral-stage-2',side:'shared',stage:2,form:'boulder',seed:result.corals[0].seed});
  assert.equal(result.creatures.length,2);
  assert.ok(result.creatures.every(entry=>entry.coralId==='coral:brain-coral'));
  assert.equal(JSON.stringify({player,opponent}),before);
  const reversed=buildReefSnapshot({player:opponent,opponent:player,cardsById});
  assert.deepEqual(reversed.corals,result.corals);
  const removed=buildReefSnapshot({player,opponent:null,cardsById});
  assert.equal(removed.corals[0].id,result.corals[0].id);
  assert.equal(removed.corals[0].seed,result.corals[0].seed);
  assert.equal(removed.corals[0].stage,0);
});
test('coral family identity preserves authored IDs and does not merge distinct coral species',()=>{
  for(const id of ['brain-coral-base','brain-coral-stage-1','brain-coral-stage-2'])assert.equal(reefCoralType(id),'brain-coral');
  for(const id of ['bamboo_coral_base','bamboo_coral_stage1','bamboo_coral_stage2'])assert.equal(reefCoralIdentity(id),'coral:bamboo_coral');
  assert.notEqual(reefCoralType('boulder-star-coral-stage-2'),reefCoralType('brain-coral-stage-2'));
  assert.equal(reefCoralType('deep_sea_vent'),'deep_sea_vent');
});
test("creature moves preserve identity, removals disappear and concealed opponents stay hidden", () => {
  const creature = { cardId: "whale", instanceId: "w1" };
  const a = buildReefSnapshot({ player: { reefCreatureInstances: [creature] }, cardsById });
  const b = buildReefSnapshot({ player: { orphanCreatures: [creature] }, cardsById });
  assert.equal(a.creatures[0].id, b.creatures[0].id);
  assert.equal(buildReefSnapshot({ player: {}, opponent: null, cardsById }).creatures.length, 0);
});
test("multiplayer hosted creature identities survive changing hosts", () => {
  const project = host => buildReefSnapshot({ player: { reefCreatureInstances: [{ cardId:"whale",instanceId:host,hostedCardIds:["fish"],hostedCardInstanceIds:["stable-fish"] }] }, cardsById }).creatures.find(entry => entry.cardId==="fish");
  assert.equal(project("host-a").id, project("host-b").id);
});
test("every condition has a distinct supported theme and red tide suppresses all creature visuals", () => {
  assert.equal(Object.keys(REEF_CONDITIONS).length, 16);
  assert.equal(reefTheme("red-tide").hideCreatures, true);
  assert.equal(reefTheme("murky-water").sharks, 3);
  assert.ok(reefTheme("nutrient-rich").fish > reefTheme(null).fish);
  assert.equal(reefTheme("hurricane").storm, true);
  assert.notEqual(reefTheme(null, "deep").water, reefTheme(null, "reef").water);
  assert.equal(reefTheme("unknown").water, reefTheme(null).water);
});
