'use client'

import { useCallback } from 'react'

import { SONIOX_LANGUAGES } from '@/lib/languages'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown'

import { Field, FieldLabel } from './ui/field'

type LanguageHintsDropdownProps = {
  value: string[]
  onChange: (hints: string[]) => void
  disabled?: boolean
}

export default function LanguageHintsDropdown({ value, onChange, disabled }: LanguageHintsDropdownProps) {
  const toggle = useCallback(
    (code: string) => {
      onChange(value.includes(code) ? value.filter(c => c !== code) : [...value, code])
    },
    [value, onChange]
  )

  return (
    <Field orientation='vertical'>
      <FieldLabel htmlFor='language-hints'>Language Hints</FieldLabel>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <Button variant='outline' id='language-hints' disabled={disabled}>
            {value.length > 0 ? (
              <>
                Language Hints
                <Badge size='sm' tint='accent'>
                  {value.length}
                </Badge>
              </>
            ) : (
              'Language Hints'
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='start' className='max-h-72'>
          <DropdownMenuLabel>Bias toward expected languages</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {SONIOX_LANGUAGES.map(lang => (
            <DropdownMenuCheckboxItem
              key={lang.code}
              checked={value.includes(lang.code)}
              onCheckedChange={() => toggle(lang.code)}
              onSelect={e => e.preventDefault()}
            >
              {lang.name}
              <span className='ml-auto text-xs opacity-50'>{lang.code}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </Field>
  )
}
