import type { SelectField } from '@payloadcms/plugin-form-builder/types'
import type { Control, FieldErrors, FieldValues } from 'react-hook-form'

import { Controller } from 'react-hook-form'

import { FieldShell } from '@/components/store/Field'
import {
  Select as SelectComponent,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { errorOf, fieldId, REQUIRED } from '../messages'
import { Width } from '../Width'

type Option = { label: string; value: string }

type OptionSelectProps = {
  name: string
  label?: string
  options: Option[]
  required?: boolean
  width?: number | string
  control: Control<FieldValues>
  errors: FieldErrors<FieldValues>
}

/** Caixa de escolha do formulário do painel (escolha, país, estado): erro ligado ao controle. */
export function OptionSelect({
  name,
  control,
  errors,
  label,
  options,
  required,
  width,
}: OptionSelectProps) {
  return (
    <Width width={width}>
      <FieldShell id={fieldId(name)} label={label || name} error={errorOf(errors, name)}>
        {(a11y) => (
          <Controller
            control={control}
            defaultValue=""
            name={name}
            rules={{ required: required ? REQUIRED : undefined }}
            render={({ field: { onChange, value } }) => (
              <SelectComponent
                onValueChange={onChange}
                value={options.find((option) => option.value === value)?.value}
              >
                <SelectTrigger {...a11y} className="w-full">
                  <SelectValue placeholder={label} />
                </SelectTrigger>
                <SelectContent>
                  {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </SelectComponent>
            )}
          />
        )}
      </FieldShell>
    </Width>
  )
}

export function Select(
  props: SelectField & { control: Control<FieldValues>; errors: FieldErrors<FieldValues> },
) {
  return <OptionSelect {...props} />
}
