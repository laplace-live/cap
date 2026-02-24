import { create } from 'zustand'

type TranscriptStore = {
  buffer: string
  endpointReached: boolean
  appendToBuffer: (text: string) => void
  markEndpoint: () => void
  consumeBuffer: () => string
  clearBuffer: () => void
}

export const useTranscriptStore = create<TranscriptStore>((set, get) => ({
  buffer: '',
  endpointReached: false,
  appendToBuffer: text => set(state => ({ buffer: state.buffer + text })),
  markEndpoint: () => set({ endpointReached: true }),
  consumeBuffer: () => {
    const { buffer } = get()
    set({ buffer: '', endpointReached: false })
    return buffer
  },
  clearBuffer: () => set({ buffer: '', endpointReached: false }),
}))
