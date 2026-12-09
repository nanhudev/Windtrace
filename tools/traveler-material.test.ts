import assert from 'node:assert/strict'
import test from 'node:test'
import { DataTexture, LinearMipmapLinearFilter, ShaderLib, TangentSpaceNormalMap } from 'three'
import { draperyColors, masterColors, tailorUV, travelerCape, travelerCloth, travelerScarf, travelerSurface } from '../src/actors/traveler-material'
import { embroideryMap, fiberMaps, scharrNormals } from '../src/actors/traveler-weave'

test('white shoulder and pleats stay separated from hood, dark aperture and crimson ribbon', () => {
  const luminance = ([r,g,b]: number[]) => .2126*r + .7152*g + .0722*b
  assert.ok(luminance(masterColors('mantle',0)) > .60)
  assert.ok(luminance(draperyColors(.5,1,false)) > 4*luminance(masterColors('outer',1)))
  assert.ok(luminance(masterColors('shadow',1)) < luminance(masterColors('outer',0))*.65)
  const [r,g] = draperyColors(.5,1,true)
  assert.ok(r > 4*g)
  assert.equal(travelerScarf,travelerCape)
  for (const cloth of [travelerCape,travelerCloth]) {
    assert.equal(cloth.vertexColors,true)
    assert.equal(cloth.normalMapType,TangentSpaceNormalMap)
    assert.equal(cloth.roughnessMap,cloth.aoMap)
    assert.ok(cloth.normalMap instanceof DataTexture && cloth.roughnessMap instanceof DataTexture)
  }
})

test('dedicated wool, linen and leather have normalized Scharr slopes, physical roughness and cavity occlusion', () => {
  const avg: number[] = [], signatures = new Set<string>()
  for (const kind of ['wool','linen','leather'] as const) {
    const {normal,orm} = fiberMaps(kind)
    assert.equal(normal.minFilter,LinearMipmapLinearFilter)
    const n=normal.image.data!, p=orm.image.data!; let total=0, gx=0, gy=0, lo=255, hi=0
    for(let i=0;i<n.length;i+=4) {
      const x=2*n[i]/255-1,y=2*n[i+1]/255-1,z=2*n[i+2]/255-1
      assert.ok(Math.abs(Math.hypot(x,y,z)-1)<.011)
      gx+=Math.abs(x); gy+=Math.abs(y); total+=p[i+1]; lo=Math.min(lo,p[i]); hi=Math.max(hi,p[i])
    }
    assert.ok(gx>40 && gy>40 && hi-lo>8)
    avg.push(total/(p.length/4)); signatures.add(Buffer.from(n).toString('base64').slice(0,320))
  }
  assert.ok(avg[0]>avg[2] && avg[2]>avg[1]); assert.equal(signatures.size,3)
  const plane=new Float32Array(25); for(let i=0;i<plane.length;i++) plane[i]=i%5
  const normal=scharrNormals(plane,5,5,.4,false); assert.ok(normal[48]<110 && normal[49]===128)
})

test('hem and back seal have raised threads and eyes have a separate emissive path inside the aperture', () => {
  const texture=embroideryMap(), {width,height,data}=texture.image
  const center=Math.round(width*.60), at=(x:number,y:number,k=0)=>data![4*(y*width+x)+k]
  assert.ok(at(center,Math.round(height*.14))>225)
  assert.ok(at(Math.round(width*.011),height >> 1)>225 && at(Math.round(width*.989),height >> 1)>225)
  assert.ok(at(27,height-8)>225 && at(55,Math.floor(height*.55))===0)
  let tilted=0; for(let i=0;i<data!.length;i+=4) if(Math.abs(data![i+1]-128)>8||Math.abs(data![i+2]-128)>8) tilted++
  assert.ok(tilted>1000)
  const shader={...ShaderLib.physical,uniforms:{...ShaderLib.physical.uniforms}}
  travelerCloth.onBeforeCompile(shader as never,{} as never)
  assert.match(shader.fragmentShader,/totalEmissiveRadiance \+= visibility/)
  assert.match(shader.fragmentShader,/fwidth\(d\)/)
})

test('metal and dielectric fitting finishes stay distinct even when minified', () => {
  const material=travelerSurface(), dye=material.map as DataTexture, orm=material.roughnessMap as DataTexture
  assert.equal(orm,material.metalnessMap)
  assert.equal(dye.generateMipmaps,false); assert.equal(orm.generateMipmaps,false)
  assert.ok(material.normalMap instanceof DataTexture && material.aoMap instanceof DataTexture)
  const swatch=(u:number)=>Math.floor(u*dye.image.width)
  const roughness:number[]=[], metalness:number[]=[], slots=new Set<number>()
  for(const finish of ['iron','bronze','lacquer','lining','braid'] as const) {
    const slot=swatch(tailorUV(finish,0,0)[0]); slots.add(slot)
    assert.equal(swatch(tailorUV(finish,1,1)[0]),slot)
    roughness.push(orm.image.data![slot*4+1]); metalness.push(orm.image.data![slot*4+2])
  }
  assert.equal(slots.size,5)
  assert.ok(roughness[2]<roughness[3] && roughness[3]<roughness[4])
  assert.ok(metalness.slice(0,2).every(n=>n>200) && metalness.slice(2).every(n=>n<25))
})
