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

/**
 * Tira a máscara do CEP (espaços, hífen, ponto) antes de validar, onde não há a máscara da tela
 * (o painel). A letra fica, e o `cepSchema` a recusa: tirar tudo que não é número aceitaria,
 * calado, um CEP digitado errado.
 */
export const stripCepMask = (value: string): string => value.replace(/[\s.-]/g, '')

export const cepSchema = digits(
  'Informe o CEP.',
  'Informe um CEP válido (8 números).',
  (value) => value.length === 8 && isValidCep(value),
)

/**
 * Celular: DDD existente, 11 números, com o 9 depois do DDD. A biblioteca sozinha aceita o código
 * do país na frente (13 números) e 7 ou 8 no lugar do 9: um "+55 71 9…" cortado em 11 números
 * passaria como celular de outra cidade.
 */
const isMobile = (value: string): boolean =>
  value.length === 11 && value[2] === '9' && isValidMobilePhone(value)

export const mobilePhoneSchema = digits(
  'Informe o celular.',
  'Informe um celular com DDD e o 9 na frente, sem o +55. Exemplo: (11) 98765-4321.',
  isMobile,
)

/**
 * Os números do celular sem o código do país ("55") nem o zero da frente do DDD, quando o resto é
 * um celular: quem cola "+55 71 98765-4321" fica com o próprio número, e não com os 11 primeiros.
 * Só com o tamanho exato: um número a mais digitado num celular do DDD 55 não vira outro número.
 */
export function nationalMobile(value: string): string {
  const country = value.length === 13 && value.startsWith('55')
  const trunk = value.length === 12 && value.startsWith('0')
  if (!country && !trunk) return value
  const rest = value.slice(country ? 2 : 1)
  return isMobile(rest) ? rest : value
}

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
