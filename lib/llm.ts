export type LlmMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type LlmUsage = {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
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
  messages: LlmMessage[]
  responseFormat?: object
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
    } catch {}
    throw new Error(message)
  }

  const data = await resp.json()
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('No content in LLM response')

  const usage: LlmUsage | undefined = data.usage
    ? {
        prompt_tokens: data.usage.prompt_tokens ?? 0,
        completion_tokens: data.usage.completion_tokens ?? 0,
        total_tokens: data.usage.total_tokens ?? 0,
        cost: data.usage.cost,
      }
    : undefined

  return { content, usage }
}

const CLIP_TITLE_MAX_LENGTH = 100

export async function generateClipTitle(
  subtitleText: string,
  config: { endpoint: string; apiKey: string; model: string }
): Promise<string> {
  const { content } = await chatCompletion({
    ...config,
    messages: [
      {
        role: 'system',
        content:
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
