// Compatibility for blade review tools and the legacy numeric stage protocol.
import { strokes, katanaRootCurve } from '../weapons/katana-curves'
import { sampleCurve } from '../weapons/module'
export type { CurveKnot as Knot } from '../weapons/module'
export { sampleCurve as curve } from '../weapons/module'
export { strokes }
const groundSteps = strokes.map((_, index) => katanaRootCurve(index))
export const strokeTravel = (stage: number, phase: number) => sampleCurve(strokes[stage].line, phase)
export const rootDistance = (stage: number, phase: number) => sampleCurve(groundSteps[stage], phase)
