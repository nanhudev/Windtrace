import fs from 'node:fs'
import { maps, texKinds } from './sculpt.mjs'
const output = new URL('../.runtime/asset-references/', import.meta.url)
fs.mkdirSync(output, { recursive: true })
for (const k of texKinds) {
  for (const [label, buf] of Object.entries(maps(k)))
    fs.writeFileSync(new URL(k + '-' + label + '.png', output), buf)
}
