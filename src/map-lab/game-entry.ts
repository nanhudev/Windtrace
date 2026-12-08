import '../ui/style.css'
import { Sound } from '../game/audio'
import { loadMapFactory, mapId } from '../maps/loader'
import { mountMap } from '../maps/mount'
import { TUNE } from '../core/config'
import { failLoading, revealFirstFrame, setLoadingStatus } from '../ui/loading'

// Shape only the existing wind bus; footfalls, settings volume and blade cues keep their own mix.
class MapGameSound extends Sound {
  hush?: () => number
  private ambientFilter?: { gain: GainNode; cutoff: BiquadFilterNode }

  override cinema(amount: number, gust = 0) {
    super.cinema(amount, gust)
    if (!this.hush || !this.ctx || !this.wind || !this.bus) return
    if (!this.ambientFilter) {
      const gain = this.ctx.createGain(), cutoff = this.ctx.createBiquadFilter()
      cutoff.type = 'lowpass'
      this.wind.disconnect(this.bus)
      this.wind.connect(cutoff).connect(gain).connect(this.bus)
      this.ambientFilter = { gain, cutoff }
    }
    const hush = this.hush(), now = this.ctx.currentTime
    this.ambientFilter.gain.gain.setTargetAtTime(1 - .86 * hush, now, .24)
    this.ambientFilter.cutoff.frequency.setTargetAtTime(12500 * Math.exp(-3.96 * hush), now, .27)
  }
}

const query = new URLSearchParams(location.search)
const id = mapId(query.get('__map_lab'))
if (!id) failLoading('找不到指定地图。')
else {
  const sound = new MapGameSound()
  Promise.all([loadMapFactory(id), import('../main')])
    .then(([factory, { boot }]) => boot(sound, {
      createMap(renderer, scene) {
        const mount = mountMap(factory, renderer, scene, TUNE.move.gravity)
        const bookmark = query.get('waypoint')
        const point = bookmark && mount.map.getWaypoints().find(node => node.id === bookmark)
        if (point) mount.map.getSpawn = () => point
        sound.hush = mount.map.windHush?.bind(mount.map)
        return mount
      },
      status: setLoadingStatus,
    }))
    .then(revealFirstFrame)
    .catch(error => {
      failLoading('地图载入失败。')
      console.error(error)
    })
}
