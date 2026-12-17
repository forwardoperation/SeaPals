import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

const close = (a,b) => Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));

// Exposure/aperture may change for a material rebake. The spatial camera must
// not: the retained height pixels and calibration describe these exact rays.
export function assertMatchingProjection(previous,next,label) {
  function mismatch(field) {
    throw new Error(`Cannot preserve heightField/calibration for ${label}: camera.${field} differs or is missing. Recapture height fields and calibration for the new projection before rebaking.`);
  }
  if(previous?.projection!=="orthographic"||next?.projection!=="orthographic")mismatch("projection");
  for(const field of ["orthoWidthCm","orthoHeightCm","aspect","pitch","yaw","roll"])
    if(!close(previous[field],next[field]))mismatch(field);
  for(const field of ["centerCm","screenRightVector","screenUpVector"]) {
    if(field!=="centerCm"&&previous[field]===undefined&&next[field]===undefined)continue;
    if(!Array.isArray(previous[field])||!Array.isArray(next[field])||previous[field].length!==3||next[field].length!==3)mismatch(field);
    for(let i=0;i<3;i++)if(!close(previous[field][i],next[field][i]))mismatch(`${field}[${i}]`);
  }
  for(const field of ["screenRightWorldAxis","screenUpWorldAxis"])
    if(previous[field]!==next[field])mismatch(field);
}

async function readOptionalJson(filename) {
  try{return JSON.parse(await readFile(filename,"utf8"));}
  catch(error){if(error.code==="ENOENT")return null;throw error;}
}

function publicFile(root,url) {
  if(typeof url!=="string"||!url.startsWith("/models/reef/"))throw new Error(`Expected local reef metadata URL: ${url}`);
  const filename=path.resolve(root,"public",`.${url}`),directory=path.resolve(root,"public/models/reef");
  const relative=path.relative(directory,filename);
  if(!relative||relative.startsWith("..")||path.isAbsolute(relative))throw new Error(`Reef metadata URL escapes its directory: ${url}`);
  return filename;
}

export async function encodeUnrealBakes({root=process.cwd(),reportPath="artifacts/unreal-quality-clean-f8/render-status.json",arena="reef"}={}) {
  if(!["reef","deep","open-ocean"].includes(arena))throw new Error("Unknown arena");
  const report=JSON.parse(await readFile(path.resolve(root,reportPath),"utf8"));
  if(report.status!=="complete")throw new Error("Unreal environment capture is not complete");
  const prefix=arena==="reef"?"moorea":arena;
  const manifestPath=path.join(root,"public/models/reef/manifest.json");
  const manifest=JSON.parse(await readFile(manifestPath,"utf8"));
  const environment=manifest.environment??{};
  const previousFrames=arena==="reef"?environment.baked??{}:environment.arenas?.[arena]??{};
  const metadata=`/models/reef/${prefix}-bake.json`;
  const previousMetadata=await readOptionalJson(publicFile(root,previousFrames.metadata??(arena==="reef"?environment.metadata:undefined)??metadata));
  const calibrationUrl=environment.calibration?.metadata;
  const calibration=calibrationUrl?JSON.parse(await readFile(publicFile(root,calibrationUrl),"utf8")):null;
  const baked={},pending=[];

  // Validate both views before writing either image. A failed landscape
  // preflight must not leave a new portrait paired with old spatial metadata.
  for(const orientation of ["portrait","landscape"]) {
    const job=report.jobs?.find(job=>job.name===`${orientation}-environment-realtime`);
    if(!job)throw new Error(`Missing ${orientation} environment capture`);
    const previous={...previousMetadata?.frames?.[orientation],...previousFrames[orientation]};
    const calibrated=calibration?.frames?.[`${prefix}-${orientation}`];
    if(previous.heightField||previous.calibration||calibrated) {
      assertMatchingProjection(previous.camera,job.camera,`${arena} ${orientation}`);
      if(calibrated)assertMatchingProjection(calibrated.camera,job.camera,`${arena} ${orientation} calibration`);
      if(calibrated?.heightField?.camera)assertMatchingProjection(calibrated.heightField.camera,job.camera,`${arena} ${orientation} calibrated heightField`);
      if(previous.heightField?.camera)assertMatchingProjection(previous.heightField.camera,job.camera,`${arena} ${orientation} heightField`);
      for(const source of [previousMetadata,calibration])if(source?.sourceMap&&source.sourceMap!==report.sourceMap)
        throw new Error(`Cannot preserve heightField/calibration for ${arena} ${orientation}: sourceMap changed. Recapture height fields and calibration.`);
    }
    const source=path.resolve(root,job.outputDirectory,"00024.png"),bytes=await readFile(source);
    const image=await sharp(bytes).metadata();
    if(!close(image.width/image.height,job.camera?.aspect)||!close(job.camera?.orthoWidthCm/job.camera?.orthoHeightCm,job.camera?.aspect))
      throw new Error(`Capture aspect does not match camera projection for ${arena} ${orientation}`);
    const url=`/models/reef/${prefix}-${orientation}.webp`;
    baked[orientation]={...previous,url,width:image.width,height:image.height,camera:job.camera,sourceSha256:createHash("sha256").update(bytes).digest("hex")};
    pending.push({bytes,url});
  }
  // Material-only changes retain spatial metadata. Geometry changes still
  // require new height/calibration captures: this report has no geometry hash.
  for(const {bytes,url} of pending)await sharp(bytes).webp({quality:92,effort:6}).toFile(publicFile(root,url));
  if(arena==="reef")manifest.environment={...environment,source:"Unreal Engine 5.8: /Game/CinematicReef/Maps/Moorea_ForeReef",metadata,baked:{...environment.baked,...baked},arenas:environment.arenas??{}};
  else manifest.environment={...environment,arenas:{...environment.arenas,[arena]:{...previousFrames,...baked,metadata}}};
  const bakeMetadata={
    ...previousMetadata,
    sourceMap:report.sourceMap,arena,renderer:"Unreal native realtime deferred MRQ",sourceChangesSaved:false,
    sourceInstanceCount:report.savedPcgInstanceCount,environmentOnly:true,frames:{...previousMetadata?.frames,...baked},
    temporaryRenderAdjustments:report.renderOnlyArtDirection??null,
    arenaArtDirection:report.arenaArtDirection??null,
    coralFloorBlend:report.coralFloorBlend??null,
    limitation:"Static source lighting and terrain; runtime card creatures, corals and conditions are separate local layers. This is not a packaged Unreal runtime.",
  };
  await writeFile(manifestPath,JSON.stringify(manifest,null,2)+"\n");
  await writeFile(publicFile(root,metadata),JSON.stringify(bakeMetadata,null,2)+"\n");
  return baked;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  console.log(JSON.stringify(await encodeUnrealBakes({reportPath:process.argv[2],arena:process.argv[3]}),null,2));
}
