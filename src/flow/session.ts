import type { Run } from '../game/run'
import { JourneyStore, summarizeJourney } from './persistence'

import { SettingsManager } from './settings'
import { availableStorage, type BrowserStorage } from './storage'
import { atFire, finishStage, savePassage, type CampAction } from './passage'

export class Session {
  readonly saves: JourneyStore
  readonly settingsManager: SettingsManager
  private ownsJourney = false
  private saveClock = 0
  camp: Run['passage']
  campSaved = true

  constructor(readonly game: Run, private readonly storage: BrowserStorage | undefined = availableStorage()) {
    this.camp=game.passage
    this.saves = new JourneyStore(game.map ? null : storage)
    this.settingsManager = new SettingsManager(game.map && !game.passage ? null : storage)
    if (game.map && !game.passage) this.settingsManager.update({ lookMode: 'drag', quality: 0 })
    game.trialBest = this.saves.trialBest
    game.onCheckpointChange = () => this.save()
    game.flow.subscribe((state, previous) => {
      if (state.mode==='won' && this.camp?.phase==='fight') {
        const next=finishStage(this.camp,game)
        this.campSaved=savePassage(next,this.camp,storage)
        this.camp=next
      }
      if (previous.mode !== 'opening' && previous.panel === 'settings' &&
          state.mode !== 'opening' && state.panel !== 'settings') this.settingsManager.cancel()
      if (!this.ownsJourney || state.mode === previous.mode) return
      if (state.mode === 'play' || state.mode === 'pause') this.save()

      if (state.mode === 'won' || state.mode === 'lost') {
        const saved = state.mode === 'won' ? game.checkpoint() : this.saves.checkpoint
        this.saves.settle({
          outcome: state.mode,
          elapsed: game.elapsed,
          kills: game.kills,
          parries: game.parries,
        }, saved)
        this.ownsJourney = false
      }
    })
    window.addEventListener('pagehide', () => this.save())
  }

  get settings() { return this.settingsManager.value }
  useFire(action: CampAction) {
    if (!this.camp || this.game.mode!=='won') return
    const next=atFire(this.camp,action)
    if (next===this.camp) return
    this.campSaved=savePassage(next,this.camp,this.storage)
    if (!this.campSaved) return
    this.camp=next
    this.game.equip(next)
    if (action==='advance') this.game.depart(next)
  }
  get canSaveSettings() { return this.settingsManager.canPersist }

  openSettings() {
    const state = this.game.flow.state
    if ((state.mode !== 'title' && state.mode !== 'pause') || state.panel !== 'home') return false
    this.settingsManager.begin()
    return this.game.flow.panel('settings')
  }

  closeSettings(save: boolean) {
    const state = this.game.flow.state
    if (state.mode === 'opening' || state.panel !== 'settings') return false
    if (save) this.settingsManager.save()
    else this.settingsManager.cancel()
    return this.game.flow.panel('home')
  }

  previewCombatSound() { this.game.sound.previewCombatSound() }
  previewUiSound() { this.game.sound.previewUiSound() }

  hasSave() { return this.getSaveSummary() !== null }

  getSaveSummary() {
    if (this.game.mode === 'title') this.saves.refresh()
    return summarizeJourney(this.saves.checkpoint)
  }

  newJourney(confirmed = false) {
    if (this.game.mode === 'title' && !confirmed && this.hasSave()) {
      this.game.flow.panel('replace')
      return false
    }
    return this.startNewGame()
  }

  startNewGame() {
    if (this.game.mode !== 'title' && this.game.mode !== 'won' && this.game.mode !== 'lost') return false
    if (this.game.map) {
      this.game.start()
      return true
    }
    this.clearSave(true)
    this.ownsJourney = true
    this.game.start(undefined, false, { opening: this.settings.autoOpening && !this.saves.seenOpening })
    return true
  }

  continueGame() {
    if (this.game.mode !== 'title') return false
    this.saves.refresh()
    const checkpoint = this.saves.checkpoint
    if (!checkpoint) return false
    this.ownsJourney = true
    this.saveClock = 0
    this.game.start(checkpoint.seed, false, { checkpoint })
    return true
  }

  clearSave(replace = false) {
    this.ownsJourney = false
    this.saveClock = 0
    return this.saves.clear(replace)
  }

  continueExploring() {
    if (this.game.mode !== 'won' || this.game.practice || !this.game.completed) return false
    this.ownsJourney = true
    this.saveClock = 0
    return this.game.flow.go('play')
  }

  practice() {
    if (this.game.map || !['title', 'won', 'lost'].includes(this.game.mode)) return
    this.ownsJourney = false
    this.game.start(undefined, true)
  }

  retry() {
    if (this.game.passage) {
      this.game.start(this.game.passage.seed)
      return
    }
    if (this.game.practice) this.practice()
    else this.startNewGame()
  }

  replayOpening() {
    if (this.game.map) return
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
    if (this.game.passage) { location.replace('./'); return }
    this.save()
    this.ownsJourney = false
    this.saves.refresh()
    this.game.title()
  }


  update(dt: number) {
    if (this.game.practice) this.saves.rememberTrialBest(this.game.trialBest)
    if (!this.ownsJourney || this.game.mode !== 'play') return
    this.saveClock += dt
    if (this.saveClock >= 4) this.save()
  }

  private save() {
    if (!this.ownsJourney || this.game.mode !== 'play' && this.game.mode !== 'pause') return
    const checkpoint = this.game.checkpoint()
    if (!checkpoint) return
    this.saveClock = 0
    this.ownsJourney = this.saves.save(checkpoint)
  }
}
