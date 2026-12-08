import '../ui/style.css'
import { Sound } from '../game/audio'
import { loadMapFactory, mapId } from '../maps/loader'
import { mountMap } from '../maps/mount'
import { TUNE } from '../core/config'
import { failLoading, revealFirstFrame, setLoadingStatus } from '../ui/loading'

const id = mapId(new URLSearchParams(location.search).get('__map_lab'))
if (!id) failLoading('找不到指定地图。')
else {
  Promise.all([loadMapFactory(id), import('../main')])
    .then(([factory, { boot }]) => boot(new Sound(), {
      createMap: (renderer, scene) => mountMap(factory, renderer, scene, TUNE.move.gravity),
      status: setLoadingStatus,
    }))
    .then(revealFirstFrame)
    .catch(error => {
      failLoading('地图载入失败。')
      console.error(error)
    })
}
