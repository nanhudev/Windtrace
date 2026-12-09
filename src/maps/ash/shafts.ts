import * as T from 'three'
import { sunlight } from './air'
import { ashHeight } from './terrain'
import { ASH_WALLS } from './ruins'

// Convex, closed volumes in one submission. Surface incidence is the visible
// chord length of the lit air, and approaches zero at every silhouette edge.
export function lightShafts() {
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, side:T.FrontSide,
    vertexShader:`
      varying vec3 point,face;
      varying float alongBeam;
      void main(){
        mat3 axes=mat3(instanceMatrix);
        vec3 localNormal=normal/vec3(dot(axes[0],axes[0]),dot(axes[1],axes[1]),dot(axes[2],axes[2]));
        face=axes*localNormal;
        alongBeam=position.y;
        point=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:`
      varying vec3 point,face;
      varying float alongBeam;
      void main(){
        vec3 ray=cameraPosition-point;
        float chord=pow(abs(dot(normalize(face),normalize(ray))),2.2);
        float ends=1.-smoothstep(.55,1.,abs(alongBeam));
        float alpha=.105*chord*ends*(1.-smoothstep(48.,82.,length(ray)));
        gl_FragColor=vec4(.98,1.02,1.03,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const geo=new T.SphereGeometry(1,18,12)
  const starts: {p:T.Vector3; width:number; height:number; length:number}[]=[]
  const [x,z,w,h,yaw]=ASH_WALLS[2]
  const wall=new T.Matrix4().makeRotationY(yaw).setPosition(x,ashHeight(x,z),z)
  // Downstream reveal of the three office lights and the open door.
  for (const [u,y,r] of [[-.314,.56,.66],[-.068,.56,.66],[.183,.55,.62],[.235,.14,.8]]) {
    starts.push({p:new T.Vector3(u*w+1.05,y*h,-.83).applyMatrix4(wall),width:r,height:1.20,length:13})
  }
  // Sunward mouth of each open span: the shaft continues down between the
  // bearings. Starting inside the pier line hides it behind the downstream cap.
  for(const px of [-24,8,40])
    starts.push({p:new T.Vector3(px-5.7,6.4,57+px*.31),width:2.3,height:2.0,length:20})
  const mesh=new T.InstancedMesh(geo,material,starts.length)
  const axis=sunlight.clone().negate(), side=new T.Vector3(axis.z,0,-axis.x).normalize()
  const vertical=new T.Vector3().crossVectors(side,axis)
  const worldToBeam:T.Matrix4[]=[]
  starts.forEach(({p,width,height,length},i)=>{
    const frame=new T.Matrix4().makeBasis(side,axis,vertical)
    frame.scale(new T.Vector3(width,length*.5,height))
    frame.setPosition(p.addScaledVector(axis,length*.5))
    mesh.setMatrixAt(i,frame)
    worldToBeam.push(frame.clone().invert())
  })
  mesh.name='窗与桥跨 · 斜照尘层'
  mesh.renderOrder=1
  mesh.computeBoundingSphere()
  return {mesh,worldToBeam}
}
