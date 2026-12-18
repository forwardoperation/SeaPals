import { test, expect } from '@playwright/test';
import { cardsById, friendFixture } from '../../../src/app/api/players/matches/tests/fixture.mjs';
import { applyFriendAction, createFriendGame } from '../../../src/lib/friendMatchGame.mjs';
import { matchSessions, startMatch } from './match-sessions.mjs';

const source={id:'strike-source-shark',cardId:'reef-shark'};
const target={id:'strike-target-clown',cardId:'clownfish'};
// A second copy ensures removing one instance does not remove every card with
// the same catalog id. Scene identity is side + canonical board instance id.
const bystander={id:'strike-bystander-clown',cardId:'clownfish'};
const sceneIds={source:`player:${source.id}`,target:`opponent:${target.id}`,bystander:`opponent:${bystander.id}`};

function opening(decks){
  let game=createFriendGame(decks,cardsById,()=>.25);
  game.conditions=['clear-water'];
  for(const seat of [0,1]){
    const base=game.players[seat].hand.find(id=>cardsById[id]?.kind==='coral'&&id.endsWith('-base'));
    expect(base).toBeTruthy();
    game=applyFriendAction(game,seat,{type:'play',cardId:base},cardsById);
    game=applyFriendAction(game,seat,{type:'finishSetup'},cardsById);
  }
  while(game.phase==='Choose')game=applyFriendAction(game,game.turn,{type:'draw',pile:'pals'},cardsById);
  Object.assign(game,{turn:0,phase:'Build',draws:0,pending:[],lastRoll:null});
  return game;
}

test('an online destroyed result plays one reef strike then Continue restores the board without another move',async({page,baseURL},info)=>{
  test.setTimeout(100000);
  const origin=new URL(baseURL);
  expect(['127.0.0.1','localhost','[::1]']).toContain(origin.hostname);
  const fixture=await friendFixture({createGame:opening});
  const moves=[],errors=[];
  try{
    // The fixture routes below answer all account/match APIs in memory. Any
    // unmatched remote request is blocked, including an accidental real API.
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(['http:','https:'].includes(url.protocol)&&url.origin!==origin.origin)return route.abort('blockedbyclient');
      return route.fallback();
    });
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{
      if(request.method()==='POST'&&request.url().includes('/api/players/matches'))moves.push(request.postDataJSON());
    });
    await page.emulateMedia({reducedMotion:'no-preference'});
    const screen=await startMatch(fixture),id=screen.split('/')[1],{connect,views}=matchSessions(fixture,baseURL);
    await connect(page,0,screen);
    await page.locator('[data-compact-condition-continue]').click();
    await expect(page.locator('.seapals-compact-turn-guard')).toHaveCount(0,{timeout:15000});
    const scene=page.locator('[data-living-reef-scene]'),host=scene.locator('[data-scene-condition]'),board=page.locator('#seapals-game-interface');
    await expect(scene).toHaveAttribute('data-reef-status','ready',{timeout:20000});
    await expect(board).toBeVisible();
    if(info.project.name.includes('webkit')){
      await page.getByRole('button',{name:'Camera and scene options',exact:true}).click();
      await page.getByRole('combobox',{name:'View',exact:true}).selectOption('platform');
      await page.getByRole('button',{name:'Close scene options',exact:true}).click();
      await expect(host).toHaveAttribute('data-camera-view','platform');
      await expect(host).toHaveAttribute('data-transition','idle');
    }
    const {rows:[row]}=await fixture.db.query('select game from player_matches where id=$1',[id]);
    const game=row.game;
    for(const [seat,entry] of [[0,source],[1,target],[1,bystander]]){
      expect(cardsById[entry.cardId]?.kind).toBe('creature');
      game.players[seat].board.push({...entry,health:40,maxHealth:40,entered:game.round});
    }
    const update=()=>fixture.db.query('update player_matches set game=$1,revision=revision+1 where id=$2',[JSON.stringify(game),id]);
    await update();
    await expect(scene).toHaveAttribute('data-reef-creatures','3',{timeout:20000});
    const visibleIds=async()=>JSON.parse(await host.getAttribute('data-water-column')??'[]').map(entry=>entry.id);
    await expect.poll(async()=>{const ids=await visibleIds();return Object.values(sceneIds).every(id=>ids.includes(id));},{timeout:20000}).toBe(true);
    // Exercise a predator already on its normal route, not the first frame
    // of an entrance after the fixture adds the creatures.
    await expect(host).toHaveAttribute('data-arrivals','0',{timeout:25000});
    await expect(scene).not.toHaveAttribute('data-entry-active','true');
    const before=views.get(page).revision;
    await page.screenshot({path:info.outputPath('attack-before.png')});

    await scene.evaluate(parent=>{
      const canvasHost=parent.querySelector('[data-scene-condition]');
      const history=window.__reefAttackHistory={phases:[],activity:[]};
      const record=()=>{
        const time=performance.now(),phase=canvasHost.getAttribute('data-reef-strike')??'',active=parent.getAttribute('data-strike-active')==='true';
        if(history.phases.at(-1)?.value!==phase)history.phases.push({value:phase,time});
        if(history.activity.at(-1)?.value!==active)history.activity.push({value:active,time});
      };
      const observer=new MutationObserver(record);
      observer.observe(parent,{attributes:true,subtree:true,attributeFilter:['data-reef-strike','data-strike-active']});
      window.__reefAttackObserver=observer;record();
    });
    // A committed server result: catalog identities name the cards; instance
    // identities locate the two actual public creatures before target removal.
    game.players[1].board=game.players[1].board.filter(entry=>entry.id!==target.id);
    game.players[1].discard.push(target.cardId);
    game.lastRoll={sequence:(game.lastRoll?.sequence??0)+1,successful:true,attackerSeat:0,
      attackerId:source.cardId,targetId:target.cardId,attackerInstanceId:source.id,targetInstanceId:target.id,
      attackDice:'D6',defenseDice:'D6',attackNatural:6,defenseNatural:1,attackTotal:6,defenseTotal:1,outcome:'Destroyed'};
    await update();
    await expect(scene).toHaveAttribute('data-strike-active','true',{timeout:20000});
    await expect(page.locator('[data-combat-result-checkpoint]')).toBeHidden();
    await expect(page.locator('#seapals-game-interface')).toBeHidden();
    await expect(host).toHaveAttribute('data-reef-strike','departing');
    await expect(host).toHaveAttribute('data-reef-strike-target','resident');
    await page.screenshot({path:info.outputPath('attack-departure.png')});
    await expect(host).toHaveAttribute('data-reef-strike','approach');
    await page.screenshot({path:info.outputPath('attack-pass.png')});
    await expect.poll(()=>page.evaluate(()=>window.__reefAttackHistory.phases.some(item=>item.value==='complete')),{timeout:10000}).toBe(true);
    await expect(scene).not.toHaveAttribute('data-strike-active','true',{timeout:5000});
    const checkpoint=page.locator('[data-combat-result-checkpoint]');
    await expect(checkpoint).toBeVisible();
    await expect(checkpoint.locator('[data-combat-result-continue]')).toBeEnabled();
    await expect.poll(()=>views.get(page).revision).toBe(before+1);
    expect(views.get(page).game.players[1].board.some(entry=>entry.id===target.id)).toBe(false);
    expect(views.get(page).game.players[1].board.some(entry=>entry.id===bystander.id)).toBe(true);

    const history=await page.evaluate(()=>window.__reefAttackHistory);
    const phases=history.phases.map(item=>item.value).filter(Boolean);
    expect(phases).toEqual(['departing','turning','approach','contact','complete']);
    const starts=history.activity.filter(item=>item.value===true);
    expect(starts).toHaveLength(1);
    const end=history.activity.find(item=>!item.value&&item.time>starts[0].time);
    expect(end).toBeTruthy();
    const activeMilliseconds=end.time-starts[0].time;
    expect(activeMilliseconds).toBeGreaterThanOrEqual(3200);
    expect(activeMilliseconds).toBeLessThan(8000);
    await info.attach('reef-strike-timeline',{body:JSON.stringify({...history,activeMilliseconds,sceneIds},null,2),contentType:'application/json'});
    await expect(checkpoint).toBeInViewport({ratio:.98});
    await expect(checkpoint.locator('[data-combat-result-continue]')).toBeInViewport();
    await expect(checkpoint.locator('[data-combat-total]')).toHaveText(['6','1']);
    const shell=await page.locator('main[data-reef-scene-ready]').boundingBox();
    expect((await checkpoint.boundingBox()).y).toBeGreaterThan(shell.y+shell.height*.4);
    await page.screenshot({path:info.outputPath('attack-result.png')});
    expect(moves).toEqual([]);
    await checkpoint.locator('[data-combat-result-continue]').click();
    await expect(checkpoint).toHaveCount(0);
    await expect(board).toBeVisible();
    await expect(board).not.toHaveAttribute('inert','');
    await expect(scene).not.toHaveAttribute('data-strike-active','true');
    await expect(scene).toHaveAttribute('data-reef-creatures','2');
    await expect.poll(async()=>(await visibleIds()).includes(sceneIds.target)).toBe(false);
    expect(moves).toEqual([]);
    expect(views.get(page).revision).toBe(before+1);
    expect(errors).toEqual([]);
    await page.screenshot({path:info.outputPath('attack-board-returned.png')});

    // Surviving an attack cannot fire the replay even if a previous kill
    // in this match used the same two catalog IDs.
    game.lastRoll={...game.lastRoll,sequence:game.lastRoll.sequence+1,targetInstanceId:bystander.id,successful:false,outcome:'Regenerated'};
    await update();await expect(checkpoint).toBeVisible({timeout:15000});
    await expect(scene).not.toHaveAttribute('data-strike-active','true');
    expect(await page.evaluate(()=>window.__reefAttackHistory.activity.filter(x=>x.value).length)).toBe(1);
    await checkpoint.locator('[data-combat-result-continue]').click();
    await expect(checkpoint).toHaveCount(0);
    game.players[1].board=game.players[1].board.filter(entry=>entry.id!==bystander.id);
    game.players[1].discard.push(bystander.cardId);
    game.lastRoll={...game.lastRoll,sequence:game.lastRoll.sequence+1,successful:true,outcome:'Destroyed'};
    await update();
    const skip=page.getByRole('button',{name:'Skip to results'});
    await expect(skip).toBeVisible({timeout:15000});await skip.click();
    await expect(skip).toHaveCount(0);await expect(checkpoint).toBeVisible();
    await checkpoint.locator('[data-combat-result-continue]').click();
    await expect(board).toBeVisible();expect(moves).toEqual([]);expect(errors).toEqual([]);
  }finally{
    await page.evaluate(()=>window.__reefAttackObserver?.disconnect()).catch(()=>{});
    await fixture.db.close();
  }
});
