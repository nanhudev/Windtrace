import type { Run } from '../game/run'
import { JourneyStore, availableStorage, type Settings } from './persistence'
import { SettingsManager } from './settings'

export class Session {
  private storage = availableStorage()
  readonly saves = new JourneyStore(this.storage)
  readonly preferences = new SettingsManager(this.storage)
  private ownsJourney = false
  private replacing = false
  private saveClock = 0
  private lastKilled = 0

  constructor(readonly game: Run) {
    game.flow.subscribe((state, previous) => {
      if (state.mode !== 'opening' && state.panel === 'settings') this.preferences.begin()
      else if (state.mode !== 'opening') this.preferences.cancel()
      if (!this.ownsJourney) return
      if (state.mode !== previous.mode && (state.mode === 'play' || state.mode === 'pause')) this.save()
      if (state.mode === 'won' || state.mode === 'lost') {
        this.saves.settle({
          outcome: state.mode,
          elapsed: game.elapsed,
          kills: game.kills,
          parries: game.parries,
        })
        this.ownsJourney = false
      }
    })
    window.addEventListener('pagehide', () => this.save())
  }

  get settings() {
    return this.preferences.value
  }

  updateSettings(change: Partial<Settings>) {
    this.preferences.update(change)
  }

  closeSettings(save: boolean) {
    if (save) this.preferences.save()
    else this.preferences.cancel()
    this.game.flow.panel('home')
  }

  clearJourney() {
    if (!this.saves.clear()) return false
    this.ownsJourney = this.replacing = false
    return true
  }

  newJourney(confirmed = false) {
    if (this.game.mode !== 'title' && this.game.mode !== 'won' && this.game.mode !== 'lost') return
    this.saves.refresh()
    if (this.game.mode === 'title' && this.saves.checkpoint && !confirmed) {
      this.game.flow.panel('replace')
      return
    }
    this.ownsJourney = this.replacing = true
    this.saveClock = this.lastKilled = 0
    this.game.start(undefined, false, {
      opening: this.settings.autoOpening && !this.saves.seenOpening,
    })
  }

  continueJourney() {
    if (this.game.mode !== 'title') return
    this.saves.refresh()
    const checkpoint = this.saves.checkpoint
    if (!checkpoint) return
    this.ownsJourney = true
    this.replacing = false
    this.saveClock = this.lastKilled = 0
    this.game.start(checkpoint.seed, false, { checkpoint })
  }

  practice() {
    if (!['title', 'won', 'lost'].includes(this.game.mode)) return
    this.ownsJourney = this.replacing = false
    this.game.start(undefined, true)
  }

  retry() {
    if (this.game.practice) this.practice()
    else this.newJourney(true)
  }

  continueField() {
    if (this.game.mode !== 'won' || this.game.practice || this.game.remaining <= 0) return
    this.saves.refresh()
    this.ownsJourney = !this.saves.checkpoint
    this.replacing = false
    this.game.flow.go('play')
  }

  replayOpening() {
    const mode = this.game.mode
    if (mode !== 'title' && mode !== 'pause') return
    this.game.sound.init()
    this.game.flow.opening(mode)
  }

  finishOpening() {
    if (this.game.mode !== 'opening') return
    this.saves.rememberOpening()
    this.game.flow.finishOpening()
  }

  title() {
    this.save()
    this.ownsJourney = this.replacing = false
    this.saves.refresh()
    this.game.title()
  }

  update(dt: number) {
    if (!this.ownsJourney || this.game.mode !== 'play') return
    this.saveClock += dt
    if (this.saveClock >= 4 || this.game.kills !== this.lastKilled) this.save()
  }

  private save() {
    if (!this.ownsJourney || (this.game.mode !== 'play' && this.game.mode !== 'pause')) return
    const checkpoint = this.game.checkpoint()
    if (!checkpoint) return
    this.saveClock = 0
    this.lastKilled = this.game.kills
    this.ownsJourney = this.saves.save(checkpoint, this.replacing)
    this.replacing = false
  }
}
