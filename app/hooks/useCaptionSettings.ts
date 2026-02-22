import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const BG_OPTIONS = [
  { id: 'green', label: 'Green', value: '#00ff00' },
  { id: 'blue', label: 'Blue', value: '#0000ff' },
  { id: 'pink', label: 'Pink', value: '#ff00ff' },
] as const

export type BgOptionId = (typeof BG_OPTIONS)[number]['id']

type CaptionSettingsState = {
  bgColor: BgOptionId
  setBgColor: (color: BgOptionId) => void
}

export const useCaptionSettings = create<CaptionSettingsState>()(
  persist(
    set => ({
      bgColor: 'green',
      setBgColor: color => set({ bgColor: color }),
    }),
    { name: 'caption-settings' }
  )
)
