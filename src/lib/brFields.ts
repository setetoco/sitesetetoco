import { isValidCep, isValidCpf, isValidMobilePhone } from '@brazilian-utils/brazilian-utils'
import { z } from 'zod'

/**
 * Campos brasileiros: validação pela @brazilian-utils (dígitos do CPF, DDD
 * existente) e máscara pela react-number-format. O valor do formulário é só
 * números; a máscara é visual. Mensagens: o que houve + como resolver.
 */
function digits(empty: string, invalid: string, isValid: (value: string) => boolean) {
  return z
    .string()
    .min(1, empty)
    .refine((value) => /^\d+$/.test(value) && isValid(value), invalid)
}

export const cpfSchema = digits('Informe o CPF.', 'Informe um CPF válido (11 números).', isValidCpf)

export const cepSchema = digits(
  'Informe o CEP.',
  'Informe um CEP válido (8 números).',
  (value) => value.length === 8 && isValidCep(value),
)

export const mobilePhoneSchema = digits(
  'Informe o celular.',
  'Informe um celular com DDD (11 números).',
  isValidMobilePhone,
)

/**
 * Máscara, teclado e preenchimento automático de cada campo. CPF não tem
 * `autocomplete`: o padrão HTML não tem esse campo.
 */
export const BR_FIELDS = {
  cpf: { format: '###.###.###-##', inputMode: 'numeric', type: 'text' },
  cep: { format: '#####-###', inputMode: 'numeric', type: 'text', autoComplete: 'postal-code' },
  mobilePhone: {
    format: '(##) #####-####',
    inputMode: 'tel',
    type: 'tel',
    autoComplete: 'tel-national',
  },
} as const satisfies Record<
  string,
  {
    format: string
    inputMode: 'numeric' | 'tel'
    type: 'text' | 'tel'
    autoComplete?: string
  }
>

export type BrFieldKind = keyof typeof BR_FIELDS
