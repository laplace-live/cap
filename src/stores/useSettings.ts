import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { ClipStreamMode } from '@/lib/mp4-clip'

import { SONIOX_DEFAULT_ASYNC_MODEL, SONIOX_DEFAULT_STT_MODEL } from '@/lib/const'

export const DEFAULT_CLIP_FILENAME_TEMPLATE = '{filename} - {index} {name} - {cut_from}-{cut_to}'

export const BG_OPTIONS = [
  { id: 'green', label: 'Green', value: '#00ff00' },
  { id: 'blue', label: 'Blue', value: '#0000ff' },
  { id: 'pink', label: 'Pink', value: '#ff00ff' },
] as const

export type BgOptionId = (typeof BG_OPTIONS)[number]['id']

export interface RoomHistoryItem {
  value: string
  uid: string
  label: string
  username: string
}

export interface LoginSyncTokenItem {
  token: string
  uname?: string
  uid?: string
  addedDate: number
}

export type ProviderConfig = {
  apiKey?: string
  sttModel?: string
  asyncModel?: string
  baseUrl?: string
  model?: string
}

export type ProviderId =
  | 'soniox'
  // Phase 2+ providers (registered later but reserved in the type so callers can be exhaustive):
  | 'whisper-openai'
  | 'whisper-groq'
  | 'deepgram'
  | 'assemblyai'
  | 'local-whisper'

export const DEFAULT_SYSTEM_PROMPT = `You are a viewer watching a live stream. You will receive a rolling transcript of what the streamer is saying. Use the conversation context to understand the topic and generate a natural, engaging chat message as a real viewer would. Keep it casual, relevant, and in the same language the streamer speaks. Do not repeat or parrot what the streamer said.

## Current Stream Topic:

## Your Character Setup:

## Current Streamer Character:

## Current Audience Character:
`

export const DEFAULT_CLIP_TITLE_PROMPT =
  'You are a helpful assistant. Given subtitle text from a media clip, generate a concise, descriptive title (max 40 characters). ' +
  'The title should capture the main topic or key moment. Respond with only the title text, nothing else. ' +
  'Use the same language as the subtitle text. No punctuations'

export const DEFAULT_CLIP_SONG_PROMPT =
  'You are a music identification expert. Given subtitle or transcript text from a media clip, determine if it contains song lyrics. ' +
  'If you can identify the song, respond with ONLY the artist and song name in the format "Artist - Song Name". ' +
  'If you cannot identify a specific song or the text does not contain lyrics, respond with exactly "NONE". ' +
  'Do not add quotes, explanations, or any other text. Use the same language as the subtitle text.'

export type PromptPreset = {
  id: string
  title: string
  content: string
}

type CaptionSettingsState = {
  activeTab: string
  setActiveTab: (tab: string) => void
  activeSttProviderId: ProviderId
  setActiveSttProviderId: (id: ProviderId) => void
  activeAsyncProviderId: ProviderId
  setActiveAsyncProviderId: (id: ProviderId) => void
  providers: Record<ProviderId, ProviderConfig>
  setProviderConfig: (id: ProviderId, patch: Partial<ProviderConfig>) => void
  loginSyncToken: string
  setLoginSyncToken: (token: string) => void
  loginSyncTokenHistory: LoginSyncTokenItem[]
  setLoginSyncTokenHistory: (
    history: LoginSyncTokenItem[] | ((prev: LoginSyncTokenItem[]) => LoginSyncTokenItem[])
  ) => void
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
  sttMicDeviceId: string
  setSttMicDeviceId: (deviceId: string) => void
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
  aiChatterSystemPrompt: string
  setAiChatterSystemPrompt: (prompt: string) => void
  aiChatterLlmApiKey: string
  setAiChatterLlmApiKey: (key: string) => void
  aiChatterLlmEndpoint: string
  setAiChatterLlmEndpoint: (endpoint: string) => void
  aiChatterLlmModel: string
  setAiChatterLlmModel: (model: string) => void
  aiChatterRoomId: string
  setAiChatterRoomId: (roomId: string) => void
  aiChatterPromptPresets: PromptPreset[]
  setAiChatterPromptPresets: (presets: PromptPreset[] | ((prev: PromptPreset[]) => PromptPreset[])) => void
  aiChatterActivePresetId: string
  setAiChatterActivePresetId: (id: string) => void
  aiChatterLebEnabled: boolean
  setAiChatterLebEnabled: (enabled: boolean) => void
  aiChatterLebUrl: string
  setAiChatterLebUrl: (url: string) => void
  aiChatterLebToken: string
  setAiChatterLebToken: (token: string) => void
  aiChatterLebRoomIds: string
  setAiChatterLebRoomIds: (roomIds: string) => void
  aiChatterRoomSearchHistory: RoomHistoryItem[]
  setAiChatterRoomSearchHistory: (history: RoomHistoryItem[] | ((prev: RoomHistoryItem[]) => RoomHistoryItem[])) => void
  aiChatterContextMaxChars: number
  setAiChatterContextMaxChars: (chars: number) => void
  aiChatterViewerChatInterval: number
  setAiChatterViewerChatInterval: (interval: number) => void
  transcriptShowSpeakerPerChunk: boolean
  setTranscriptShowSpeakerPerChunk: (enabled: boolean) => void
  transcriptFollowActive: boolean
  setTranscriptFollowActive: (enabled: boolean) => void
  s3Endpoint: string
  setS3Endpoint: (endpoint: string) => void
  s3AccessKeyId: string
  setS3AccessKeyId: (key: string) => void
  s3SecretAccessKey: string
  setS3SecretAccessKey: (key: string) => void
  s3BucketName: string
  setS3BucketName: (bucket: string) => void
  s3PublicUrl: string
  setS3PublicUrl: (url: string) => void
  clipPreciseMode: boolean
  setClipPreciseMode: (enabled: boolean) => void
  clipStreamMode: ClipStreamMode
  setClipStreamMode: (mode: ClipStreamMode) => void
  clipExportSubtitles: boolean
  setClipExportSubtitles: (enabled: boolean) => void
  clipFilenameTemplate: string
  setClipFilenameTemplate: (template: string) => void
  clipAiTitlePrompt: string
  setClipAiTitlePrompt: (prompt: string) => void
  clipAiSongPrompt: string
  setClipAiSongPrompt: (prompt: string) => void
  clipShazamLanguage: string
  setClipShazamLanguage: (lang: string) => void
}

export function isS3Configured(state: CaptionSettingsState): boolean {
  return !!(
    state.s3Endpoint &&
    state.s3AccessKeyId &&
    state.s3SecretAccessKey &&
    state.s3BucketName &&
    state.s3PublicUrl
  )
}

export const useSettings = create<CaptionSettingsState>()(
  persist(
    set => ({
      activeTab: 'general',
      setActiveTab: tab => set({ activeTab: tab }),
      activeSttProviderId: 'soniox',
      setActiveSttProviderId: id => set({ activeSttProviderId: id }),
      activeAsyncProviderId: 'soniox',
      setActiveAsyncProviderId: id => set({ activeAsyncProviderId: id }),
      providers: {
        soniox: { apiKey: '', sttModel: SONIOX_DEFAULT_STT_MODEL, asyncModel: SONIOX_DEFAULT_ASYNC_MODEL },
        'whisper-openai': { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
        'whisper-groq': { apiKey: '', baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3' },
        deepgram: { apiKey: '' },
        assemblyai: { apiKey: '' },
        'local-whisper': { model: 'base' },
      },
      setProviderConfig: (id, patch) =>
        set(state => ({
          providers: { ...state.providers, [id]: { ...state.providers[id], ...patch } },
        })),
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
      sttMicDeviceId: '',
      setSttMicDeviceId: deviceId => set({ sttMicDeviceId: deviceId }),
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
      aiChatterSystemPrompt: DEFAULT_SYSTEM_PROMPT,
      setAiChatterSystemPrompt: prompt => set({ aiChatterSystemPrompt: prompt }),
      aiChatterLlmApiKey: '',
      setAiChatterLlmApiKey: key => set({ aiChatterLlmApiKey: key }),
      aiChatterLlmEndpoint: 'https://api.anthropic.com/v1',
      setAiChatterLlmEndpoint: endpoint => set({ aiChatterLlmEndpoint: endpoint }),
      aiChatterLlmModel: 'claude-sonnet-4-6',
      setAiChatterLlmModel: model => set({ aiChatterLlmModel: model }),
      aiChatterRoomId: '',
      setAiChatterRoomId: roomId => set({ aiChatterRoomId: roomId }),
      aiChatterPromptPresets: [{ id: 'default', title: 'Default', content: DEFAULT_SYSTEM_PROMPT }],
      setAiChatterPromptPresets: presets =>
        set(state => ({
          aiChatterPromptPresets: typeof presets === 'function' ? presets(state.aiChatterPromptPresets) : presets,
        })),
      aiChatterActivePresetId: 'default',
      setAiChatterActivePresetId: id => set({ aiChatterActivePresetId: id }),
      aiChatterLebEnabled: false,
      setAiChatterLebEnabled: enabled => set({ aiChatterLebEnabled: enabled }),
      aiChatterLebUrl: 'wss://event-fetcher.laplace.cn/',
      setAiChatterLebUrl: url => set({ aiChatterLebUrl: url }),
      aiChatterLebToken: 'laplace',
      setAiChatterLebToken: token => set({ aiChatterLebToken: token }),
      aiChatterLebRoomIds: '',
      setAiChatterLebRoomIds: roomIds => set({ aiChatterLebRoomIds: roomIds }),
      aiChatterRoomSearchHistory: [],
      setAiChatterRoomSearchHistory: history =>
        set(state => ({
          aiChatterRoomSearchHistory:
            typeof history === 'function' ? history(state.aiChatterRoomSearchHistory) : history,
        })),
      aiChatterContextMaxChars: 2048,
      setAiChatterContextMaxChars: chars => set({ aiChatterContextMaxChars: chars }),
      aiChatterViewerChatInterval: 10,
      setAiChatterViewerChatInterval: interval => set({ aiChatterViewerChatInterval: interval }),
      transcriptShowSpeakerPerChunk: false,
      setTranscriptShowSpeakerPerChunk: enabled => set({ transcriptShowSpeakerPerChunk: enabled }),
      transcriptFollowActive: true,
      setTranscriptFollowActive: enabled => set({ transcriptFollowActive: enabled }),
      s3Endpoint: '',
      setS3Endpoint: endpoint => set({ s3Endpoint: endpoint }),
      s3AccessKeyId: '',
      setS3AccessKeyId: key => set({ s3AccessKeyId: key }),
      s3SecretAccessKey: '',
      setS3SecretAccessKey: key => set({ s3SecretAccessKey: key }),
      s3BucketName: '',
      setS3BucketName: bucket => set({ s3BucketName: bucket }),
      s3PublicUrl: '',
      setS3PublicUrl: url => set({ s3PublicUrl: url }),
      clipPreciseMode: true,
      setClipPreciseMode: enabled => set({ clipPreciseMode: enabled }),
      clipStreamMode: 'both',
      setClipStreamMode: mode => set({ clipStreamMode: mode }),
      clipExportSubtitles: false,
      setClipExportSubtitles: enabled => set({ clipExportSubtitles: enabled }),
      clipFilenameTemplate: DEFAULT_CLIP_FILENAME_TEMPLATE,
      setClipFilenameTemplate: template => set({ clipFilenameTemplate: template }),
      clipAiTitlePrompt: DEFAULT_CLIP_TITLE_PROMPT,
      setClipAiTitlePrompt: prompt => set({ clipAiTitlePrompt: prompt }),
      clipAiSongPrompt: DEFAULT_CLIP_SONG_PROMPT,
      setClipAiSongPrompt: prompt => set({ clipAiSongPrompt: prompt }),
      clipShazamLanguage: 'en-US',
      setClipShazamLanguage: lang => set({ clipShazamLanguage: lang }),
    }),
    {
      name: 'caption-settings',
      version: 2,
      migrate: (persistedState, version) => {
        const state = persistedState as Record<string, unknown>

        if (version === 0) {
          const prompt = state.aiChatterSystemPrompt || DEFAULT_SYSTEM_PROMPT
          state.aiChatterPromptPresets = [{ id: 'default', title: 'Default', content: prompt }]
          state.aiChatterActivePresetId = 'default'
        }

        if (version < 2) {
          const existingSonioxKey = (state.sonioxApiKey as string | undefined) ?? ''
          const existingSonioxSttModel = (state.sonioxSttModel as string | undefined) ?? SONIOX_DEFAULT_STT_MODEL
          const existingSonioxAsyncModel = (state.sonioxAsyncModel as string | undefined) ?? SONIOX_DEFAULT_ASYNC_MODEL

          state.activeSttProviderId = 'soniox'
          state.activeAsyncProviderId = 'soniox'
          state.providers = {
            soniox: {
              apiKey: existingSonioxKey,
              sttModel: existingSonioxSttModel,
              asyncModel: existingSonioxAsyncModel,
            },
            'whisper-openai': { apiKey: '', baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
            'whisper-groq': { apiKey: '', baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3' },
            deepgram: { apiKey: '' },
            assemblyai: { apiKey: '' },
            'local-whisper': { model: 'base' },
          }
          delete state.sonioxApiKey
          delete state.sonioxSttModel
          delete state.sonioxAsyncModel
        }

        return state as CaptionSettingsState
      },
    }
  )
)
