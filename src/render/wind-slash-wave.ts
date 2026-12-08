import * as T from 'three'
import { TUNE } from '../core/config'
import type { BladeTone } from './technique-effects'

const afterglow = 0.28
const vertex = `
uniform float front, maxRange, halfAngle, crestHeight, slope, arch;
varying vec2 ribbon;

void main() {
  ribbon = uv;
  float across = position.x;
  float taper = pow(max(0.0, 1.0 - across * across), 0.53);
  float depth = mix(0.44, 2.14, taper) * mix(0.62, 1.0, front / maxRange);
  float radius = max(0.04, front - depth * (1.0 - uv.y));
  float angle = across * halfAngle;
  float x = sin(angle) * radius;
  float dome = arch * (radius / maxRange) * (1.0 - across * across);
  float fold = mix(0.37, 1.38, front / maxRange) * sin(uv.y * 3.14159) * taper;
  vec3 point = vec3(x, crestHeight - x * slope + dome + fold, cos(angle) * radius);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.0);
}`

const fragment = `
uniform float life, clock, palette;
varying vec2 ribbon;

float strand(float at, float width) {
  return 1.0 - smoothstep(width, width + max(fwidth(ribbon.y), 0.003), abs(ribbon.y - at));
}
void main() {
  float u = ribbon.x;
  float r = ribbon.y;
  float taper = smoothstep(0.0, 0.10, u) * (1.0 - smoothstep(0.90, 1.0, u));
  float turbulence = sin(46.0 * u + 7.0 * r - clock * 11.0);
  float silk = sin(75.0 * u - r * 24.0 + 1.9 * turbulence);
  float veil = smoothstep(0.03 + turbulence * 0.08, 0.67, r)
    * (1.0 - smoothstep(0.92, 1.0, r));
  float hotEdge = strand(0.955, 0.015);
  float flare = strand(0.919, 0.049);
  float split = strand(0.73 + 0.027 * turbulence, 0.017);
  float filament = strand(0.49 + 0.09 * sin(u * 18.0 - clock * 4.0), 0.010)
    * smoothstep(-0.72, 0.45, silk);
  float fibers = strand(0.29 + 0.065 * turbulence, 0.007)
    * smoothstep(0.04, 0.74, silk);

  vec3 color = mix(vec3(0.07, 0.025, 0.16), vec3(1.55, 0.32, 3.26), veil * 0.85);
  color = mix(color, vec3(2.88, 0.67, 4.95), max(split, flare * 0.85));
  color = mix(color, vec3(1.47, 0.64, 3.82), max(filament, fibers));
  color = mix(color, vec3(4.2, 3.4, 5.05), hotEdge);
  float glow = max(hotEdge, max(split*.7, flare*.82));
  vec3 jade = mix(vec3(.12, 1.78, 1.26), vec3(2.15, 4.35, 3.88), glow);
  vec3 ember = mix(vec3(2.32, .41, .12), vec3(4.9, 2.85, .71), glow);
  color = mix(color, jade, step(.5, palette) * (1.0 - step(1.5, palette)));
  color = mix(color, ember, step(1.5, palette));
  float alpha = max(veil * (0.34 + 0.13 * silk), max(0.81 * split, 0.76 * filament));
  alpha = max(alpha, max(0.56 * fibers, max(hotEdge, flare * 0.58)));
  alpha *= taper * life;
  if (alpha < 0.012) discard;
  gl_FragColor = vec4(color, alpha);
}`

export class WindSlashWave {
  private material = new T.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      front: { value: 0 },
      maxRange: { value: TUNE.combat.windSlash.range },
      halfAngle: { value: TUNE.combat.windSlash.halfAngle },
      crestHeight: { value: TUNE.combat.windSlash.height },
      slope: { value: TUNE.combat.windSlash.slope },
      arch: { value: TUNE.combat.windSlash.arch },
      life: { value: 0 },
      clock: { value: 0 },
      palette: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
  })
  readonly mesh = new T.Mesh(new T.PlaneGeometry(2, 1, 72, 12), this.material)
  private remaining = 0

  constructor() {
    this.mesh.name = 'wind-slash-wave'
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }

  start(origin: T.Vector3, facing: number, tone: BladeTone = 'default') {
    this.mesh.position.copy(origin)
    this.mesh.rotation.y = facing
    this.material.uniforms.clock.value = 0
    this.material.uniforms.palette.value = tone === 'jade' ? 1 : tone === 'ember' ? 2 : 0
  }

  advance(front: number) {
    this.material.uniforms.front.value = front
    this.remaining = afterglow
  }

  update(dt: number) {
    this.remaining = Math.max(0, this.remaining - dt)
    this.mesh.visible = this.remaining > 0
    if (!this.mesh.visible) return
    this.material.uniforms.clock.value += dt
    this.material.uniforms.life.value = (this.remaining / afterglow) ** 1.8
  }

  clear() {
    this.remaining = 0
    this.mesh.visible = false
  }
}
