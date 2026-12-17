import { annotateSchoolGeometry } from './livingReefGeometry.mjs';
import { installSchoolSwim } from './livingReefSwim.mjs';
const TAU=Math.PI*2;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

/** A centred, native -Z-forward owned mesh. Its existing textures and UVs stay
 * intact; the same vertex gait used by herring animates the body and fin tips.
 * Translation, ascent and heading remain owned by the existing route system.
 */
export function createAuthoredFishSwim({THREE:T,object,seed=.5,profile='barracuda'}={}) {
  if(!T||!object)return null;
  const meshes=[];object.traverse(node=>{if(node.isMesh)meshes.push(node);});
  if(!meshes.length||meshes.some(mesh=>mesh.isSkinnedMesh||![mesh.material].flat().every(m=>m?.isMeshStandardMaterial)))return null;
  const originals=new Map(),controllers=new Set(),clock={value:0};
  for(const mesh of meshes){
    const geometry=mesh.geometry.clone();geometry.computeBoundingBox();
    const bodyLength=geometry.boundingBox.max.z-geometry.boundingBox.min.z;
    originals.set(mesh,mesh.geometry);mesh.geometry=geometry;
    annotateSchoolGeometry(geometry,{bodyLength,profile,force:true});
    for(const material of [mesh.material].flat())controllers.add(installSchoolSwim(material,{bodyLength,profile,uniforms:{reefSwimClock:clock}}));
  }
  const rest=object.quaternion.clone(),rotation=new T.Quaternion(),euler=new T.Euler();
  const rate={wrasse:1.36,grunt:1.13,damselfish:1.64,butterflyfish:1.42,boxfish:1.73}[profile]??1;
  let phase=seed*TAU,initialized=false,disposed=false,elapsed=0;
  const stats={profile,phase,strokeHz:0,headAngle:0,bank:0};
  return {
    stats,
    update({delta=0,moving=true,driveBodyLengths=.5,effort=.7,turnRate=0,fishTurn}={}){
      if(disposed||(!moving&&initialized))return stats;
      const dt=moving?clamp(Number(delta)||0,0,.08):0;
      const drive=clamp(Number.isFinite(driveBodyLengths)?driveBodyLengths:.5,.1,1.6),turn=clamp(Number(turnRate)||0,-1,1);
      elapsed+=dt;
      const cruise=rate===1?1:1+.11*Math.sin(elapsed*.89+seed*13)+.08*Math.sin(elapsed*1.71+seed*5);
      stats.strokeHz=clamp(.65+drive*.8,.7,1.8)*rate*cruise;
      phase=(phase+dt*stats.strokeHz*TAU)%TAU;stats.phase=phase;
      const power=clamp((Number(effort)||0)+(fishTurn?.kick??0)*.42,0,1);
      const flexibility=profile==='boxfish'?.13:1;
      // Heading already follows the tangent. In this local frame both the
      // snout and trailing peduncle must lie inside the same curved path.
      const curve=fishTurn?-(.42*fishTurn.bend+.58*fishTurn.tail)*flexibility:turn*(profile==='boxfish'?.035:.45);
      for(const controller of controllers){
        const stroke=controller.uniforms.reefSwimSingle.value;
        stroke[0]=phase;stroke[1]=power;stroke[2]=seed;stroke[3]=curve;
      }
      // A small counter-yaw keeps the head alive; the rear wave supplies thrust.
      stats.headAngle=.009*Math.sin(phase+.8)+(fishTurn?.lead??0)*.46*flexibility;
      stats.bank=fishTurn?.bank??.16*Math.tanh(turn*1.9);
      euler.set(.002*Math.sin(phase*2)+(fishTurn?.pitchLead??0)*.48,stats.headAngle,stats.bank,'YXZ');
      object.quaternion.copy(rest).multiply(rotation.setFromEuler(euler));
      initialized=true;return stats;
    },
    dispose(){
      if(disposed)return;disposed=true;
      for(const controller of controllers)controller.dispose();
      for(const [mesh,geometry] of originals){mesh.geometry.dispose();mesh.geometry=geometry;}
      object.quaternion.copy(rest);
    },
  };
}
