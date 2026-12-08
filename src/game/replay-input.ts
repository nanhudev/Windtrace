import type { Input } from '../core/input'

export function turnCamera(input: Input, movementX: number) {
  if (input.active) input.lookBy(movementX, 0)
}
