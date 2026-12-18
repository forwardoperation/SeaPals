// Display spans in scene metres. On the normalized reef manta, 1.79 of 2
// units span the wings. On the sunfish, 1.31 of 2 units span nose to tail.
// The smallest fish get a modest visibility boost in the overhead camera.
const spans = {
  'cleaner-wrasse':.18, clownfish:.09, 'sargeant-major':.21, 'blue-tang':.27,
  'spotfin-butterflyfish':.22, 'longhorn-cowfish':.27, 'picasso-triggerfish':.30,
  'bluestriped-grunt':.32, 'spanish-hogfish':.40, 'box-jellyfish':.84, lionfish:.27, 'porcupine-fish':.63,
  'fairy-parrotfish':.35,'spectacled-parrotfish':.48,'queen-angelfish':.38,'french-angelfish':.41,
  'goliath-grouper':1.56,'great-barracuda':1.62,'barracuda-oceanic':1.62,
  'reef-shark':1.85,'nurse-shark':2.55,'bull-shark':3.25,hammerhead:4.1,'tiger-shark':4.8,
  'great-white':6,'thresher-shark':5.6,'basking-shark':9,'whale-shark':11,
  'manta-ray':3.4,'oceanic-manta-ray':6.7,'ocean-sunfish':3.96,
  'bottlenose-dolphin':3.05,'spinner-dolphins':2.15,'pilot-whale-oceanic':5.5,
  'killer-whale-oceanic':7.6,'sperm-whale':15.5,
  // Presentation spans for the Oceanic and Deep rigs. Tiny specimens are
  // enlarged for readability. Long squid spans include their tentacles.
  'shortfin-mako-shark':3.25,'bluefin-tuna':2.65,swordfish:3.4,'black-marlin':3.8,
  remora:.72,'blue-shark-oceanic':2.8,'silky-shark':2.55,'galapagos-shark':2.85,
  'oceanic-whitetip-shark':3.1,'yellowfin-tuna':1.72,sailfish:3.25,wahoo:1.55,
  'loggerhead-sea-turtle':1.25,'mahi-mahi':1.32,'king-mackerel':1.25,tripletail:.76,
  'blue-sea-dragon':.20,'man-o-war':1.77,'african-pompano':.93,'yellowtail-amberjack':1.36,
  needlefish:.79,'bluefin-tuna-juvenile':.76,'flying-fish':.37,bluefish:.74,
  'bonito-tuna':.83,'crevalle-jack':.95,halfbeak:.36,'frigate-tuna':.57,
  lookdown:.46,pompano:.54,'ocean-triggerfish':.51,'market-squid':.38,
  'megamouth-shark':5.3,'colossal-squid':7.3,'giant-phantom-jelly':4.8,
  'giant-squid':9.4,'greenland-shark':4.9,'goblin-shark':3.65,'vampire-squid':.42,
  'barrel-eye-fish':.26,coelacanth:1.68,'frilled-shark':1.76,'humpback-anglerfish':.34,
  'dumbo-octopus':.43,'peacock-squid':.38,'deep-sea-skate':1.27,chimera:1.18,
  'cookie-cutter-shark':.52,'gulper-eel':.98,'black-swallower':.27,bristlemouth:.18,
  'fangtooth-fish':.24,owlfish:.29,'pacific-grenadier':.93,viperfish:.37,
  'deep-cucumber':.42,'deep-sea-jelly':.94,'giant-red-shrimp':.38,hatchetfish:.24,
  'bloody-belly-comb-jelly':.32,
};

export function swimmerScale(entry,view,width) {
  // Every GLB is normalized to a span of two, with local origin at its centre.
  if(entry.cardId==='blue-whale')return view==='platform'?15:width*.56;
  const span=spans[entry.cardId];
  if(span){
    const size=span*(.96+.08*(entry.seed??.5));
    return (view==='top-down' && span<.7 ? .25+.68*size : size)*.5;
  }
  return entry.large?3.3:entry.species==='shark'?2.4:.55+(entry.seed??.5)*.25;
}
