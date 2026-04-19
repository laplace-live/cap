import { create } from 'zustand'

import type { TranscriptResult } from '@/hooks/useAsyncTranscription'

/**
 * Transient, non-persisted payload handed off to the `/editor` route by other
 * tabs (e.g. clicking a past transcription, or "View Transcript" after a
 * subtitle generation). URL search params on `/editor` cover external/deep-link
 * cases; this store covers in-memory data (parsed transcripts, local Files)
 * that can't be serialized into a query string.
 */
export type EditorPayload = {
  transcript: TranscriptResult | null
  filename: string | null
  audioUrl: string | null
  localMediaFile: File | null
}

const EMPTY: EditorPayload = {
  transcript: null,
  filename: null,
  audioUrl: null,
  localMediaFile: null,
}

type Store = {
  payload: EditorPayload
  setPayload: (p: Partial<EditorPayload>) => void
  clearPayload: () => void
}

export const useEditorPayload = create<Store>(set => ({
  payload: EMPTY,
  setPayload: p => set(state => ({ payload: { ...EMPTY, ...state.payload, ...p } })),
  clearPayload: () => set({ payload: EMPTY }),
}))
