import type { StateField } from '@payloadcms/plugin-form-builder/types'
import type { Control, FieldErrors, FieldValues } from 'react-hook-form'

import { OptionSelect } from '../Select'
import { stateOptions } from './options'

export function State(
  props: StateField & { control: Control<FieldValues>; errors: FieldErrors<FieldValues> },
) {
  return <OptionSelect {...props} options={stateOptions} />
}
