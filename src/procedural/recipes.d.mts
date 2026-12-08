export const texKinds: readonly string[]
export function legacyHeight(kind: string): { size: number; heights: Float32Array }
export const vegetationProfiles: Record<string, {
  size: number
  detail: number
  tile: boolean
  sample(u: number, v: number): { height: number; color: readonly [number, number, number]; ao: number; roughness: number }
} | undefined>
