import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const BG_OPTIONS = [
  { id: 'green', label: 'Green', value: '#00ff00' },
  { id: 'blue', label: 'Blue', value: '#0000ff' },
  { id: 'pink', label: 'Pink', value: '#ff00ff' },
] as const

export type BgOptionId = (typeof BG_OPTIONS)[number]['id']

type CaptionSettingsState = {
  activeTab: string
  setActiveTab: (tab: string) => void
  sonioxApiKey: string
  setSonioxApiKey: (key: string) => void
  bgColor: BgOptionId
  setBgColor: (color: BgOptionId) => void
  translationEnabled: boolean
  setTranslationEnabled: (enabled: boolean) => void
  targetLanguage: string
  setTargetLanguage: (lang: string) => void
  speakerDiarization: boolean
  setSpeakerDiarization: (enabled: boolean) => void
  languageId: boolean
  setLanguageId: (enabled: boolean) => void
  sttLanguageHints: string[]
  setSttLanguageHints: (hints: string[]) => void
  subtitleLanguageHints: string[]
  setSubtitleLanguageHints: (hints: string[]) => void
}

export const useSettings = create<CaptionSettingsState>()(
  persist(
    set => ({
      activeTab: 'general',
      setActiveTab: tab => set({ activeTab: tab }),
      sonioxApiKey: '',
      setSonioxApiKey: key => set({ sonioxApiKey: key }),
      bgColor: 'green',
      setBgColor: color => set({ bgColor: color }),
      translationEnabled: false,
      setTranslationEnabled: enabled => set({ translationEnabled: enabled }),
      targetLanguage: 'en',
      setTargetLanguage: lang => set({ targetLanguage: lang }),
      speakerDiarization: false,
      setSpeakerDiarization: enabled => set({ speakerDiarization: enabled }),
      languageId: true,
      setLanguageId: enabled => set({ languageId: enabled }),
      sttLanguageHints: ['zh', 'ja', 'en'],
      setSttLanguageHints: hints => set({ sttLanguageHints: hints }),
      subtitleLanguageHints: [],
      setSubtitleLanguageHints: hints => set({ subtitleLanguageHints: hints }),
    }),
    { name: 'caption-settings' }
  )
)
