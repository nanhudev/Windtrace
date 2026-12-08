export async function report(name: string, data: unknown) {
  await fetch('/__windtrace_capture?name=' + name + '.json', {
    method: 'POST',
    body: JSON.stringify(data, null, 2),
  })
}
export function screenshot(canvas: HTMLCanvasElement, name: string) {
  return new Promise<void>((resolve, reject) =>
    canvas.toBlob(async (b) => {
      try {
        if (!b) throw Error('No canvas pixels')
        await fetch('/__windtrace_capture?name=' + name + '.png', {
          method: 'POST',
          body: b,
        })
        resolve()
      } catch (e) {
        reject(e)
      }
    }),
  )
}
