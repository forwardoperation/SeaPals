// Offline conversion for the shared WebGL renderer. Keep every weight, bone and
// clip on the retained vertices. Tripo and full-detail gallery assets stay intact.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {MeshoptSimplifier as simplify} from 'three/addons/libs/meshopt_simplifier.module.js';

const root=fileURLToPath(new URL('../../',import.meta.url));
const source=path.join(root,'output/tripo/searealm-oceanic-deep');
const reef=path.join(root,'public/models/reef'),destination=path.join(reef,'searealm');
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const digest=b=>createHash('sha256').update(b).digest('hex');
const {jobs}=json(path.join(source,'tasks.json'));
const reviewed=new Map(json(path.join(source,'rigging.json')).rows.map(r=>[r.id,r]));
const anchored=new Set(['tripod-fish','giant-isopod','brittlestar','giant-tube-worm','yeti-crab']);
const wide=new Set(['loggerhead-sea-turtle','deep-sea-skate','sailfish','frilled-shark','man-o-war','vampire-squid','dumbo-octopus','deep-sea-jelly','giant-red-shrimp','blue-sea-dragon']);
const components={5120:Int8Array,5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
const dim={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
await simplify.ready;
fs.mkdirSync(destination,{recursive:true});

async function prepare(job,review,{budget,resolution,lod=false}){
  const file=job.id+(lod?'-lod1':'')+'.glb';
  const bytes=fs.readFileSync(path.join(source,review.model));
  assert.equal(digest(bytes),review.sha256);
  const end=20+bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,end));
  const bin=bytes.subarray(end+8),views=doc.bufferViews,accessors=doc.accessors;
  const viewData=i=>bin.subarray(views[i].byteOffset||0,(views[i].byteOffset||0)+views[i].byteLength);
  const read=index=>{
    const a=accessors[index],Type=components[a.componentType],view=views[a.bufferView];
    const n=dim[a.type],stride=view.byteStride/Type.BYTES_PER_ELEMENT||n;
    const data=new Type(bin.buffer,bin.byteOffset+(view.byteOffset||0)+(a.byteOffset||0),stride*a.count);
    if(stride===n)return data;
    const packed=new Type(n*a.count);
    for(let i=0;i<a.count;i++)for(let k=0;k<n;k++)packed[i*n+k]=data[i*stride+k];
    return packed;
  };
  const blocks=[];let offset=0;
  doc.bufferViews=[];doc.accessors=[];
  function write(b,target){
    const extra=(4-b.byteLength%4)%4;
    const index=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:b.byteLength,...(target?{target}:{})})-1;
    blocks.push(b,Buffer.alloc(extra));offset+=b.byteLength+extra;return index;
  }
  function accessor(data,type,target,metadata={}){
    const componentType=Number(Object.keys(components).find(key=>components[key]===data.constructor));
    assert(componentType&&data.length%dim[type]===0);
    const bufferView=write(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target);
    return doc.accessors.push({bufferView,type,componentType,count:data.length/dim[type],...metadata})-1;
  }
  for(const image of doc.images){
    const data=viewData(image.bufferView);
    assert.equal(image.mimeType,'image/jpeg');
    image.bufferView=write(resolution===1024?data:await sharp(data).resize(resolution,resolution).jpeg({quality:88}).toBuffer());
  }
  let triangles=0,vertices=0;
  for(const prim of doc.meshes[0].primitives){
    const attrs=prim.attributes,xyz=read(attrs.POSITION),ix=read(prim.indices),normal=read(attrs.NORMAL);
    const uv=attrs.TEXCOORD_0!=null?read(attrs.TEXCOORD_0):null;
    const limit=Math.min(ix.length/3,Math.max(112,Math.ceil(budget*ix.length/(review.triangles*3))));
    const aux=new Float32Array(5*xyz.length/3),factor=normal instanceof Int8Array?1/127:1;
    for(let j=0;j<xyz.length/3;j++){
      aux[j*5]=uv?.[j*2]??0;aux[j*5+1]=uv?.[j*2+1]??0;
      for(let k=0;k<3;k++)aux[j*5+k+2]=normal[j*3+k]*factor;
    }
    // Prefer true UV boundaries. Very fragmented scans need permissive seam
    // collapses to fit the school budget. Retain appearance in the error metric.
    const reduce=flags=>simplify.simplifyWithAttributes(ix,xyz,3,aux,5,[.073,.073,.003,.003,.003],null,limit*3,1,flags)[0];
    let out=reduce([]);
    if(out.length>limit*3*1.08)out=reduce(['Permissive']);
    assert(out.length>0&&out.length%3===0);
    const [remap,total]=simplify.compactMesh(out);
    assert(total>0&&total<65536);
    prim.indices=accessor(new Uint16Array(out),'SCALAR',34963);
    triangles+=out.length/3;vertices+=total;
    for(const [key,index] of Object.entries(attrs)){
      const src=read(index),a=accessors[index],n=dim[a.type];
      const dst=key==='NORMAL'?new Float32Array(total*3):new src.constructor(total*n);
      const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
      for(let j=0;j<remap.length;j++){
        const idx=remap[j];if(idx>=total)continue;
        for(let k=0;k<n;k++){
          const v=src[j*n+k]*(key==='NORMAL'?factor:1);
          dst[idx*n+k]=v;
          if(key==='POSITION'){min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v)}
        }
      }
      attrs[key]=accessor(dst,a.type,34962,key==='POSITION'?{min,max}:a.normalized&&key!=='NORMAL'?{normalized:true}:{});
    }
  }
  const skin=doc.skins[0],clip=doc.animations[0];
  skin.inverseBindMatrices=accessor(read(skin.inverseBindMatrices),'MAT4');
  const stride=3;
  function thin(index){
    const a=accessors[index],src=read(index),n=dim[a.type];
    assert.equal(a.count,73);
    const dst=new Float32Array((72/stride+1)*n);
    for(let k=0;k<a.count;k+=stride)dst.set(src.subarray(k*n,k*n+n),k/stride*n);
    return accessor(dst,a.type,null,a.type==='SCALAR'?{min:[0],max:[dst.at(-1)]}:{});
  }
  const time=thin(clip.samplers[0].input);
  for(const sampler of clip.samplers){
    sampler.input=time;sampler.output=thin(sampler.output);
  }
  doc.buffers=[{byteLength:offset}];
  const body=Buffer.from(JSON.stringify(doc)),pad=Buffer.alloc((4-body.length%4)%4,32);
  const header=Buffer.alloc(20),binary=Buffer.alloc(8);
  header.write('glTF'); header.writeUInt32LE(2,4); header.writeUInt32LE(28+body.length+pad.length+offset,8);
  header.writeUInt32LE(body.length+pad.length,12);header.write('JSON',16);
  binary.writeUInt32LE(offset);binary.write('BIN',4);
  const glb=Buffer.concat([header,body,pad,binary,...blocks]);
  fs.writeFileSync(path.join(destination,file),glb);
  return {file:'searealm/'+file,source:'Tripo HD 3.5 multiview with local SeaRealm rig',species:job.subject,
    triangles,vertices,bones:skin.joints.length,bytes:glb.length,sha256:digest(glb),sourceSha256:review.sha256,
    forwardAxis:'+x',upAxis:'y',textureSize:resolution,animation:clip.name,animationDurationSeconds:review.durationSeconds,
    animationMethod:review.description,sourcePreserved:true};
}

const requested=process.argv.slice(2),definitions=[],records=[];
for(const job of jobs){
  const {id,category}=job,school=category==='baitball';
  if(requested.length&&!requested.includes(id))continue;
  const hero=['apex','filter-feeder','predator'].includes(category)||wide.has(id);
  const info=await prepare(job,reviewed.get(id),{budget:school?760:hero?15600:7800,resolution:school?256:1024});
  records.push(info);
  const definition={key:'searealm-'+id,cardIds:job.cards,url:'/models/reef/'+info.file,rotation:[0,Math.PI/2,0],
    forwardAxis:'+x',upAxis:'y',swimRig:'searealm-clip',animation:info.animation};
  if(anchored.has(id))definition.groundProfile='searealm';
  if(school)definition.school=true;
  if(!school&&!anchored.has(id)&&!id.includes('whale')){
    const lod=await prepare(job,reviewed.get(id),{budget:hero?5300:2900,resolution:hero?512:256,lod:true});
    records.push(lod);
    definition.lod={url:'/models/reef/'+lod.file,maxProjectedPixels:hero?196:122};
  }
  definitions.push(definition);
  console.log(id,info.triangles,definition.lod?records.at(-1).triangles:'',info.bytes);
}
if(!requested.length){
  assert.equal(definitions.length,75);
  const assigned=new Set(jobs.flatMap(job=>job.cards));
  assert.equal(assigned.size,85);
  const manifest=json(path.join(reef,'manifest.json')),provenance=json(path.join(reef,'provenance.json'));
  manifest.models=manifest.models.filter(m=>m.swimRig!=='searealm-clip');
  for(const m of manifest.models)if(m.cardIds)m.cardIds=m.cardIds.filter(k=>!assigned.has(k));
  manifest.models.push(...definitions);
  for(const k of assigned)assert.equal(manifest.models.filter(m=>m.cardIds?.includes(k)).length,1);
  provenance.models=provenance.models.filter(m=>!m.file.startsWith('searealm/')).concat(records);
  for(const [name,content] of Object.entries({manifest,provenance}))
    fs.writeFileSync(path.join(reef,name+'.json'),JSON.stringify(content,null,2)+'\n');
  console.log(records.length,'delivery GLBs,',records.reduce((n,r)=>n+r.bytes,0),'bytes');
}
