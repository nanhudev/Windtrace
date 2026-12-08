import type { Input } from '../core/input'

// The playtest uses the same click-and-drag fallback as a player when pointer lock is unavailable.
export function turnCamera(input:Input,movementX:number) {
  const drag=!input.locked
  if(drag) input.canvas.dispatchEvent(new PointerEvent('pointerdown',{button:1,bubbles:true}))
  input.canvas.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX}))
  if(drag) window.dispatchEvent(new PointerEvent('pointerup',{button:1,bubbles:true}))
}
