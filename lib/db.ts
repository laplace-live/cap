import Dexie, { type EntityTable } from 'dexie'

export interface Clip {
  id: string
  sourceKey: string
  name: string
  startSec: number
  endSec: number
}

const db = new Dexie('laplace-cap') as Dexie & {
  clips: EntityTable<Clip, 'id'>
}

db.version(1).stores({
  clips: 'id, sourceKey',
})

export { db }
