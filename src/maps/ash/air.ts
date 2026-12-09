import { Vector3 } from 'three'

// Unit direction toward the present sun. Archival projection uses its own fixed origin.
export const sunlight = new Vector3(-.59, .268, .807).normalize()
export const layeredAir = /* glsl */`
  vec3 ashAerial(vec3 radiance, vec3 p, vec3 eye, vec3 sun) {
    vec3 path = p-eye;
    float distanceM = length(path);
    float lengthM = max(0.,distanceM-22.);
    float low = exp(-max(0.,.5*(p.y+eye.y))*.035);
    float opticalDepth = lengthM*(.0022+.0034*low);
    float forward = pow(max(0.,dot(path/max(distanceM,.001),sun)),8.);
    vec3 air = mix(vec3(.48,.61,.70),vec3(1.04,1.08,1.08),forward);
    return mix(radiance,air,1.-exp(-opticalDepth));
  }
`
