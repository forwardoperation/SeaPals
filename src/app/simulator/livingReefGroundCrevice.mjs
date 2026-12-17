// A small actual recess with an irregular limestone lip. This is scene
// geometry, not a projected black circle or a replacement for the reef bake.
export function createMorayCrevice({THREE:T,scene}={}){
 if(!T)return null;
 const object=new T.Group();object.name='Moray limestone crevice';object.visible=false;
 const segments=48,positions=[],colors=[],indices=[];
 // A shallow horizontal opening meets the actual floor. A vertical arch
 // looks like an added doorway and exposes the supposedly buried tail.
 // The inset remains just above the baked depth surface, so it can show the
 // darkness of a recess without cutting or repainting the source terrain.
 const rings=[{x:.132,y:.001,z:.124,color:[.20,.235,.23],alpha:0},
  {x:.102,y:.019,z:.092,color:[.14,.18,.18],alpha:.36},
  {x:.079,y:.012,z:.071,color:[.032,.050,.055],alpha:.85},
  {x:.052,y:.004,z:.046,color:[.004,.010,.013],alpha:1},
  {x:.009,y:.003,z:.008,color:[.001,.004,.006],alpha:1}];
 for(let ring=0;ring<rings.length;ring++)for(let i=0;i<segments;i++){
  const angle=i/segments*Math.PI*2,r=rings[ring],warp=1+.07*Math.sin(angle*3+.8)+.045*Math.sin(angle*7-.4);
  const x=Math.cos(angle)*r.x*warp,z=.022+Math.sin(angle)*r.z*warp;
  const relief=ring===1?.006*Math.sin(angle*3+.3)+.004*Math.sin(angle*8):0;
  positions.push(x,r.y+relief,z);
  const shade=1+.10*Math.sin(angle*4+ring*.7);colors.push(...r.color.map(c=>c*shade),r.alpha);
 }
 for(let r=0;r<rings.length-1;r++)for(let i=0;i<segments;i++){
  const a=r*segments+i,b=r*segments+(i+1)%segments,c=a+segments,d=b+segments;indices.push(a,c,b,b,c,d);
 }
 const center=positions.length/3;positions.push(0,.003,.022);colors.push(.001,.004,.006,1);
 for(let i=0;i<segments;i++)indices.push((rings.length-1)*segments+i,center,(rings.length-1)*segments+(i+1)%segments);
 const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('color',new T.Float32BufferAttribute(colors,4));geometry.setIndex(indices);geometry.computeVertexNormals();
 // Fade only the feather-thin outside edge into the source limestone; the
 // interior remains opaque. No hard pale disk obscures the baked texture.
 const material=new T.MeshStandardMaterial({vertexColors:true,roughness:1,metalness:0,side:T.DoubleSide,transparent:true,depthWrite:false});
 const mesh=new T.Mesh(geometry,material);mesh.name='Recessed limestone throat';mesh.castShadow=false;mesh.receiveShadow=false;object.add(mesh);scene?.add(object);
 // Separate opaque pebbles give the opening actual occluding relief. Their
 // varied sizes and gaps keep it from reading as a regular decorative ring.
 const pebbleGeometry=new T.IcosahedronGeometry(1,1),pebbleMaterial=new T.MeshStandardMaterial({color:0x7b8c88,roughness:1,metalness:0});
 const pebbleData=[];for(let i=0;i<8;i++){
  const angle=i/8*Math.PI*2+.11*Math.sin(i*7),size=.015+.006*(.5+.5*Math.sin(i*13));
  pebbleData.push({x:Math.cos(angle)*(.101+.008*Math.sin(i*9)),z:.022+Math.sin(angle)*(.087+.009*Math.sin(i*5)),height:size*.64,
   scale:new T.Vector3(size*(1.2+.22*Math.sin(i*4)),size*.76,size*(.86+.17*Math.cos(i*6))),rotation:new T.Quaternion().setFromEuler(new T.Euler(.16*Math.sin(i),angle,.14*Math.cos(i)))});
 }
 const pebbles=new T.InstancedMesh(pebbleGeometry,pebbleMaterial,pebbleData.length);pebbles.name='Uneven limestone crevice lip';pebbles.castShadow=false;pebbles.receiveShadow=false;object.add(pebbles);
 const matrix=new T.Matrix4(),stonePosition=new T.Vector3();
 const restPositions=Float32Array.from(positions);let disposed=false,lastPlacement=null;
 return {object,materials:[material,pebbleMaterial],update(record){
  if(disposed)return;
  const g=record?.ground,c=g?.crevice;object.visible=!!(g?.active&&record.group.visible&&c);
  if(!object.visible)return;
  const yaw=Math.atan2(-c.forward.x,-c.forward.z);
  object.position.copy(c.position);object.rotation.set(0,yaw,0);object.scale.setScalar(c.span);
  if(!lastPlacement||lastPlacement.x!==c.position.x||lastPlacement.y!==c.position.y||lastPlacement.z!==c.position.z||lastPlacement.span!==c.span||lastPlacement.yaw!==yaw){
   const attribute=geometry.attributes.position,sin=Math.sin(yaw),cos=Math.cos(yaw);
   for(let i=0;i<attribute.count;i++){
    const x=restPositions[i*3],z=restPositions[i*3+2];
    const height=g.floor?.(c.position.x+c.span*(cos*x+sin*z),c.position.z+c.span*(-sin*x+cos*z));
    attribute.setY(i,restPositions[i*3+1]+(Number.isFinite(height)?(height-c.position.y)/c.span:0));
   }
   pebbleData.forEach((stone,i)=>{
    const height=g.floor?.(c.position.x+c.span*(cos*stone.x+sin*stone.z),c.position.z+c.span*(-sin*stone.x+cos*stone.z));
    stonePosition.set(stone.x,stone.height+(Number.isFinite(height)?(height-c.position.y)/c.span:0),stone.z);
    matrix.compose(stonePosition,stone.rotation,stone.scale);pebbles.setMatrixAt(i,matrix);
   });
   pebbles.instanceMatrix.needsUpdate=true;pebbles.computeBoundingSphere();
   attribute.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();
   lastPlacement={x:c.position.x,y:c.position.y,z:c.position.z,span:c.span,yaw};
  }
 },dispose(){if(disposed)return;disposed=true;object.removeFromParent();geometry.dispose();material.dispose();pebbleGeometry.dispose();pebbleMaterial.dispose();pebbles.dispose();}};
}
