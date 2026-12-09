import type { CountryField } from '@payloadcms/plugin-form-builder/types'
import type { Control, FieldErrors, FieldValues } from 'react-hook-form'

import { OptionSelect } from '../Select'
import { countryOptions } from './options'

export function Country(
  props: CountryField & { control: Control<FieldValues>; errors: FieldErrors<FieldValues> },
) {
  return <OptionSelect {...props} options={countryOptions} />
}
