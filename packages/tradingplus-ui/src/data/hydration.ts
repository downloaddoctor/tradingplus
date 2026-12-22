// Which stored data has been read back. Sync must not look at a store before that: empty would read as "deleted".
const done = new Set<string>()

export const markReady = (key: string): void => {
  done.add(key)
}
export const isReady = (key: string): boolean => done.has(key)
