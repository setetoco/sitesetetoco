'use client'

import type React from 'react'
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form'
import {
  NumberFormatBase,
  patternFormatter,
  usePatternFormat,
  type PatternFormatProps,
} from 'react-number-format'

import { Icon, type IconName } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { BR_FIELDS, nationalMobile, type BrFieldKind } from '@/lib/brFields'
import { cn } from '@/utilities/cn'

import { fieldControlClass, FieldShell } from './Field'

type Props<T extends FieldValues> = {
  control: Control<T>
  name: FieldPath<T>
  kind: BrFieldKind
  label: React.ReactNode
  hint?: string
  /** id do input; padrão: o nome do campo. */
  id?: string
  placeholder?: string
  /** Ids de descrição de quem usa (ex.: uma mensagem fora do campo), somados aos do campo. */
  describedBy?: string
  /** Botão ao lado do campo, na mesma linha (ex.: "Calcular" do CEP do carrinho). */
  action?: React.ReactNode
  /** Ícone decorativo dentro do campo, à esquerda (ex.: o alfinete do CEP da Entrega). */
  icon?: IconName
  /** Dito ao leitor de tela (`aria-required`); quem acusa o vazio é o esquema do formulário. */
  required?: boolean
}

/**
 * O valor só com números no texto com a máscara do campo ("09010000" →
 * "09010-000"), para mostrar fora dele: a mesma máscara do `BR_FIELDS`.
 */
export const formatBrValue = (kind: BrFieldKind, value: string) =>
  patternFormatter(value, { format: BR_FIELDS[kind].format })

/** O acerto dos números de cada campo antes da máscara (colar, preenchimento automático). */
const CLEAN: Partial<Record<BrFieldKind, (digits: string) => string>> = {
  mobilePhone: nationalMobile,
}

/**
 * O `PatternFormat` da biblioteca, com `clean` nos números lidos do campo antes de a máscara os
 * cortar no tamanho.
 */
function Masked({
  clean,
  ...props
}: PatternFormatProps<React.ComponentProps<typeof Input>> & {
  clean?: (digits: string) => string
}) {
  const base = usePatternFormat(props)
  const read = base.removeFormatting
  return (
    <NumberFormatBase
      {...base}
      removeFormatting={clean && read ? (value, change) => clean(read(value, change)) : read}
    />
  )
}

/**
 * CPF, CEP ou celular com máscara, ligado ao react-hook-form. O formulário
 * recebe só os números (o esquema zod de src/lib/brFields.ts valida). A
 * validação roda no blur e no envio (`mode: 'onBlur'` no useForm).
 */
export function BrField<T extends FieldValues>({
  control,
  name,
  kind,
  label,
  hint,
  id,
  placeholder,
  describedBy,
  action,
  icon,
  required,
}: Props<T>) {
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
          describedBy={describedBy}
        >
          {(a11y) => {
            const input = (
              <Masked
                {...attrs}
                {...a11y}
                aria-required={required || undefined}
                clean={CLEAN[kind]}
                format={format}
                customInput={Input}
                className={cn(fieldControlClass, icon && 'pl-10')}
                name={field.name}
                value={field.value ?? ''}
                onValueChange={(values) => field.onChange(values.value)}
                onBlur={field.onBlur}
                disabled={field.disabled}
                getInputRef={field.ref}
                placeholder={placeholder}
              />
            )
            // `.ch-wrap` de checkout-entrega.html: o ícone no início do texto do campo.
            // Ao lado de um botão, a caixa ocupa o resto da linha, como o campo sem ícone.
            const control = icon ? (
              <div className={cn('relative', action && 'min-w-0 flex-1')}>
                <Icon
                  name={icon}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-destaque-texto"
                />
                {input}
              </div>
            ) : (
              input
            )
            return action ? (
              <div className="flex gap-2">
                {control}
                {action}
              </div>
            ) : (
              control
            )
          }}
        </FieldShell>
      )}
    />
  )
}
