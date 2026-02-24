import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const BG_OPTIONS = [
  { id: 'green', label: 'Green', value: '#00ff00' },
  { id: 'blue', label: 'Blue', value: '#0000ff' },
  { id: 'pink', label: 'Pink', value: '#ff00ff' },
] as const

export type BgOptionId = (typeof BG_OPTIONS)[number]['id']

export interface LoginSyncTokenItem {
  token: string
  uname?: string
  uid?: string
  addedDate: number
}

type CaptionSettingsState = {
  activeTab: string
  setActiveTab: (tab: string) => void
  sonioxApiKey: string
  setSonioxApiKey: (key: string) => void
  loginSyncToken: string
  setLoginSyncToken: (token: string) => void
  loginSyncTokenHistory: LoginSyncTokenItem[]
  setLoginSyncTokenHistory: (history: LoginSyncTokenItem[] | ((prev: LoginSyncTokenItem[]) => LoginSyncTokenItem[])) => void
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
  subtitleContextDomain: string
  setSubtitleContextDomain: (domain: string) => void
  subtitleContextTopic: string
  setSubtitleContextTopic: (topic: string) => void
  subtitleContextTerms: string
  setSubtitleContextTerms: (terms: string) => void
  subtitleContextText: string
  setSubtitleContextText: (text: string) => void
  sttContextDomain: string
  setSttContextDomain: (domain: string) => void
  sttContextTopic: string
  setSttContextTopic: (topic: string) => void
  sttContextTerms: string
  setSttContextTerms: (terms: string) => void
  sttContextText: string
  setSttContextText: (text: string) => void
}

export const useSettings = create<CaptionSettingsState>()(
  persist(
    set => ({
      activeTab: 'general',
      setActiveTab: tab => set({ activeTab: tab }),
      sonioxApiKey: '',
      setSonioxApiKey: key => set({ sonioxApiKey: key }),
      loginSyncToken: '',
      setLoginSyncToken: token => set({ loginSyncToken: token }),
      loginSyncTokenHistory: [],
      setLoginSyncTokenHistory: history =>
        set(state => ({
          loginSyncTokenHistory: typeof history === 'function' ? history(state.loginSyncTokenHistory) : history,
        })),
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
      subtitleContextDomain: '',
      setSubtitleContextDomain: domain => set({ subtitleContextDomain: domain }),
      subtitleContextTopic: '',
      setSubtitleContextTopic: topic => set({ subtitleContextTopic: topic }),
      subtitleContextTerms: '',
      setSubtitleContextTerms: terms => set({ subtitleContextTerms: terms }),
      subtitleContextText: '',
      setSubtitleContextText: text => set({ subtitleContextText: text }),
      sttContextDomain: '',
      setSttContextDomain: domain => set({ sttContextDomain: domain }),
      sttContextTopic: '',
      setSttContextTopic: topic => set({ sttContextTopic: topic }),
      sttContextTerms: '',
      setSttContextTerms: terms => set({ sttContextTerms: terms }),
      sttContextText: '',
      setSttContextText: text => set({ sttContextText: text }),
    }),
    { name: 'caption-settings' }
  )
)
