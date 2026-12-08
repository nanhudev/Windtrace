import * as T from 'three'

// The thin layer in the riverbed is sampled along the sight line. It can lie in
// front of a high, distant wall even when neither end of the ray sits inside it.
const lowMist = /* glsl */`
  float ashRiverAir(vec3 p) {
    float crossRiver = p.z - 46.0 - p.x * .23;
    float hollow = exp(-crossRiver * crossRiver * .0013);
    float breeze = sin(p.x * .052 - uAshWeatherTime * .078 +
                       .9 * sin(p.z * .09 + uAshWeatherTime * .032));
    float crown = 1.9 + 1.05 * breeze;
    return hollow * exp(-max(0.0, p.y - crown) * .69) * (.83 + .15 * breeze);
  }
  float ashMistColumn(vec3 eye, vec3 surface) {
    vec3 segment = surface - eye;
    float path = length(segment);
    if (min(eye.y, surface.y) > 13.0 || path < 1.0) return 0.0;
    float start = clamp((eye.z - .23 * eye.x - 46.) /
      (abs(segment.z - .23 * segment.x) < .01 ? .01 : .23 * segment.x - segment.z), 0., 1.);
    // Bound the sampling interval around the crossing, not the whole horizon.
    float halfSpan = min(1., 49. / max(.1, abs(segment.z - .23 * segment.x)));
    float a = max(0., start - halfSpan), b = min(1., start + halfSpan);
    vec3 first = eye + segment * a, delta = segment * (b-a);
    float depth = ashRiverAir(first + delta * .1127) * .2778
                + ashRiverAir(first + delta * .5) * .4444
                + ashRiverAir(first + delta * .8873) * .2778;
    return min(.43, 1.0 - exp(-depth * (b-a) * path * .0108));
  }
`

function quarryFinish(name: string, color: string, roughness: number, metalness: number,
  wear: number, clock: { value: number }) {
  const mat = new T.MeshStandardMaterial({ name, color, roughness, metalness, vertexColors: true })
  mat.customProgramCacheKey = () => 'ash-cut-stone-v2'
  mat.onBeforeCompile = shader => {
    shader.uniforms.uAshWeatherTime = clock
    shader.uniforms.uAshCutWear = { value: wear }
    shader.vertexShader = 'varying vec3 vAshStonePos;\n' + shader.vertexShader
      .replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 ashStonePos = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          ashStonePos = instanceMatrix * ashStonePos;
        #endif
        vAshStonePos = (modelMatrix * ashStonePos).xyz;
      `)
    shader.fragmentShader = 'varying vec3 vAshStonePos;\nuniform float uAshWeatherTime,uAshCutWear;\n' + lowMist + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 ashStone = vAshStonePos;
        // Wavelengths of several metres keep even the closest view clean.
        float ashMeasuredBed = ashStone.y + .084*ashStone.x + .043*ashStone.z
          + .71*sin(ashStone.x*.057 + ashStone.z*.034);
        float ashMineral = smoothstep(-.83,.81,sin(ashMeasuredBed*.48 + sin(ashMeasuredBed*.213)*1.13));
        float ashStain = .5 + .5*sin(ashStone.x*.079 - ashStone.z*.109 + ashStone.y*.034
                         + .76*sin(ashStone.x*.18 + ashStone.z*.047));
        float ashErosion = (.54*ashMineral+.46*ashStain-.48)*uAshCutWear;
        diffuseColor.rgb *= 1.+vec3(.34,.29,.21)*ashErosion;
        // The high courtyard loses colour in broad, horizontal bleaching fields.
        float ashWash = smoothstep(17.,34.,ashStone.y) * (.64 + .36*ashMineral);
        diffuseColor.rgb *= mix(vec3(1.),vec3(1.045,1.039,1.022),ashWash);
      `)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + .105 * ashErosion, .38, .96);
      `)
      .replace('#include <opaque_fragment>', `
        float ashMist = ashMistColumn(cameraPosition, vAshStonePos);
        outgoingLight = mix(outgoingLight, vec3(.55,.61,.64), ashMist);
        #include <opaque_fragment>
      `)
  }
  return mat
}

export function createStoneMaterials(clock = { value: 0 }) {
  return {
    stone: quarryFinish('谷石 · 铅灰', '#b6b5af', .82, .015, 1., clock),
    limestone: quarryFinish('日蚀面 · 漂白石灰岩', '#dedcd1', .86, .008, .78, clock),
    shadow: quarryFinish('沟缝 · 页板', '#888a89', .9, .016, 1.18, clock),
    iron: quarryFinish('折铁 · 冷铸', '#51595a', .64, .36, .67, clock),
  }
}
