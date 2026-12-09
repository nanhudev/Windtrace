// Metres in the player's model space. These are also the points sampled by combat.
// The mesh is baked to this size; draw, carry and first person use the same rigid object.
export const katanaSectionScale = .75
export const katanaGripLead = .044
export const katanaSeat = .09675 + katanaGripLead
export const katanaSocketLayout = {
  bladeBase: [0, 0, .164], bladeTip: [.048, 0, 1.10],
  offhandGripAnchor: [0, 0, -.12375], scabbardMouth: [0, .078, 0],
} as const
