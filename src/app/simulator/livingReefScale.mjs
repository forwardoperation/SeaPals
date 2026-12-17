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
