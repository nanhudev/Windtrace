import type { Group, AnimationClip } from 'three'
export function createEnemyModel(kind: 'roamer' | 'beast' | 'guardian' | 'duelist'): { scene: Group; animations: AnimationClip[] }
