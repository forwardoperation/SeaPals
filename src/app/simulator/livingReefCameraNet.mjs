import { makeAtmosphereUniforms, reefAtmosphereShader } from './livingReefAtmosphere.mjs';
import { REEF_SUN_TO_LIGHT } from './livingReefCalibration.mjs';

const TAU=Math.PI*2;
const THIN_CORD_RADIUS=.0027,CONTACT_CLEARANCE=.001,KNOT_RADIUS=.0055;
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
const specs=[{center:-.76,width:1.70,near:.42,length:1.15,drift:-.50},
  {center:.80,width:1.42,near:.75,length:2.35,drift:.65}];

/** Decode an offline original-terrain height grid. Never extrapolate beyond it. */
export function createReefNetContactSampler(grid,sceneOriginUnrealCm){
  if(grid?.version!==1||grid.coordinateSystem!=='three-y-up-meters'||grid.encoding!=='uint16-le-base64'||grid.rowOrder!=='increasing-world-z')throw new TypeError('Calibrated original-terrain net contact grid required');
  if(sceneOriginUnrealCm&&(!Array.isArray(grid.sceneOriginUnrealCm)||sceneOriginUnrealCm.some((n,i)=>Math.abs(n-grid.sceneOriginUnrealCm[i])>1e-5)))throw new RangeError('Net terrain origin does not match the captured camera');
  const {width,height,minX,maxX,minZ,maxZ,minHeightMeters:lo,maxHeightMeters:hi}=grid;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||width>1024||height>1024||![minX,maxX,minZ,maxZ,lo,hi].every(Number.isFinite)||!(maxX>minX&&maxZ>minZ&&hi>lo))throw new RangeError('Invalid net contact grid bounds');
  const raw=atob(grid.data);if(raw.length!==width*height*2)throw new RangeError('Net contact data length does not match its grid');
  const values=new Float32Array(width*height);
  for(let i=0;i<values.length;i++)values[i]=lo+(raw.charCodeAt(i*2)+raw.charCodeAt(i*2+1)*256)/65535*(hi-lo);
  const corrections=Array.isArray(grid.corrections)?grid.corrections:[];
  const radius=Math.max(0,Math.min(.01,Number(grid.correctionRadiusMeters)||0));
  if(corrections.some(p=>!Array.isArray(p)||p.length!==6||!p.every(Number.isFinite)))throw new TypeError('Invalid measured net contact correction');
  return (x,z)=>{
    if(!Number.isFinite(x)||!Number.isFinite(z)||x<minX||x>maxX||z<minZ||z>maxZ)return NaN;
    // Sparse original-triangle patches preserve sharp ledges at exact cord
    // contacts; a bilinear grid alone would create a small floating ramp.
    let correction=null,best=radius*radius;
    for(const p of corrections){const dx=x-p[0],dz=z-p[1];if(Math.abs(dx)>radius||Math.abs(dz)>radius)continue;
      const d=dx*dx+dz*dz;if(d<best){best=d;correction=p;}}
    if(correction){const [px,pz,y,nx,ny,nz]=correction;return Math.abs(ny)>.05?y-(nx*(x-px)+nz*(z-pz))/ny:y;}
    const u=(x-minX)/(maxX-minX)*(width-1),v=(z-minZ)/(maxZ-minZ)*(height-1);
    const i=Math.min(width-2,Math.floor(u)),j=Math.min(height-2,Math.floor(v)),fx=u-i,fz=v-j;
    const a=values[j*width+i]*(1-fx)+values[j*width+i+1]*fx;
    const b=values[(j+1)*width+i]*(1-fx)+values[(j+1)*width+i+1]*fx;
    return a*(1-fz)+b*fz;
  };
}

// Open diamond mesh, not an alpha-cutout sheet: every cord and perimeter line
// has a small round cross section. Knots share one instanced octahedron draw.
function lattice(columns=9,rows=14){
  const nodes=[],lines=[],rowNodes=[];
  for(let r=0;r<=rows;r++){
    const list=[[0,r/rows]];
    for(let c=0;c<=columns;c++){
      const u=(c+(r%2?.5:0))/columns;
      if(u>1e-6&&u<1-1e-6)list.push([u,r/rows]);
    }
    list.push([1,r/rows]);rowNodes.push(list);nodes.push(...list);
  }
  for(let r=0;r<rows;r++)for(const a of rowNodes[r])for(const b of rowNodes[r+1]){
    if(Math.abs(Math.abs(a[0]-b[0])-.5/columns)<1e-6)lines.push({a,b,radius:THIN_CORD_RADIUS,steps:5});
  }
  lines.push({a:[0,0],b:[1,0],radius:.009,steps:64},{a:[0,1],b:[1,1],radius:.007,steps:64},
    {a:[0,0],b:[0,1],radius:.006,steps:80},{a:[1,0],b:[1,1],radius:.006,steps:80});
  return {nodes,lines};
}

/** Two camera-relative fishing nets; all movement happens in the vertex shader. */
export function createReefCameraNet({THREE:T,scene,atmosphereUniforms}={}){
  let disposed=false,configured=false,enabled=true,active=false,lastClock=null,lastMoving=false;
  let elapsed=0,motionTime=0,floorAt=null,frame=null,contactGridRef=null,gridSampler=null;
  const group=new T.Group();group.name='FallingCameraNets';group.visible=false;scene.add(group);
  const uniforms={...makeAtmosphereUniforms(T),...(atmosphereUniforms??{}),
    netAge:{value:0},netTime:{value:0},netCurrent:{value:.16},
    netContactClearance:{value:CONTACT_CLEARANCE},netKnotRadius:{value:KNOT_RADIUS},
    netSunToLight:{value:new T.Vector3().fromArray(REEF_SUN_TO_LIGHT)},
    netForward:{value:new T.Vector3(0,0,-1)},netRight:{value:new T.Vector3(1,0,0)},
    netLift:{value:new T.Vector2(12,12)}};
  const common=`
    uniform float netAge,netTime,netCurrent,netContactClearance,netKnotRadius;
    uniform vec3 netForward,netRight;
    uniform vec2 netLift;
    attribute vec2 netUv;
    attribute vec3 netRest;
    attribute float netIndex;
    varying vec3 vWorld,vCordNormal;
    varying float vAlpha,vTwist,vBoundary;
    ${reefAtmosphereShader}
    vec3 netPoint(vec2 uv,vec3 rest,float index){
      float t=clamp((netAge-index*1.35-.20*sin(uv.x*3.14159265)-.10*uv.y)/(9.8+index*.8),0.0,1.0);
      float falling=1.0-t*t*(3.0-2.0*t);
      float middle=sin(uv.x*3.14159265)*sin(uv.y*3.14159265);
      float phase=netTime*.57+uv.x*5.1+uv.y*4.6+index*2.3;
      float ripple=sin(phase)*(.014+netCurrent*.008);
      vec3 p=rest+netForward*(.70*falling)+netRight*(mix(-.50,.65,index)*falling);
      p.y+=mix(netLift.x,netLift.y,index)*falling;
      // Slack center, edge lead and billow bend the entire mesh as it sinks.
      p.y+=middle*(-.32+sin(phase*.83)*.18)*falling;
      p+=netRight*(sin(phase*.78)*middle*.14*falling);
      p+=netForward*(cos(phase*.67)*middle*.10*falling);
      p.y+=ripple*middle*falling+sin(phase)*.001*middle;
      return p;
    }
  `;
  const fragment=`
    uniform vec3 netSunToLight;
    varying vec3 vWorld,vCordNormal;
    varying float vAlpha,vTwist,vBoundary;
    ${reefAtmosphereShader}
    void main(){
      vec3 n=normalize(vCordNormal);
      float light=.40+.60*max(0.0,dot(n,normalize(netSunToLight)));
      float fibre=.91+.09*sin(vTwist*115.0);
      vec3 rope=mix(vec3(.17,.22,.15),vec3(.32,.34,.23),vBoundary);
      vec3 radiance=rope*light*fibre;
      float rim=pow(1.0-abs(dot(n,normalize(cameraPosition-vWorld))),3.0)*.045;
      gl_FragColor=vec4(reefWaterAtmosphere(radiance+rim,vWorld),vAlpha*.97);
      #include <colorspace_fragment>
    }
  `;
  function material(vertex){return new T.ShaderMaterial({uniforms,vertexShader:common+vertex,fragmentShader:fragment,
    transparent:true,depthWrite:false,depthTest:true,side:T.DoubleSide,forceSinglePass:true,toneMapped:false,fog:false});}
  const ropeMaterial=material(`
    attribute vec3 netTangent;
    attribute vec2 netUvTangent;
    attribute float netRadius;
    void main(){
      vec3 center=netPoint(netUv,netRest,netIndex);
      vec3 next=netPoint(netUv+netUvTangent*.001,netRest+netTangent*.001,netIndex);
      // Each cord's underside clears the contact surface by 1mm. The thick
      // perimeter keeps its own radius rather than lifting the fine weave.
      center.y+=netRadius+netContactClearance;
      next.y+=netRadius+netContactClearance;
      vec3 tangent=normalize(next-center);
      vec3 axis=abs(tangent.y)>.90?vec3(1.0,0.0,0.0):vec3(0.0,1.0,0.0);
      vec3 side=normalize(cross(tangent,axis));vec3 outward=cross(side,tangent);
      vCordNormal=outward*position.x+side*position.y;
      vWorld=center+vCordNormal*netRadius;
      vAlpha=smoothstep(0.0,.35,max(0.0,netAge-netIndex*1.35));
      vTwist=(netUv.x+netUv.y)*9.0+atan(position.y,position.x)*.28;
      vBoundary=step(.005,netRadius);
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
    }
  `);
  const layout=lattice(),positions=[],uvs=[],indices=[],netIndices=[],radii=[],uvTangents=[],ropeSamples=[];
  for(let net=0;net<2;net++)for(const line of layout.lines){
    const offset=positions.length/3,du=line.b[0]-line.a[0],dv=line.b[1]-line.a[1];
    for(let step=0;step<=line.steps;step++)for(let radial=0;radial<=4;radial++){
      const t=step/line.steps,u=line.a[0]+du*t,v=line.a[1]+dv*t,a=radial/4*TAU;
      positions.push(Math.cos(a),Math.sin(a),0);uvs.push(u,v);netIndices.push(net);radii.push(line.radius);
      uvTangents.push(du,dv);ropeSamples.push({net,u,v,du,dv});
      if(step<line.steps&&radial<4){const i=offset+step*5+radial;indices.push(i,i+5,i+1,i+1,i+5,i+6);}
    }
  }
  const ropeGeometry=new T.BufferGeometry();
  ropeGeometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  ropeGeometry.setAttribute('netUv',new T.Float32BufferAttribute(uvs,2));
  ropeGeometry.setAttribute('netIndex',new T.Float32BufferAttribute(netIndices,1));
  ropeGeometry.setAttribute('netRadius',new T.Float32BufferAttribute(radii,1));
  ropeGeometry.setAttribute('netUvTangent',new T.Float32BufferAttribute(uvTangents,2));
  const restAttribute=new T.Float32BufferAttribute(new Float32Array(positions.length),3);
  const tangentAttribute=new T.Float32BufferAttribute(new Float32Array(positions.length),3);
  ropeGeometry.setAttribute('netRest',restAttribute);ropeGeometry.setAttribute('netTangent',tangentAttribute);ropeGeometry.setIndex(indices);
  const ropes=new T.Mesh(ropeGeometry,ropeMaterial);ropes.name='CameraNetCords';ropes.frustumCulled=false;ropes.renderOrder=13;group.add(ropes);

  const knotMaterial=material(`
    void main(){
      vec3 center=netPoint(netUv,netRest,netIndex);
      center.y+=netKnotRadius+netContactClearance;
      vCordNormal=normal;vWorld=center+position*netKnotRadius;
      vAlpha=smoothstep(0.0,.35,max(0.0,netAge-netIndex*1.35));
      vTwist=(netUv.x+netUv.y)*27.0+position.y;vBoundary=.35;
      gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0);
    }
  `);
  const knotGeometry=new T.OctahedronGeometry(1,0),knotSamples=[];
  for(let net=0;net<2;net++)for(const [u,v]of layout.nodes)knotSamples.push({net,u,v});
  knotGeometry.setAttribute('netUv',new T.InstancedBufferAttribute(new Float32Array(knotSamples.flatMap(p=>[p.u,p.v])),2));
  knotGeometry.setAttribute('netIndex',new T.InstancedBufferAttribute(new Float32Array(knotSamples.map(p=>p.net)),1));
  const knotRest=new T.InstancedBufferAttribute(new Float32Array(knotSamples.length*3),3);knotGeometry.setAttribute('netRest',knotRest);
  const knots=new T.InstancedMesh(knotGeometry,knotMaterial,knotSamples.length),identity=new T.Matrix4();
  for(let i=0;i<knots.count;i++)knots.setMatrixAt(i,identity);
  knots.name='CameraNetKnots';knots.frustumCulled=false;knots.renderOrder=14;group.add(knots);
  group.traverse(o=>{o.castShadow=false;o.receiveShadow=false;});

  function restPoint(index,u,v){
    const s=specs[index];
    const x=s.center+(u-.5)*s.width*(1+.075*Math.sin(v*5.0+index*2.3))+.055*Math.sin(v*7.0+index)*Math.sin(u*Math.PI);
    const z=s.near+v*s.length+.045*Math.sin(u*11+index*2)*Math.sin(v*Math.PI);
    const point=frame.position.clone().addScaledVector(frame.right,x).addScaledVector(frame.forward,z);
    const ground=floorAt(point.x,point.z);
    if(!Number.isFinite(ground))throw new RangeError('Net extends beyond calibrated terrain coverage');
    // Store measured contact itself. The shader lifts each rope or knot by
    // its individual radius plus 1mm, keeping the fine weave against rock.
    point.y=ground;
    return point;
  }
  function syncVisibility(){group.visible=!disposed&&configured&&enabled&&active;}
  function reset(){if(disposed)return;active=false;elapsed=0;motionTime=0;lastClock=null;lastMoving=false;uniforms.netAge.value=0;uniforms.netTime.value=0;syncVisibility();}
  function configure({camera,calibration,heightAt,contactGrid}={}){
    if(disposed)return false;
    if(!camera?.isPerspectiveCamera)return false;
    configured=false;syncVisibility();
    try{
    if(contactGrid&&contactGrid!==contactGridRef){
      gridSampler=createReefNetContactSampler(contactGrid,calibration?.sceneOriginUnrealCm);contactGridRef=contactGrid;
    }else if(contactGrid&&calibration?.sceneOriginUnrealCm?.some((n,i)=>Math.abs(n-contactGrid.sceneOriginUnrealCm[i])>1e-5))return false;
    floorAt=typeof heightAt==='function'?heightAt:contactGrid?gridSampler:null;
    if(!floorAt)return false;
    camera.updateMatrixWorld(true);
    const position=new T.Vector3();camera.getWorldPosition(position);
    const viewForward=new T.Vector3();camera.getWorldDirection(viewForward);
    const up=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,1).normalize();
    const forward=viewForward.clone().setY(0);
    if(forward.lengthSq()<1e-6)forward.copy(up).setY(0);
    if(forward.lengthSq()<1e-6)forward.set(0,0,-1);
    forward.normalize();const right=new T.Vector3().crossVectors(forward,new T.Vector3(0,1,0)).normalize();
    frame={position,forward,right,viewForward,up};
    uniforms.netForward.value.copy(forward);uniforms.netRight.value.copy(right);
    const startUpRatio=(1.18+camera.projectionMatrix.elements[9])/camera.projectionMatrix.elements[5];
    const denominator=up.y-startUpRatio*viewForward.y;
    const lift=[8,8];
    for(let index=0;index<2;index++)for(const [u,v]of layout.nodes){
      const p=restPoint(index,u,v).addScaledVector(forward,.7).addScaledVector(right,specs[index].drift).sub(position);
      if(denominator>.05)lift[index]=Math.max(lift[index],(startUpRatio*p.dot(viewForward)-p.dot(up))/denominator+.35);
    }
    uniforms.netLift.value.set(Math.min(30,lift[0]),Math.min(30,lift[1]));
    for(let i=0;i<ropeSamples.length;i++){
      const {net,u,v,du,dv}=ropeSamples[i],p=restPoint(net,u,v),q=restPoint(net,u+du*.001,v+dv*.001).sub(p).multiplyScalar(1000);
      restAttribute.setXYZ(i,p.x,p.y,p.z);tangentAttribute.setXYZ(i,q.x,q.y,q.z);
    }
    for(let i=0;i<knotSamples.length;i++){const {net,u,v}=knotSamples[i],p=restPoint(net,u,v);knotRest.setXYZ(i,p.x,p.y,p.z);}
    restAttribute.needsUpdate=true;tangentAttribute.needsUpdate=true;knotRest.needsUpdate=true;
    configured=true;syncVisibility();return true;
    }catch{return false;}
  }
  // CPU counterpart represents the 2.7mm-radius fine cord center. Perimeter
  // cords (6/7/9mm) and knots (5.5mm) receive their own radius+1mm in the shader.
  // The render loop never evaluates or uploads individual vertices.
  function samplePoint(index,u,v){
    if(!configured||index<0||index>1)return null;
    const falling=1-smooth((elapsed-index*1.35-.20*Math.sin(u*Math.PI)-.10*v)/(9.8+index*.8));
    const middle=Math.sin(u*Math.PI)*Math.sin(v*Math.PI),phase=motionTime*.57+u*5.1+v*4.6+index*2.3;
    const p=restPoint(index,u,v).addScaledVector(frame.forward,.7*falling).addScaledVector(frame.right,specs[index].drift*falling);
    p.y+=uniforms.netLift.value.getComponent(index)*falling+middle*(-.32+Math.sin(phase*.83)*.18)*falling;
    p.addScaledVector(frame.right,Math.sin(phase*.78)*middle*.14*falling);
    p.addScaledVector(frame.forward,Math.cos(phase*.67)*middle*.10*falling);
    p.y+=Math.sin(phase)*(.014+uniforms.netCurrent.value*.008)*middle*falling+Math.sin(phase)*.001*middle;
    p.y+=THIN_CORD_RADIUS+CONTACT_CLEARANCE;
    return p;
  }
  return {
    configure,reset,samplePoint,
    get visible(){return group.visible;},set visible(value){enabled=Boolean(value);syncVisibility();},
    get drawCalls(){return group.visible?2:0;},get activeNets(){return group.visible?2:0;},
    update({theme={},clock=0,moving=false,reducedMotion=false}={}){
      if(disposed)return;
      const requested=!theme.hideCreatures&&theme.id!=='red-tide'&&Boolean(theme.nets||theme.id==='fishing-nets');
      if(requested&&!active){elapsed=moving&&!reducedMotion?0:30;motionTime=0;lastMoving=false;}
      else if(requested&&reducedMotion)elapsed=Math.max(30,elapsed);
      else if(requested&&moving&&lastMoving&&Number.isFinite(clock)&&Number.isFinite(lastClock)){
        const delta=Math.max(0,clock-lastClock);elapsed+=delta;motionTime+=delta;
      }
      active=requested;lastClock=Number.isFinite(clock)?clock:null;lastMoving=Boolean(moving&&!reducedMotion);
      uniforms.netAge.value=elapsed;uniforms.netTime.value=motionTime;
      uniforms.netCurrent.value=Math.max(0,Math.min(4,Number(theme.current)||.16));syncVisibility();
    },
    dispose(){
      if(disposed)return;disposed=true;group.visible=false;group.removeFromParent();
      ropeGeometry.dispose();knotGeometry.dispose();ropeMaterial.dispose();knotMaterial.dispose();knots.dispose();
    },
  };
}
