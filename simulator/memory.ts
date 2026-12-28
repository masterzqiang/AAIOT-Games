import type { Collection, Documents, Store, Transaction } from '../server/store'

export type State = Record<string, unknown>
export function copy<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}
/** 串行提交到独立副本。持久化失败或业务抛错不会改动旧快照。 */
export function memoryStore(initial: State, persist: (s: State) => void = () => {}) {
  let state = copy(initial),
    tail = Promise.resolve()
  const read =
    (source: State) =>
    <K extends Collection>(name: K, key: string): Promise<Documents[K] | null> =>
      Promise.resolve(copy((source[name + '/' + key] as Documents[K]) || null))
  const store: Store & { snapshot(): State } = {
    snapshot: () => copy(state),
    get: (name, key) => read(state)(name, key),
    run<T>(work: (tx: Transaction) => Promise<T>) {
      const task = tail.then(async () => {
        const next = copy(state)
        let dirty = false
        const result = await work({
          get: read(next),
          *legacyAdmissions() {
            for (const [key, value] of Object.entries(next)) {
              const doc = value as Documents['admissions']
              if (key.startsWith('admissions/') && !doc.indexed) yield [key.slice('admissions/'.length), doc]
            }
          },
          async put(name, key, v) {
            next[name + '/' + key] = copy(v)
            dirty = true
          },
        })
        if (dirty) {
          persist(next)
          state = next
        }
        return copy(result)
      })
      tail = task.then(
        () => {},
        () => {},
      )
      return task
    },
  }
  return store
}
