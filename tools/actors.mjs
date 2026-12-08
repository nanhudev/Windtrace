import fs from 'node:fs'
import { maps, texKinds } from './sculpt.mjs'
fs.mkdirSync('public/assets', { recursive: true })
for (const k of texKinds) {
  for (const [label, buf] of Object.entries(maps(k)))
    fs.writeFileSync('public/assets/' + k + '-' + label + '.png', buf)
}
