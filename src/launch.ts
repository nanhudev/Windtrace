import './ui/style.css'
import { enterPassage } from './flow/passage'
import { Sound } from './game/audio'
import { JourneyStore, summarizeJourney } from './flow/persistence'
import { titleMarkup } from './ui/menu'
import { failLoading, revealFirstFrame, setLoadingStatus } from './ui/loading'

const ui = document.getElementById('ui')!
const sound = new Sound()
let requested: string | undefined
let runtime: Promise<void> | undefined

function enter() {
  return runtime ??= import('./main').then(({ boot }) => boot(sound, { status: setLoadingStatus })).then(() => {
    revealFirstFrame()
    ui.removeEventListener('click', open, true)
    if (requested) ui.querySelector<HTMLButtonElement>('[data-action="' + requested + '"]')?.click()
  }).catch((error) => {
    failLoading('未能启动游戏：' + String(error?.message ?? error))
    console.error(error)
  })
}
function open(event: MouseEvent) {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action]')
  if (!button || button.disabled) return
  event.stopImmediatePropagation()
  if (requested) return
  if (button.dataset.action==='passage') return enterPassage()
  sound.init()
  requested = button.dataset.action
  requestAnimationFrame(() => { void enter() })
}

if (import.meta.env.DEV || new URLSearchParams(location.search).has('journey')) void enter()
else {
  const save = new JourneyStore()
  ui.className = 'mode-title'
  ui.innerHTML = titleMarkup(summarizeJourney(save.checkpoint), save.result)
  ui.addEventListener('click', open, true)
  performance.mark('windtrace:title-ready')
  // Prepare the animated backdrop after the title can accept input.
  setTimeout(() => { void enter() }, 1200)
}
