'use client'

import type { TranscriptionContext } from '@/app/hooks/useAsyncTranscription'

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

export type ContextSettingsValues = {
  domain: string
  topic: string
  terms: string
  text: string
}

type ContextSettingsProps = ContextSettingsValues & {
  onDomainChange: (domain: string) => void
  onTopicChange: (topic: string) => void
  onTermsChange: (terms: string) => void
  onTextChange: (text: string) => void
  idPrefix?: string
}

export function buildTranscriptionContext(values: ContextSettingsValues): TranscriptionContext | undefined {
  const general: NonNullable<TranscriptionContext['general']> = []
  if (values.domain.trim()) general.push({ key: 'domain', value: values.domain.trim() })
  if (values.topic.trim()) general.push({ key: 'topic', value: values.topic.trim() })

  const terms = values.terms
    .split(',')
    .map(t => t.trim())
    .filter(Boolean)

  const text = values.text.trim()

  if (general.length === 0 && terms.length === 0 && !text) return undefined

  const context: TranscriptionContext = {}
  if (general.length > 0) context.general = general
  if (terms.length > 0) context.terms = terms
  if (text) context.text = text
  return context
}

export default function ContextSettings({
  domain,
  onDomainChange,
  topic,
  onTopicChange,
  terms,
  onTermsChange,
  text,
  onTextChange,
  idPrefix = 'ctx',
}: ContextSettingsProps) {
  const hasValues = !!(domain || topic || terms || text)

  return (
    <Accordion type='single' collapsible className='w-full'>
      <AccordionItem value='context'>
        <AccordionTrigger>
          <span className='font-medium text-sm'>
            Context
            {hasValues && <span className='ml-1.5 font-normal text-xs text-zinc-400'>(configured)</span>}
          </span>
        </AccordionTrigger>
        <AccordionContent>
          <div className='flex flex-col gap-3'>
            <div className='grid grid-cols-2 gap-3'>
              <Field orientation='vertical'>
                <FieldLabel htmlFor={`${idPrefix}-domain`}>Domain</FieldLabel>
                <Input
                  id={`${idPrefix}-domain`}
                  placeholder='e.g. Live Streaming, Gaming, VTuber'
                  value={domain}
                  onChange={e => onDomainChange(e.target.value)}
                />
              </Field>

              <Field orientation='vertical'>
                <FieldLabel htmlFor={`${idPrefix}-topic`}>Topic</FieldLabel>
                <Input
                  id={`${idPrefix}-topic`}
                  placeholder='e.g. Minecraft gameplay, karaoke stream'
                  value={topic}
                  onChange={e => onTopicChange(e.target.value)}
                />
              </Field>
            </div>

            <Field orientation='vertical'>
              <FieldLabel htmlFor={`${idPrefix}-terms`}>Custom Terms</FieldLabel>
              <Input
                id={`${idPrefix}-terms`}
                placeholder='e.g. superchat, 明前奶绿, Hololive, gacha'
                value={terms}
                onChange={e => onTermsChange(e.target.value)}
              />
              <FieldDescription>Comma-separated words or phrases to improve recognition accuracy</FieldDescription>
            </Field>

            <Field orientation='vertical'>
              <FieldLabel htmlFor={`${idPrefix}-text`}>Background Text</FieldLabel>
              <Textarea
                id={`${idPrefix}-text`}
                rows={3}
                placeholder='Stream description, channel info, or topic notes…'
                value={text}
                onChange={e => onTextChange(e.target.value)}
              />
              <FieldDescription>Max ~10,000 characters</FieldDescription>
            </Field>
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
