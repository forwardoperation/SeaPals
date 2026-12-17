import {reefCoralType,reefCoralForm,reefHash} from './livingReefState.mjs';
import {coralDimensions,REEF_CORAL_METRES} from './livingReefCalibration.mjs';
import {maximumCoralGrowth,fitCoralGrowth} from './livingReefCoralGrowth.mjs';

// Dimensions of the delivered owned models. These keep the initial loading
// placeholder and the eventual GLB on exactly the same growth schedule.
const sourceDimensions={
  'brain-coral':[REEF_CORAL_METRES.boulder],
  'staghorn-coral':[REEF_CORAL_METRES.branch],
  'pillar-coral':[{diameter:.5966164268079373,height:1.1489142471596938}],
  'lettuce-coral':[{diameter:.9341962670664017,height:.7956974702645883}],
  'clubfinger-coral':[{diameter:.5966164268079373,height:.41345105605808874}],
  'boulder-star-coral':[{diameter:.5107761737519808,height:.3450793941209402}],
  'mustard-hill-coral':[{diameter:.5966164268079373,height:.27811629739683397}],
  'elkhorn-coral':[
    {diameter:.5966164268079373,height:.3189188258725331},
    {diameter:.5966164268079373,height:.49101409546303226},
    {diameter:.5966164268079373,height:.4774314599240445},
  ],
};

// Permanent roots sampled on the actual Moorea limestone. Caps were packed
// against all eight Stage2+habitat crowns in the narrow phone calibration,
// including arbitrary yaw, with a small margin. They do not depend on play
// order, player ownership, current stage, habitat presence or occupied count.
// Farther plants keep larger world spans; the near ones remain readable in
// the foreground. The source camera has the same vertical FOV in landscape.
const rows=[
  ['pillar-coral',[-.26,-.30],[5.13479,.19380,-.90662],.40099334716796875],
  ['staghorn-coral',[.26,-.30],[4.63807,.24607,-2.97232],.12806320190429688],
  // A mature elkhorn has a wider crown than the single-stage mounds. Reserve
  // this extra space from its base stage, rather than resizing its neighbours.
  ['elkhorn-coral',[-.26,-.10],[5.18122,.26087,-3.22208],.18718147277832031],
  ['clubfinger-coral',[.26,-.10],[5.90408,.16026,-.89187],.5435447692871094],
  ['lettuce-coral',[-.26,.10],[4.59037,.22662,-3.34137],.05094146728515625],
  ['mustard-hill-coral',[.26,.10],[4.93472,.23833,-2.88838],.17819976806640625],
  ['brain-coral',[-.26,.30],[5.47556,.25992,-2.64070],.31189727783203125],
  ['boulder-star-coral',[.26,.30],[4.81803,.25493,-3.42693],.10190963745117188],
  ['bamboo_coral',[0,-.30]],['black_coral',[0,-.10]],
  ['deep_mushroom',[0,.10]],['deep_sea_vent',[0,.30]],
];

export const REEF_CORAL_SLOTS=Object.freeze(rows.map(([type,overhead,platform,factor],index)=>{
  const maximum=maximumCoralGrowth(reefCoralForm({id:type}),sourceDimensions[type]??[]);
  return Object.freeze({type,index,overhead:Object.freeze(overhead),
    ...(platform?{platform:Object.freeze(platform),platformLimits:Object.freeze({diameter:maximum.diameter*factor*.96,height:maximum.height*factor*.96})}:{})});
}));
const slotByType=new Map(REEF_CORAL_SLOTS.map(slot=>[slot.type,slot]));
const extent=(n,fallback)=>Number.isFinite(n)&&n>0?n:fallback;
// Some species have a single card or only one upgrade. Let their last
// playable stage fill the same reserved space as a three-card species.
const lastStage={'pillar-coral':0,'staghorn-coral':0,'mustard-hill-coral':0,'lettuce-coral':1,'clubfinger-coral':1};

/** Keep the elkhorn fan broad in both the ledge and top-down cameras. This
 * angle is checked against the actual owned base/stage1/stage2 vertices. */
export function coralSlotYaw(entry) {
  const type=entry.type??reefCoralType(entry);
  return type==='elkhorn-coral'?.70:reefHash(`coral:${type}`)*Math.PI*2;
}

export function coralSlotPlacement(entry,{view='top-down',width=32,depth=48,floor}={}) {
  const type=entry.type??reefCoralType(entry),slot=slotByType.get(type);
  if(!slot||(view==='platform'&&!slot.platform))return null;
  const position=view==='platform'?slot.platform.slice():[slot.overhead[0]*extent(width,32),0,slot.overhead[1]*extent(depth,48)];
  const y=floor?.(position[0],position[2]);if(Number.isFinite(y))position[1]=y;
  return {type,index:slot.index,position};
}

export function coralSlotDimensions(entry,{view='top-down',width=32,depth=48,definitions=[],habitat=false}={}) {
  const type=entry.type??reefCoralType(entry),slot=slotByType.get(type),form=entry.form??reefCoralForm({id:type});
  const fallback=sourceDimensions[type]??[];
  const variants=definitions.filter(d=>d.cardIds?.some(id=>reefCoralType(id)===type));
  const exact=variants.find(d=>d.cardIds.includes(entry.cardId));
  const source=exact?.dimensionsMeters??fallback[Math.min(Math.max(0,Math.trunc(entry.stage)||0),fallback.length-1)];
  const maximum=maximumCoralGrowth(form,[...fallback,...variants.map(d=>d.dimensionsMeters)]);
  const stage=entry.stage??0;
  const finalStage=lastStage[type]??2;
  const dimensions=coralDimensions(form,stage,source,habitat);
  if(view==='platform'&&finalStage<2){
    const ratio=coralDimensions(form,2,source).diameter/coralDimensions(form,Math.max(stage,finalStage),source).diameter;
    dimensions.diameter*=ratio;dimensions.height*=ratio;
  }
  // A three-column reserve includes the four authored deep types, even if
  // their owned assets have not yet been assigned. Normal calibrated sizes
  // stay unchanged whenever they fit the cell.
  const cellDiameter=Math.min(extent(width,32)*.16,extent(depth,48)*.12);
  const limits=view==='platform'?slot?.platformLimits:{diameter:cellDiameter};
  return fitCoralGrowth(dimensions,maximum,limits);
}
