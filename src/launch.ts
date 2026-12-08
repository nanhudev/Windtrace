import './ui/style.css'
import { Sound } from './game/audio'
import { JourneyStore, summarizeJourney } from './flow/persistence'
import { titleMarkup } from './ui/menu'

const loading = document.getElementById('loading')!
const ui = document.getElementById('ui')!
const sound = new Sound()
let requested: string | undefined
let runtime: Promise<void> | undefined

function enter() {
  return runtime ??= import('./main').then(({ boot }) => boot(sound)).then(() => {
    ui.removeEventListener('click', open, true)
    if (requested) ui.querySelector<HTMLButtonElement>('[data-action="' + requested + '"]')?.click()
  }).catch((error) => {
    loading.hidden = false
    loading.querySelector('span')!.textContent = '未能启动游戏：' + String(error?.message ?? error)
    console.error(error)
  })
}
function open(event: MouseEvent) {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action]')
  if (!button || button.disabled) return
  event.stopImmediatePropagation()
  if (requested) return
  sound.init()
  requested = button.dataset.action
  loading.hidden = false
  requestAnimationFrame(() => { void enter() })
}

if (import.meta.env.DEV) void enter()
else {
  const save = new JourneyStore()
  ui.className = 'mode-title'
  ui.innerHTML = titleMarkup(summarizeJourney(save.checkpoint), save.result)
  ui.addEventListener('click', open, true)
  loading.hidden = true
  performance.mark('windtrace:title-ready')
  // Prepare the animated backdrop after the title can accept input.
  setTimeout(() => { void enter() }, 1200)
}
