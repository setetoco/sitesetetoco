import type { CheckboxField } from '@payloadcms/plugin-form-builder/types'
import type { FieldErrors, FieldValues, UseFormRegister } from 'react-hook-form'

import { useFormContext } from 'react-hook-form'

import { Checkbox as CheckboxUi } from '@/components/ui/checkbox'
import { Icon } from '@/components/ui/icon'
import { Label } from '@/components/ui/label'

import { errorOf, fieldId, REQUIRED } from '../messages'
import { Width } from '../Width'

/** Caixa de marcar do formulário do painel: rótulo ao lado, erro ligado ao controle. */
export function Checkbox({
  name,
  defaultValue,
  errors,
  label,
  register,
  required,
  width,
}: CheckboxField & {
  errors: FieldErrors<FieldValues>
  register: UseFormRegister<FieldValues>
}) {
  const props = register(name, { required: required ? REQUIRED : undefined })
  const { setValue } = useFormContext()
  const id = fieldId(name)
  const error = errorOf(errors, name)
  const errorId = `${id}-error`

  return (
    <Width width={width}>
      <div className="flex items-center gap-2">
        <CheckboxUi
          defaultChecked={defaultValue}
          id={id}
          {...props}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={error ? true : undefined}
          // o Radix é um botão: o react-hook-form não revalida sozinho, e o erro ficaria na tela
          onCheckedChange={(checked) => setValue(props.name, checked, { shouldValidate: true })}
        />
        <Label htmlFor={id}>{label || name}</Label>
      </div>
      {error ? (
        <p
          id={errorId}
          className="mt-1.5 flex items-start gap-1.5 text-sm text-feedback-erro-texto"
        >
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </Width>
  )
}
