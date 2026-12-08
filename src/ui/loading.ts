const loading = document.getElementById('loading')!
const status = loading.querySelector<HTMLElement>('[data-loading-status]')!
const canvas = document.getElementById('game')!

export function setLoadingStatus(message: string) {
  status.textContent = message
}

export function revealFirstFrame() {
  performance.mark('windtrace:first-frame')
  canvas.setAttribute('aria-busy', 'false')
  loading.dataset.state = 'ready'
  loading.setAttribute('aria-hidden', 'true')
  window.setTimeout(() => { loading.hidden = true }, 340)
}

export function failLoading(message: string) {
  canvas.setAttribute('aria-busy', 'false')
  loading.dataset.state = 'failed'
  setLoadingStatus(message)
}
