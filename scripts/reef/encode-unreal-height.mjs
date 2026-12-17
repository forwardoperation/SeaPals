import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const report=JSON.parse(await readFile('artifacts/reef-calibration/depth-capture.json','utf8'));
if(report.status!=='complete')throw new Error('Depth capture is not complete');
const calibrationPath='public/models/reef/moorea-calibration.json';
const calibration=JSON.parse(await readFile(calibrationPath,'utf8'));
const fields={};
for(const frame of report.frames){
  const raw=await readFile(frame.rawPath), count=frame.width*frame.height;
  if(raw.length!==count*4)throw new Error('Wrong float depth size');
  const heights=new Float32Array(count);
  let min=Infinity,max=-Infinity;
  for(let i=0;i<count;i++){
    const depth=raw.readFloatLE(i*4);
    if(!Number.isFinite(depth)||depth<=1||depth>=100000)throw new Error('Invalid captured scene depth');
    const height=(frame.camera.centerCm[2]-depth-calibration.floorReferenceCm)/100;
    heights[i]=height;min=Math.min(min,height);max=Math.max(max,height);
  }
  min=Math.floor(min*100)/100;max=Math.ceil(max*100)/100;
  const pixels=Buffer.alloc(count);
  for(let i=0;i<count;i++)pixels[i]=Math.max(0,Math.min(255,Math.round((heights[i]-min)/(max-min)*255)));
  const encoded=await sharp(pixels,{raw:{width:frame.width,height:frame.height,channels:1}}).png({compressionLevel:9}).toBuffer();
  const url=`/models/reef/${frame.key}-height.png`;
  await writeFile(`public${url}`,encoded);
  const heightField={url,minHeightMeters:min,maxHeightMeters:max,width:frame.width,height:frame.height,
    floorReferenceCm:calibration.floorReferenceCm,encoding:'UNORM8 linear grayscale: height=minHeightMeters+red*(maxHeightMeters-minHeightMeters)',
    colorSpace:'linear-data',textureSettings:'NoColorSpace; ClampToEdgeWrapping; LinearFilter; same flipY convention as the matching background image',
    rowOrigin:'top-left',quantizationStepMeters:(max-min)/255,bytes:encoded.length,
    sha256:createHash('sha256').update(encoded).digest('hex'),sourceDepthSha256:createHash('sha256').update(raw).digest('hex'),
    sourceImageSha256:frame.sourceImageSha256,camera:frame.camera,
    scope:'First opaque reef surface, including original static coral. Animals and water surface excluded. Capture uses original full source geometry.'};
  fields[frame.key]=heightField;
  calibration.frames[frame.key].heightField=heightField;
}
calibration.heightFields=fields;
await writeFile(calibrationPath,JSON.stringify(calibration,null,2)+'\n');
await writeFile('artifacts/reef-calibration/height-fields.json',JSON.stringify(fields,null,2)+'\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(fields).map(([key,v])=>[key,{url:v.url,minHeightMeters:v.minHeightMeters,maxHeightMeters:v.maxHeightMeters,bytes:v.bytes,quantizationStepMeters:v.quantizationStepMeters}])),null,2));
