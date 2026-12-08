import assert from 'node:assert/strict'
import test from 'node:test'
import { DataTexture, Texture } from 'three'
import { masterColors, tailorUV, travelerCape, travelerCloth, travelerScarf, travelerSurface } from '../src/actors/traveler-material'

test('garments keep separated light values without allocating garment texture maps', () => {
  const luminance = ([r, g, b]: number[]) => .2126 * r + .7152 * g + .0722 * b
  assert.ok(luminance(masterColors('lining', 0)) > 3 * luminance(masterColors('outer', 1)))
  assert.ok(luminance(masterColors('shadow', 1)) < (2/3) * luminance(masterColors('outer', 0)))
  assert.equal(travelerScarf, travelerCape)
  for (const cloth of [travelerCloth, travelerCape]) {
    assert.equal(cloth.vertexColors, true)
    assert.ok(Object.values(cloth).every(value => !(value instanceof Texture)))
  }
})

test('every saber fitting keeps one finish across its UV range, even when minified', () => {
  const material = travelerSurface()
  const dye = material.map as DataTexture, orm = material.roughnessMap as DataTexture
  assert.equal(orm, material.metalnessMap)
  assert.equal(dye.generateMipmaps, false)
  assert.equal(orm.generateMipmaps, false)
  const swatch = (u: number) => Math.floor(u * dye.image.width)
  const roughness: number[] = [], metalness: number[] = []
  const slots = new Set<number>()
  for (const finish of ['iron', 'bronze', 'lacquer', 'lining', 'braid'] as const) {
    const slot = swatch(tailorUV(finish, 0, 0)[0])
    assert.equal(swatch(tailorUV(finish, 1, 1)[0]), slot)
    slots.add(slot)
    roughness.push(orm.image.data[slot * 4 + 1])
    metalness.push(orm.image.data[slot * 4 + 2])
  }
  assert.equal(slots.size, 5)
  assert.ok(roughness[2] < roughness[3] && roughness[3] < roughness[4])
  assert.ok(metalness.slice(0, 2).every(n => n > 200) && metalness.slice(2).every(n => n < 25))
})
