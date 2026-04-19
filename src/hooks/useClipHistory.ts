import { useCallback, useEffect, useRef } from 'react'

import { type Clip, db } from '@/lib/db'

const MAX_HISTORY = 50

type SingleClipCommand =
  | { type: 'add'; clip: Clip }
  | { type: 'delete'; clip: Clip; wasActive: boolean }
  | { type: 'update'; id: string; prev: Partial<Omit<Clip, 'id'>>; next: Partial<Omit<Clip, 'id'>> }

type ClipCommand = SingleClipCommand | { type: 'batch'; commands: SingleClipCommand[] }

type UseClipHistoryOptions = {
  clips: Clip[]
  activeClipId: string | null
  onActiveClipChange?: (id: string | null) => void
  sourceKey: string | null
}

export function useClipHistory({ clips, activeClipId, onActiveClipChange, sourceKey }: UseClipHistoryOptions) {
  const undoStackRef = useRef<ClipCommand[]>([])
  const redoStackRef = useRef<ClipCommand[]>([])
  const batchingRef = useRef<SingleClipCommand[] | null>(null)

  const clipsRef = useRef(clips)
  const activeClipIdRef = useRef(activeClipId)
  const onActiveClipChangeRef = useRef(onActiveClipChange)

  useEffect(() => {
    clipsRef.current = clips
  }, [clips])

  useEffect(() => {
    activeClipIdRef.current = activeClipId
  }, [activeClipId])

  useEffect(() => {
    onActiveClipChangeRef.current = onActiveClipChange
  }, [onActiveClipChange])

  const prevSourceKeyRef = useRef(sourceKey)
  useEffect(() => {
    if (sourceKey !== prevSourceKeyRef.current) {
      prevSourceKeyRef.current = sourceKey
      undoStackRef.current = []
      redoStackRef.current = []
    }
  }, [sourceKey])

  const commit = useCallback((cmd: ClipCommand) => {
    undoStackRef.current.push(cmd)
    if (undoStackRef.current.length > MAX_HISTORY) undoStackRef.current.shift()
    redoStackRef.current = []
  }, [])

  const push = useCallback(
    (cmd: SingleClipCommand) => {
      if (batchingRef.current) {
        batchingRef.current.push(cmd)
        return
      }
      commit(cmd)
    },
    [commit]
  )

  const selectNearest = useCallback((removedId: string) => {
    const all = clipsRef.current
    const idx = all.findIndex(c => c.id === removedId)
    const next = all[idx + 1] ?? all[idx - 1] ?? null
    onActiveClipChangeRef.current?.(next?.id ?? null)
  }, [])

  const addClip = useCallback(
    (clip: Clip) => {
      db.clips.add(clip)
      push({ type: 'add', clip })
    },
    [push]
  )

  const updateClip = useCallback(
    (id: string, patch: Partial<Omit<Clip, 'id'>>) => {
      const existing = clipsRef.current.find(c => c.id === id)
      if (!existing) {
        db.clips.update(id, patch)
        return
      }
      const prev: Partial<Omit<Clip, 'id'>> = {}
      if ('sourceKey' in patch) prev.sourceKey = existing.sourceKey
      if ('name' in patch) prev.name = existing.name
      if ('startSec' in patch) prev.startSec = existing.startSec
      if ('endSec' in patch) prev.endSec = existing.endSec
      if ('createdAt' in patch) prev.createdAt = existing.createdAt
      db.clips.update(id, patch)
      push({ type: 'update', id, prev, next: patch })
    },
    [push]
  )

  const removeClip = useCallback(
    (id: string) => {
      const existing = clipsRef.current.find(c => c.id === id)
      if (!existing) {
        db.clips.delete(id)
        return
      }
      const wasActive = id === activeClipIdRef.current
      db.clips.delete(id)
      push({ type: 'delete', clip: existing, wasActive })
    },
    [push]
  )

  const undoSingle = useCallback(
    (cmd: SingleClipCommand) => {
      switch (cmd.type) {
        case 'add':
          db.clips.delete(cmd.clip.id)
          if (activeClipIdRef.current === cmd.clip.id) selectNearest(cmd.clip.id)
          break
        case 'delete':
          db.clips.add(cmd.clip)
          if (cmd.wasActive) onActiveClipChangeRef.current?.(cmd.clip.id)
          break
        case 'update':
          db.clips.update(cmd.id, cmd.prev)
          break
      }
    },
    [selectNearest]
  )

  const redoSingle = useCallback(
    (cmd: SingleClipCommand) => {
      switch (cmd.type) {
        case 'add':
          db.clips.add(cmd.clip)
          onActiveClipChangeRef.current?.(cmd.clip.id)
          break
        case 'delete':
          db.clips.delete(cmd.clip.id)
          if (activeClipIdRef.current === cmd.clip.id) selectNearest(cmd.clip.id)
          break
        case 'update':
          db.clips.update(cmd.id, cmd.next)
          break
      }
    },
    [selectNearest]
  )

  const undo = useCallback(() => {
    const cmd = undoStackRef.current.pop()
    if (!cmd) return
    if (cmd.type === 'batch') {
      for (let i = cmd.commands.length - 1; i >= 0; i--) undoSingle(cmd.commands[i])
    } else {
      undoSingle(cmd)
    }
    redoStackRef.current.push(cmd)
  }, [undoSingle])

  const redo = useCallback(() => {
    const cmd = redoStackRef.current.pop()
    if (!cmd) return
    if (cmd.type === 'batch') {
      for (const sub of cmd.commands) redoSingle(sub)
    } else {
      redoSingle(cmd)
    }
    undoStackRef.current.push(cmd)
  }, [redoSingle])

  const batch = useCallback(
    (fn: () => void) => {
      if (batchingRef.current) {
        fn()
        return
      }
      batchingRef.current = []
      fn()
      const commands = batchingRef.current
      batchingRef.current = null
      if (commands.length === 1) {
        commit(commands[0])
      } else if (commands.length > 1) {
        commit({ type: 'batch', commands })
      }
    },
    [commit]
  )

  return { addClip, updateClip, removeClip, undo, redo, batch }
}
