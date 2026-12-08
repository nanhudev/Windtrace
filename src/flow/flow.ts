export type PlayMode = 'title' | 'play' | 'pause' | 'insight' | 'won' | 'lost'
export type Mode = PlayMode | 'opening'
export type Panel = 'home' | 'settings' | 'replace'
type OpeningTarget = 'title' | 'pause' | 'play'

export type FlowState =
  | { mode: PlayMode; panel: Panel }
  | { mode: 'opening'; target: OpeningTarget; returnPanel: Panel }

const exits: Record<PlayMode, readonly PlayMode[]> = {
  title: ['play'],
  play: ['pause', 'insight', 'won', 'lost', 'title'],
  pause: ['play', 'title'],
  insight: ['play', 'title'],
  won: ['title', 'play'],
  lost: ['title', 'play'],
}

export class GameFlow {
  private current: FlowState = { mode: 'title', panel: 'home' }
  private listeners = new Set<(state: FlowState, previous: FlowState) => void>()

  get state() {
    return this.current
  }

  subscribe(listener: (state: FlowState, previous: FlowState) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private enter(state: FlowState) {
    const previous = this.current
    this.current = state
    for (const listener of this.listeners) listener(state, previous)
    return true
  }

  go(mode: PlayMode) {
    const from = this.current.mode
    if (from === 'opening') return false
    if (mode === from) return true
    if (!exits[from].includes(mode)) return false
    return this.enter({ mode, panel: 'home' })
  }

  panel(panel: Panel) {
    const state = this.current
    if (state.mode === 'opening' || state.panel === panel) return false
    if (panel === 'settings' && state.mode !== 'title' && state.mode !== 'pause') return false
    if (panel === 'replace' && state.mode !== 'title') return false
    return this.enter({ mode: state.mode, panel })
  }

  opening(target: OpeningTarget) {
    const state = this.current
    if (state.mode === 'opening' || state.mode === 'play' || state.mode === 'insight') return false
    if (target !== 'play' && state.mode !== target) return false
    return this.enter({
      mode: 'opening',
      target,
      returnPanel: target !== 'play' && state.panel === 'settings' ? 'settings' : 'home',
    })
  }

  finishOpening() {
    const state = this.current
    if (state.mode !== 'opening') return false
    return this.enter({ mode: state.target, panel: state.returnPanel })
  }
}
