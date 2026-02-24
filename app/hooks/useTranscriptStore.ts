import { create } from 'zustand'

type TranscriptStore = {
  buffer: string
  appendToBuffer: (text: string) => void
  consumeBuffer: () => string
  clearBuffer: () => void
}

export const useTranscriptStore = create<TranscriptStore>((set, get) => ({
  buffer: '',
  appendToBuffer: text => set(state => ({ buffer: state.buffer + text })),
  consumeBuffer: () => {
    const { buffer } = get()
    set({ buffer: '' })
    return buffer
  },
  clearBuffer: () => set({ buffer: '' }),
}))
