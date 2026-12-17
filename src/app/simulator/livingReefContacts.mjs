import { Matrix4, Vector3 } from 'three';

// Rasterize an owned colony's upper surface once. Local X/Z are measured in
// crown radii, Y as a fraction of height. Open water between branches stays
// empty. A walking animal can sample its footing without per-frame raycasts.
const cells = 48;
export function coralSurface(visual, base) {
  visual.updateWorldMatrix(true,true);
  const inverse = visual.matrixWorld.clone().invert();
  const field = new Float32Array(cells*cells).fill(-1);
  const matrix = new Matrix4(), vertex = new Vector3();
  visual.traverse(mesh => {
    const position = mesh.geometry?.attributes.position;
    if (!mesh.isMesh || !position) return;
    matrix.multiplyMatrices(inverse,mesh.matrixWorld);
    const vertices = new Float32Array(position.count*3);
    for (let i=0; i<position.count; i++) {
      vertex.fromBufferAttribute(position,i).applyMatrix4(matrix);
      vertices[i*3] = (vertex.x/base.diameter+.5)*cells-.5;
      vertices[i*3+1] = (vertex.y-base.minY)/base.height;
      vertices[i*3+2] = (vertex.z/base.diameter+.5)*cells-.5;
    }
    const indices = mesh.geometry.index?.array;
    for (let i=0; i<(indices?.length ?? position.count); i+=3) {
      const a=(indices ? indices[i] : i)*3, b=(indices ? indices[i+1] : i+1)*3, c=(indices ? indices[i+2] : i+2)*3;
      const ax=vertices[a],az=vertices[a+2],bx=vertices[b],bz=vertices[b+2],cx=vertices[c],cz=vertices[c+2];
      const det=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
      if (Math.abs(det)<1e-8) continue;
      const x1=Math.max(0,Math.ceil(Math.min(ax,bx,cx))), x2=Math.min(cells-1,Math.floor(Math.max(ax,bx,cx)));
      const z1=Math.max(0,Math.ceil(Math.min(az,bz,cz))), z2=Math.min(cells-1,Math.floor(Math.max(az,bz,cz)));
      for(let z=z1;z<=z2;z++) for(let x=x1;x<=x2;x++) {
        const u=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/det;
        const v=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/det;
        if(u<0||v<0||u+v>1)continue;
        const y=u*vertices[a+1]+v*vertices[b+1]+(1-u-v)*vertices[c+1];
        field[z*cells+x]=Math.max(field[z*cells+x],y);
      }
    }
  });
  return (x,z) => {
    const i=Math.floor((x+1)*cells*.5),j=Math.floor((z+1)*cells*.5);
    if(i<0||j<0||i>=cells||j>=cells)return null;
    const value=field[j*cells+i];
    return value>=0 ? value : null;
  };
}

// Cache by template URL, independent of world rotation, stage scale and the
// number of colonies. Entries stay live as the coral grows under an animal.
export function createColonySite(record, surfaces) {
  const {group,entry}=record;
  const site={id:entry.id,group,height:0,radius:0};
  site.surface=(dx,dz)=>{
    if(!record.asset || !site.height)return null;
    if(!surfaces.has(record.asset))surfaces.set(record.asset,coralSurface(record.visual,record.baseSize));
    const cos=Math.cos(group.rotation.y),sin=Math.sin(group.rotation.y);
    const height=surfaces.get(record.asset)(dx*cos-dz*sin,dz*cos+dx*sin);
    return height===null ? null : site.y+height*site.height;
  };
  return site;
}
