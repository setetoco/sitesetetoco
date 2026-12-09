import type { TextField } from '@payloadcms/plugin-form-builder/types'
import type { FieldErrors, FieldValues, UseFormRegister } from 'react-hook-form'

import { FieldShell, fieldControlClass } from '@/components/store/Field'
import { Textarea as TextareaControl } from '@/components/ui/textarea'

import { errorOf, fieldId, REQUIRED } from '../messages'
import { Width } from '../Width'

export function Textarea({
  name,
  defaultValue,
  errors,
  label,
  register,
  required,
  rows = 4,
  width,
}: TextField & {
  errors: FieldErrors<FieldValues>
  register: UseFormRegister<FieldValues>
  rows?: number
}) {
  return (
    <Width width={width}>
      <FieldShell id={fieldId(name)} label={label || name} error={errorOf(errors, name)}>
        {(a11y) => (
          <TextareaControl
            {...a11y}
            rows={rows}
            defaultValue={defaultValue}
            className={fieldControlClass}
            {...register(name, { required: required ? REQUIRED : undefined })}
          />
        )}
      </FieldShell>
    </Width>
  )
}
