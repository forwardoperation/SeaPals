import { test, expect } from "@playwright/test";
import { cardsById, friendFixture } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { applyFriendAction, createFriendGame } from "../../../src/lib/friendMatchGame.mjs";
import { matchSessions, startMatch } from "./match-sessions.mjs";

function opening(decks) {
  let game=createFriendGame(decks,cardsById,()=>.25);
  game.conditions=['clear-water'];
  for(const seat of [0,1]){
    const player=game.players[seat], base=player.hand.find(id=>cardsById[id]?.kind==='coral'&&id.endsWith('-base'));
    expect(base).toBeTruthy();
    game=applyFriendAction(game,seat,{type:'play',cardId:base},cardsById);
    game=applyFriendAction(game,seat,{type:'finishSetup'},cardsById);
  }
  while(game.phase==='Choose')game=applyFriendAction(game,game.turn,{type:'draw',pile:'pals'},cardsById);
  return game;
}

test('the online reef follows public card arrivals, matching habitats and each seat’s remaining use', async ({page,baseURL},info)=>{
  test.setTimeout(100000);
  const fixture=await friendFixture({createGame:opening});
  try {
    const screen=await startMatch(fixture),id=screen.split('/')[1];
    const {connect}=matchSessions(fixture,baseURL);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await connect(page,0,screen);
    await page.locator('[data-compact-condition-continue]').click();
    const scene=page.locator('[data-living-reef-scene]');
    await expect(scene).toHaveAttribute('data-reef-status','ready',{timeout:20000});
    const host=scene.locator('[data-scene-condition]');
    async function check(name,value) {
      await expect(host).toHaveAttribute('data-'+name,String(value),{timeout:18000});
    }
    await check('school-fish',0);
    await page.getByRole('button',{name:'Camera and scene options',exact:true}).click();
    await page.getByRole('combobox',{name:'View',exact:true}).selectOption('platform');
    await page.getByRole('button',{name:'Hide cards and explore your reef'}).click();
    await check('camera-view','platform');await check('transition','idle');
    const {rows:[row]}=await fixture.db.query('select game from player_matches where id=$1',[id]);
    const game=row.game,board=game.players[0].board;
    const update=()=>fixture.db.query('update player_matches set game=$1,revision=revision+1 where id=$2',[JSON.stringify(game),id]);
    const add=(cardId)=>board.push({cardId,id:'public-'+cardId,health:40,maxHealth:40,entered:game.round});
    add('blue-tang');await update();
    await check('school-model','blue-tang');await check('arrivals',1);
    await check('school-fish',24);
    const colonies=async()=>JSON.parse(await host.getAttribute('data-reef-colonies')??'[]');
    await expect.poll(async()=>(await colonies()).filter(c=>c.radius>0).length).toBeGreaterThan(0);
    const planted=await colonies();
    add('coral-reef');await update();
    await check('habitat-active',true);
    await check('coral-habitat',true);
    await expect.poll(async()=>(await colonies()).every(c=>{
      const initial=planted.find(site=>site.id===c.id);
      return initial&&c.radius>=initial.radius*1.14&&c.x===initial.x&&c.z===initial.z;
    }),{timeout:12500}).toBe(true);
    await check('habitat-light','0.000');
    await check('school-fish',24);
    await check('visible-creatures',25);
    await page.screenshot({path:info.outputPath('established-habitat.png')});
    board.splice(-2);game.persistent=['sardine-run'];await update();await check('school-fish',360);
    game.players[0].usedDiscounts['sardine-run']=true;await update();await check('school-fish',180);
    game.players[1].usedDiscounts['sardine-run']=true;await update();await check('school-fish',0);
    await check('habitat-active',false);
  }finally{await fixture.db.close();}
});
