import type OpenAI from 'openai'
import { toast } from 'sonner'

export type LlmUsage = OpenAI.CompletionUsage & {
  /**
   * Available in OpenRouter
   */
  cost?: number
}

export type LlmResponse = {
  content: string
  usage?: LlmUsage
}

export type ChatCompletionOptions = {
  endpoint: string
  apiKey: string
  model: string
  messages: OpenAI.ChatCompletionMessageParam[]
  responseFormat?: OpenAI.ChatCompletionCreateParams['response_format']
}

export async function chatCompletion(opts: ChatCompletionOptions): Promise<LlmResponse> {
  const resp = await fetch(`${opts.endpoint}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey}`,
    },
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages,
      ...(opts.responseFormat && { response_format: opts.responseFormat }),
    }),
  })

  if (!resp.ok) {
    let message = `LLM API error: ${resp.status}`
    try {
      const body = await resp.json()
      if (body.error?.message) message = body.error.message
    } catch {
      toast.warning(`Failed to parse LLM API error response (status ${resp.status})`)
    }
    throw new Error(message)
  }

  const data: OpenAI.ChatCompletion = await resp.json()
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('No content in LLM response')

  const usage: LlmUsage | undefined = data.usage ? { ...data.usage, cost: (data.usage as LlmUsage).cost } : undefined

  return { content, usage }
}

const CLIP_TITLE_MAX_LENGTH = 100

export async function generateClipTitle(
  subtitleText: string,
  config: { endpoint: string; apiKey: string; model: string; systemPrompt?: string }
): Promise<string> {
  const { content } = await chatCompletion({
    ...config,
    messages: [
      {
        role: 'system',
        content:
          config.systemPrompt ||
          'You are a helpful assistant. Given subtitle text from a media clip, generate a concise, descriptive title (max 40 characters). ' +
            'The title should capture the main topic or key moment. Respond with only the title text, nothing else. ' +
            'Use the same language as the subtitle text. No punctuations',
      },
      {
        role: 'user',
        content: `Generate a concise title for this clip based on its subtitles:\n\n"${subtitleText.slice(0, 2000)}"`,
      },
    ],
  })
  return content.trim().slice(0, CLIP_TITLE_MAX_LENGTH)
}

export async function detectSongFromSubtitles(
  subtitleText: string,
  config: { endpoint: string; apiKey: string; model: string; systemPrompt?: string }
): Promise<string | null> {
  const { content } = await chatCompletion({
    ...config,
    messages: [
      {
        role: 'system',
        content:
          config.systemPrompt ||
          'You are a music identification expert. Given subtitle or transcript text from a media clip, determine if it contains song lyrics. ' +
            'If you can identify the song, respond with ONLY the artist and song name in the format "Artist - Song Name". ' +
            'If you cannot identify a specific song or the text does not contain lyrics, respond with exactly "NONE". ' +
            'Do not add quotes, explanations, or any other text. Use the same language as the subtitle text.',
      },
      {
        role: 'user',
        content: `Identify the song (if any) from these subtitles:\n\n"${subtitleText.slice(0, 2000)}"`,
      },
    ],
  })
  const result = content.trim()
  if (!result || result.replace(/[^a-zA-Z]/g, '').toUpperCase() === 'NONE') return null
  return result.slice(0, CLIP_TITLE_MAX_LENGTH)
}
