import Dexie, { type EntityTable } from 'dexie'

export interface Clip {
  id: string
  sourceKey: string
  name: string
  startSec: number
  endSec: number
  createdAt: number
}

export interface WaveformCache {
  sourceKey: string
  peaks: ArrayBuffer
  peakCount: number
  duration: number
  createdAt: number
}

const db = new Dexie('laplace-cap') as Dexie & {
  clips: EntityTable<Clip, 'id'>
  waveforms: EntityTable<WaveformCache, 'sourceKey'>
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

db.version(3).stores({
  clips: 'id, sourceKey, createdAt',
  waveforms: 'sourceKey',
})

export { db }
