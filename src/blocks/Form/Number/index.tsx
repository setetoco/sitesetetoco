import type { TextField } from '@payloadcms/plugin-form-builder/types'
import type { FieldErrors, FieldValues, UseFormRegister } from 'react-hook-form'

import { Field } from '@/components/store/Field'

import { errorOf, fieldId, REQUIRED } from '../messages'
import { Width } from '../Width'

export function Number({
  name,
  defaultValue,
  errors,
  label,
  register,
  required,
  width,
}: TextField & { errors: FieldErrors<FieldValues>; register: UseFormRegister<FieldValues> }) {
  return (
    <Width width={width}>
      <Field
        id={fieldId(name)}
        label={label || name}
        type="number"
        inputMode="numeric"
        defaultValue={defaultValue}
        error={errorOf(errors, name)}
        {...register(name, { required: required ? REQUIRED : undefined })}
      />
    </Width>
  )
}
