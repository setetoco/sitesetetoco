'use client'

import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form'
import { PatternFormat } from 'react-number-format'

import { Input } from '@/components/ui/input'
import { BR_FIELDS, type BrFieldKind } from '@/lib/brFields'

import { fieldControlClass, FieldShell } from './Field'

type Props<T extends FieldValues> = {
  control: Control<T>
  name: FieldPath<T>
  kind: BrFieldKind
  label: string
  hint?: string
  /** id do input; padrão: o nome do campo. */
  id?: string
}

/**
 * CPF, CEP ou celular com máscara, ligado ao react-hook-form. O formulário
 * recebe só os números (o esquema zod de src/lib/brFields.ts valida). A
 * validação roda no blur e no envio (`mode: 'onBlur'` no useForm).
 */
export function BrField<T extends FieldValues>({ control, name, kind, label, hint, id }: Props<T>) {
  const { format, ...attrs } = BR_FIELDS[kind]
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FieldShell
          id={id ?? name}
          label={label}
          hint={hint}
          error={fieldState.error?.message}
          disabled={field.disabled}
        >
          {(a11y) => (
            <PatternFormat
              {...attrs}
              {...a11y}
              format={format}
              customInput={Input}
              className={fieldControlClass}
              name={field.name}
              value={field.value ?? ''}
              onValueChange={(values) => field.onChange(values.value)}
              onBlur={field.onBlur}
              disabled={field.disabled}
              getInputRef={field.ref}
            />
          )}
        </FieldShell>
      )}
    />
  )
}
