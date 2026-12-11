import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as layouts from './printPlan.mjs';
import { PRINT_LAYOUT, BACK_TEMPLATE, V11_PRINT_LAYOUT, V11_BACK_TEMPLATE, resolvePrintTemplates, createManufacturingManifest, preflightPrintAssets, verifyManifest } from './printPlan.mjs';
import { CUTTER_LAYOUT_V11, CUTTER_LAYOUT_V12, backgroundsForLayout } from './backdrops.mjs';
import { contentHash, buildPrintingCatalog } from './boosters.mjs';
import { validateRelease } from './integration.mjs';
import { createHoloBatch, verifyHoloBatch } from './holoBatch.mjs';
import { sheetMarginLabels } from './sheetMarginLabels.mjs';
import { conditionOutputMapping, fixedSheetOutputPositions } from './sourceGeometry.mjs';
import { buildSourceMap, checkCutterTemplates, validateCutterTemplate } from '../../../scripts/manufacturing/sync-figma.mjs';
const read=async relative=>JSON.parse(await readFile(new URL(relative,import.meta.url),'utf8'));
const fixture=await read('../../../scripts/manufacturing/fixtures/grid-template-dec10.json');
const pinned=await read('./test-fixtures/layout-hashes-through-v11.json');
const templates={version:CUTTER_LAYOUT_V12,fronts:PRINT_LAYOUT,backs:BACK_TEMPLATE};
const front={...PRINT_LAYOUT,version:CUTTER_LAYOUT_V12},back={...BACK_TEMPLATE,version:CUTTER_LAYOUT_V12};
const documentFor=t=>structuredClone(fixture.documents[t.nodeId]);
const setList=await read('../../data/gallery-set-list.json'),gallery=await read('../../data/gallery-images.json'),holos=await read('../../../scripts/manufacturing/figma-holo-sources.json'),catalog=buildPrintingCatalog(setList,gallery);
const mockAsset=(nodeId,width=2550,height=3300)=>({nodeId,width,height,sha256:'b'.repeat(64),path:'manufacturing/sha256/'+'b'.repeat(64)+'.png'});
const releaseFor=selected=>validateRelease({releaseId:'v12-test',figmaVersion:'fixture',catalog,printTemplates:selected,assets:{...Object.fromEntries(catalog.map(c=>[c.printingId,mockAsset('card',750,1050)])),...Object.fromEntries(Object.values(backgroundsForLayout(selected.version)).map(b=>[b.assetId,mockAsset(b.nodeId)]))}});
const manifestFor=(release,productId='reef-dive-pack',randomIndex=()=>0)=>createManufacturingManifest({request:{orderId:'v12-order',orderNumber:'STOCK-0123456789ABCDEF0123456789ABCDEF',items:[{productId,quantity:1}]},catalog,artworkRelease:release.releaseId,printTemplates:release.printTemplates,randomIndex,jobKind:'stock',now:'2026-12-11T02:10:20.000Z'});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('V12 uses the measured front XY and preserves every historical layout hash',()=>{
 for(const[name,hash]of Object.entries(pinned))assert.equal(contentHash(layouts[name]),hash,name);
 assert.deepEqual(PRINT_LAYOUT.grid,{...V11_PRINT_LAYOUT.grid,x:63,y:63});
 const grid=fixture.documents[front.nodeId].children[1],origin=grid.relativeTransform;
 assert.deepEqual([origin[0][2],origin[1][2]],[63,63]);
 PRINT_LAYOUT.positions.forEach((p,index)=>{
  const expectedX=63+(index%3)*2330/3+(2330/3-738.5999755859375)/2;
  const expectedY=63+Math.floor(index/3)*3170/3+(3170/3-1034.4000244140625)/2;
  assert.ok(Math.abs(p.x-expectedX)<0.001);assert.ok(Math.abs(p.y-expectedY)<0.001);
  near(p.x-V11_PRINT_LAYOUT.positions[index].x,8);near(p.y-V11_PRINT_LAYOUT.positions[index].y,63-77.83999633789062);
 });
 assert.equal(BACK_TEMPLATE,V11_BACK_TEMPLATE);
 assert.deepEqual(backgroundsForLayout(CUTTER_LAYOUT_V12),backgroundsForLayout(CUTTER_LAYOUT_V11));
 const result=resolvePrintTemplates(templates);assert.deepEqual(result.holoLayout,result.layout);assert.deepEqual(result.holoBackTemplate,result.backTemplate);
});

test('V12 full REST fixture validates empty grid, revised water XY and unchanged Canon geometry',()=>{
 assert.equal(fixture.version,'2431541584225835023');
 for(const t of[front,back])assert.deepEqual(validateCutterTemplate(documentFor(t),t),t.positions);
 const source=buildSourceMap(setList,gallery,holos);assert.deepEqual(resolvePrintTemplates(source.templates),resolvePrintTemplates(templates));
 const node=documentFor(front);assert.deepEqual(node.children[1].children,[]);
 assert.deepEqual(node.children[0].children[1].relativeTransform,[[1,0,61],[0,1,60]]);
 assert.deepEqual(fixture.documents['4317:8435'],node.children[0]);
 assert.equal(source.sources.find(s=>s.id==='print-template-front-background').nodeId,'4317:8435');
 assert.deepEqual(validateCutterTemplate(documentFor(back),{...V11_BACK_TEMPLATE,version:CUTTER_LAYOUT_V11}),BACK_TEMPLATE.positions);
 assert.throws(()=>validateCutterTemplate(node,V11_PRINT_LAYOUT),/Cutter template/);
});

test('V12 source sync reads both parent templates at the pinned snapshot',async()=>{
 let calls=0;await checkCutterTemplates(async route=>{calls++;const u=new URL(route,'https://api.figma.com/v1/');
 assert.equal(u.searchParams.get('version'),fixture.version);assert.equal(u.searchParams.get('geometry'),'paths');assert.equal(u.searchParams.get('ids'),[front.nodeId,back.nodeId].join(','));
 return{version:fixture.version,lastModified:fixture.lastModified,nodes:Object.fromEntries([front,back].map(t=>[t.nodeId,{document:documentFor(t)}]))};
 },{fileKey:front.fileKey,templates},fixture.version);assert.equal(calls,1);
});

for(const[label,mutate]of[
 ['old grid X',n=>{n.children[1].relativeTransform[0][2]=55;}],
 ['old grid Y',n=>{n.children[1].relativeTransform[1][2]=77.83999633789062;}],
 ['old water X',n=>{n.children[0].children[1].relativeTransform[0][2]=53;}],
 ['old water Y',n=>{n.children[0].children[1].relativeTransform[1][2]=66;}],
 ['changed grid size',n=>{n.children[1].size.y+=1;}],
 ['unequal tracks',n=>{n.children[1].gridRowsSizing='1fr 2fr 1fr';}],
 ['rotated grid',n=>{n.children[1].relativeTransform[1][0]=0.1;}],
 ['unexpected hidden guide',n=>{n.children[1].children=[{id:'unreviewed',type:'RECTANGLE',visible:false}];}],
 ['missing child metadata',n=>{delete n.children[1].children;}],
])test('V12 rejects '+label,()=>{const node=documentFor(front);mutate(node);assert.throws(()=>validateCutterTemplate(node,front),/Cutter template/);});

test('V12 preserves saved draws and holo contents while new fronts use the measured coordinates',()=>{
 const oldRelease=releaseFor({version:CUTTER_LAYOUT_V11,fronts:V11_PRINT_LAYOUT,backs:V11_BACK_TEMPLATE}),freshRelease=releaseFor(templates);
 for(const productId of['reef-dive-pack','deep-dive-pack','oceanic-dive-pack']){
  const old=manifestFor(oldRelease,productId),fresh=manifestFor(freshRelease,productId),before=JSON.stringify(old);
  assert.deepEqual(fresh.sheets[0].slots.map(s=>s.printingId),old.sheets[0].slots.map(s=>s.printingId));
  assert.equal(preflightPrintAssets(fresh,freshRelease).ready,true);assert.equal(preflightPrintAssets(old,oldRelease).ready,true);verifyManifest(old);assert.equal(JSON.stringify(old),before);
  for(let i=0;i<9;i++){near(fresh.sheets[0].slots[i].x-old.sheets[0].slots[i].x,8);near(fresh.sheets[0].slots[i].y-old.sheets[0].slots[i].y,63-77.83999633789062);}
 }
 const holo=catalog.find(c=>c.set==='reef'&&c.rarity==='Holo Rare');const batch=createHoloBatch({release:freshRelease,selections:[{printingId:holo.printingId,quantity:10}]});assert.deepEqual(batch.layout,PRINT_LAYOUT);assert.deepEqual(batch.backTemplate,resolvePrintTemplates(templates).backTemplate);assert.equal(verifyHoloBatch(batch,freshRelease).batchHash,batch.batchHash);
 const bad={...freshRelease,printTemplates:{...templates,fronts:V11_PRINT_LAYOUT}};let draws=0;assert.throws(()=>manifestFor(bad,'reef-dive-pack',()=>{draws++;return 0;}),/geometry|template/);assert.equal(draws,0);
});

test('V12 Conditions translates reviewed insets and leaves rear mapping untouched',()=>{
 for(const id of ['sheet-conditions-1','sheet-conditions-2']){
  const mapping=conditionOutputMapping(id),asset={outputPositions:mapping.outputPositions,sourceGeometry:{mode:'mapped-grid-letter',outputReferenceBounds:mapping.outputReferenceBounds}};
  const before=JSON.stringify(asset),old=fixedSheetOutputPositions(asset,V11_PRINT_LAYOUT),fresh=fixedSheetOutputPositions(asset,PRINT_LAYOUT);
  for(let i=0;i<9;i++){near(fresh[i].x-old[i].x,8);near(fresh[i].y-old[i].y,63-77.83999633789062);assert.deepEqual({...fresh[i],x:old[i].x,y:old[i].y},old[i]);}
  assert.deepEqual(fixedSheetOutputPositions(asset,{...BACK_TEMPLATE,version:CUTTER_LAYOUT_V12}),fixedSheetOutputPositions(asset,{...V11_BACK_TEMPLATE,version:CUTTER_LAYOUT_V11}));
  assert.equal(JSON.stringify(asset),before);
 }
});

test('V12 labels stay outside the shifted water and cards within the clear staple-free middle margin',()=>{
 const release=releaseFor(templates),manifest=manifestFor(release),sheet=manifest.sheets[0];
 const water=documentFor(front).children[0].children[1],waterRight=water.relativeTransform[0][2]+water.size.x;
 for(const side of ['fronts','backs'])for(const label of sheetMarginLabels(manifest,release,sheet.sheetId,side)){
  assert.ok(label.bounds.y>=800&&label.bounds.y+label.bounds.height<=2500);
  if(side==='fronts')assert.ok(label.bounds.x>=waterRight+16);
  else assert.ok(label.bounds.x+label.bounds.width<=BACK_TEMPLATE.grid.x-16);
 }
 assert.equal(sheetMarginLabels(manifest,release,sheet.sheetId,'fronts').length,2);
});
