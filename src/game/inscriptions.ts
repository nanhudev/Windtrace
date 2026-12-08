import { inscriptionAt } from './chapter-story'

export class MeadowInscriptions {
  private current?: ReturnType<typeof inscriptionAt>
  private age = 0

  get opacity() { return Math.max(0, Math.min(1, this.age / .4, (3 - this.age) / .65)) }

  update(x: number, z: number, completed: boolean, quiet: boolean, dt: number, read: Set<string>) {
    if (!quiet) {
      this.current = undefined
      this.age = 0
      return
    }
    if (!this.current) {
      this.current = inscriptionAt(x, z, completed, read)
      this.age = 0
    }
    if (!this.current) return
    this.age += dt
    if (this.age >= 1.35) read.add(this.current.id)
    if (this.age >= 3) {
      this.current = undefined
      return
    }
    return this.current
  }
}
