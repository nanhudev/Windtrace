import type { Run } from './run'
import type { Film } from '../render/film'
import { report } from '../core/capture'
export async function record(
  g: Run,
  f: Film,
  name = 'V02-gameplay',
  duration = 11500,
) {
  if (!window.MediaRecorder) return
  const type = [
    'video/mp4;codecs=avc1.42001f,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ].find(MediaRecorder.isTypeSupported)
  if (!type) return
  const stream = f.canvas.captureStream(60),
    ctx = g.sound.ctx,
    audio = ctx?.createMediaStreamDestination(),
    mix = g.sound.mix
  if (audio && mix) {
    mix.connect(audio)
    for (const t of audio.stream.getAudioTracks()) stream.addTrack(t)
  }
  const chunks: BlobPart[] = [],
    rec = new MediaRecorder(stream, {
      mimeType: type,
      videoBitsPerSecond: 6_500_000,
      audioBitsPerSecond: 144000,
    }),
    start = performance.now()
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  rec.onstop = async () => {
    const blob = new Blob(chunks, { type: rec.mimeType }),
      extension = type.includes('mp4') ? 'mp4' : 'webm'
    await fetch('/__windtrace_capture?name=' + name + '.' + extension, {
      method: 'POST',
      body: blob,
    })
    await report(
      name === 'V02-gameplay' ? 'V02-recording' : name + '-recording',
      {
        bytes: blob.size,
        wallSeconds: (performance.now() - start) / 1000,
        type: rec.mimeType,
        audioState: ctx?.state,
        parries: g.parries,
        counters: g.counters,
        kills: g.kills,
        source: 'live WebGL canvas and game audio bus',
      },
    )
    if (audio && mix) mix.disconnect(audio)
    for (const t of stream.getTracks()) t.stop()
    g.pause()
  }
  rec.start(500)
  setTimeout(() => {
    if (rec.state === 'recording') rec.stop()
  }, duration)
}
