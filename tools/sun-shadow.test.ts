import assert from 'node:assert/strict'
import test from 'node:test'
import { DirectionalLight, PerspectiveCamera, Vector3 } from 'three'
import { sunDirection } from '../src/render/daylight'
import { FollowingSunShadow } from '../src/world/sun-shadow'
import { campSites, spawnSite, towerSite } from '../src/world/chapter'
import { height } from '../src/world/terrain'

test('the travelling sun covers the road and both wings without shifting the fractional texel phase', () => {
  const sun = new DirectionalLight()
  const tracking = new FollowingSunShadow(sun, sunDirection)
  const eye = new PerspectiveCamera()
  const fixed = new Vector3(6.43, 3.75, -17.23)
  const phase = () => fixed.clone().applyMatrix4(sun.shadow.matrix).multiplyScalar(sun.shadow.mapSize.x)
  const subject = new Vector3()
  let previous: Vector3 | undefined
  for (const site of [spawnSite, ...campSites, towerSite]) {
    subject.set(site.x, height(site.x, site.z), site.z)
    assert.ok(tracking.update(subject, eye))
    assert.ok(sun.shadow.getFrustum().containsPoint(subject))
    assert.ok(sun.position.clone().sub(sun.target.position).normalize().distanceTo(sunDirection) < 1e-10)
    const texel = phase()
    if (previous) {
      for (const delta of [texel.x - previous.x, texel.y - previous.y])
        assert.ok(Math.abs(delta - Math.round(delta)) < 1e-8)
    }
    previous = texel
  }
  assert.equal(tracking.update(subject, eye), false)
  subject.x += .05
  assert.equal(tracking.update(subject, eye), false)
  tracking.setQuality(0)
  assert.ok(tracking.update(subject, eye))
  assert.equal(sun.shadow.mapSize.x, 1024)
  assert.ok(sun.shadow.getFrustum().containsPoint(subject))
})
