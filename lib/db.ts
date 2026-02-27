import Dexie, { type EntityTable } from 'dexie'

export interface Clip {
  id: string
  sourceKey: string
  name: string
  startSec: number
  endSec: number
  createdAt: number
}

const db = new Dexie('laplace-cap') as Dexie & {
  clips: EntityTable<Clip, 'id'>
}

db.version(1).stores({
  clips: 'id, sourceKey',
})

db.version(2)
  .stores({
    clips: 'id, sourceKey, createdAt',
  })
  .upgrade(tx =>
    tx
      .table('clips')
      .toCollection()
      .modify(clip => {
        if (clip.createdAt === undefined) clip.createdAt = 0
      })
  )

export { db }
