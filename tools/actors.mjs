import { humanoid, beast } from './actor-recipes.mjs'
import fs from 'node:fs'
import { Model, maps, texKinds } from './sculpt.mjs'
fs.mkdirSync('public/assets', { recursive: true })
for (const k of texKinds) {
  for (const [label, buf] of Object.entries(maps(k)))
    fs.writeFileSync('public/assets/' + k + '-' + label + '.png', buf)
}
for (const kind of ['roamer', 'guardian', 'duelist']) humanoid(Model, kind).save('public/assets/' + kind + '.glb')
beast(Model).save('public/assets/beast.glb')
