import * as T from 'three'
import { clamp } from '../core/config'
const vertex =
  'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}'
const film = `
uniform sampler2D frame,depthMap;uniform vec2 pixel;uniform float time,mono,vignette,quality,nearZ,farZ,impact;varying vec2 v;
float luma(vec3 a){return dot(a,vec3(.2126,.7152,.0722));}
float depth(vec2 uv){float d=texture2D(depthMap,uv).r;return nearZ*farZ/(farZ-d*(farZ-nearZ));}
vec3 glow(vec2 uv){vec3 c=texture2D(frame,uv).rgb;return c*smoothstep(.94,2.65,luma(c));}
vec3 filmic(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
vec3 srgb(vec3 x){return mix(12.92*x,1.055*pow(max(x,0.),vec3(1./2.4))-.055,step(.0031308,x));}
void main(){vec3 c=texture2D(frame,v).rgb;float z=depth(v);float occ=0.;
 if(quality>.5&&z<37.){float radius=clamp(48./max(1.,z),2.,13.);for(int i=0;i<8;i++){float rotation=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));float a=float(i)*.785398+rotation*6.28318;vec2 d=vec2(cos(a),sin(a))*pixel*radius;float dz=z-depth(v+d);occ+=smoothstep(.036,.26,dz)*(1.-smoothstep(.64,1.45,dz));}c*=1.-.30*occ/8.;}
 if(quality>.5){vec2 k=pixel*3.4;c+=.047*(glow(v+vec2(k.x,k.y))+glow(v+vec2(-k.x,k.y))+glow(v+vec2(k.x,-k.y))+glow(v-k));}
 float lum=luma(c);vec3 graded=mix(vec3(lum),c,1.03)*vec3(1.025,1.,.963);graded+=vec3(.002,.005,.006)*exp(-lum*3.);
 float hot=smoothstep(1.18,2.45,c.r)*smoothstep(.43,1.18,c.r-c.b)*smoothstep(.18,.55,c.g/max(.01,c.r));
 float grey=.008+pow(max(0.,lum),1.13)*1.12;vec3 bw=mix(vec3(grey*.96,grey*.985,grey),vec3(1.82,.51,.055)*min(2.3,lum+.20),hot*.94);
 c=mix(graded,bw,mono);float edge=pow(clamp(16.*v.x*v.y*(1.-v.x)*(1.-v.y),0.,1.),.32);c*=mix(1.,edge,vignette+mono*.17);
 c=srgb(filmic(c*.93));float grain=fract(sin(dot(gl_FragCoord.xy+floor(time*24.)*.49,vec2(12.9898,78.233)))*43758.5453)-.5;c+=grain*(.011+mono*.011);
 c+=impact*.025;gl_FragColor=vec4(c,1.);}
`
export class Film {
  renderer: T.WebGLRenderer
  private target: T.WebGLRenderTarget
  private scene = new T.Scene()
  private camera = new T.Camera()
  private mat: T.ShaderMaterial
  quality = 1
  vignette = 0.23
  scale = 1
  w = 1
  h = 1
  lastDraws = 0
  lastTriangles = 0
  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.toneMapping = T.NoToneMapping
    this.renderer.info.autoReset = false
    this.target = new T.WebGLRenderTarget(4, 4, {
      type: this.renderer.extensions.has('EXT_color_buffer_float')
        ? T.HalfFloatType
        : T.UnsignedByteType,
      depthBuffer: true,
      samples: 0,
    })
    this.target.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType)
    this.mat = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        frame: { value: this.target.texture },
        depthMap: { value: this.target.depthTexture },
        pixel: { value: new T.Vector2() },
        time: { value: 0 },
        mono: { value: 0 },
        vignette: { value: 0.23 },
        impact: { value: 0 },
        quality: { value: 1 },
        nearZ: { value: 0.13 },
        farZ: { value: 320 },
      },
      vertexShader: vertex,
      fragmentShader: film,
    })
    this.scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.mat))
  }
  resize(w: number, h: number) {
    this.w = w
    this.h = h
    const ratio = Math.min(devicePixelRatio || 1, 1.5) * this.scale,
      ww = Math.max(2, Math.round(w * ratio)),
      hh = Math.max(2, Math.round(h * ratio))
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(ww, hh, false)
    this.target.setSize(ww, hh)
    this.mat.uniforms.pixel.value.set(1 / ww, 1 / hh)
  }
  setQuality(q: number) {
    this.quality = q
    this.scale = q === 0 ? 0.76 : q === 2 ? 1.12 : 1
    this.resize(this.w, this.h)
  }
  render(
    scene: T.Scene,
    cam: T.PerspectiveCamera,
    time: number,
    mono: number,
    impact = 0,
  ) {
    const r = this.renderer,
      u = this.mat.uniforms
    u.time.value = time
    u.mono.value = clamp(mono, 0, 1)
    u.vignette.value = this.vignette
    u.quality.value = this.quality
    u.impact.value = impact
    u.nearZ.value = cam.near
    u.farZ.value = cam.far
    r.info.reset()
    r.setRenderTarget(this.target)
    r.render(scene, cam)
    r.setRenderTarget(null)
    r.render(this.scene, this.camera)
    this.lastDraws = r.info.render.calls
    this.lastTriangles = r.info.render.triangles
  }
}
