import type { EmailField } from '@payloadcms/plugin-form-builder/types'
import type { FieldErrors, FieldValues, UseFormRegister } from 'react-hook-form'

import { Field } from '@/components/store/Field'
import { emailSchema } from '@/lib/checkout/contract'

import { errorOf, fieldId, INVALID_EMAIL, REQUIRED } from '../messages'
import { Width } from '../Width'

export function Email({
  name,
  errors,
  label,
  register,
  required,
  width,
}: EmailField & { errors: FieldErrors<FieldValues>; register: UseFormRegister<FieldValues> }) {
  return (
    <Width width={width}>
      <Field
        id={fieldId(name)}
        label={label || name}
        type="email"
        inputMode="email"
        autoComplete="email"
        spellCheck={false}
        error={errorOf(errors, name)}
        {...register(name, {
          required: required ? REQUIRED : undefined,
          // A mesma regra de e-mail do checkout e da newsletter; vazio é com o `required`.
          validate: (value: string) =>
            !value || emailSchema.safeParse(value).success || INVALID_EMAIL,
        })}
      />
    </Width>
  )
}
