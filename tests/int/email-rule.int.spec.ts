// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { EMAIL_INVALID, EMAIL_MAX, emailSchema } from '@/lib/emailRule'

/**
 * A regra do e-mail da loja, uma só: o cadastro, a troca de e-mail, a Entrega, o contato e o
 * campo da conta no painel aceitam e recusam os mesmos endereços.
 */
describe('regra do e-mail', () => {
  test.each(['cliente@exemplo.com.br', 'a.b+c@d.co'])('%s → válido', (email) => {
    expect(emailSchema.safeParse(email).success).toBe(true)
  })

  test('sai sem os espaços das pontas', () => {
    expect(emailSchema.parse('  ana@exemplo.com.br ')).toBe('ana@exemplo.com.br')
  })

  test.each([
    '',
    'cliente',
    'cliente@',
    '@exemplo.com',
    'cliente@exemplo',
    'maria@gmail',
    'a b@exemplo.com',
  ])('"%s" → inválido, com a mensagem da tela', (email) => {
    const result = emailSchema.safeParse(email)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe(EMAIL_INVALID)
  })

  test(`até ${EMAIL_MAX} caracteres (RFC 5321); um a mais é recusado com a mesma mensagem`, () => {
    const domain = '@exemplo.com.br'
    const longest = 'a'.repeat(EMAIL_MAX - domain.length) + domain
    expect(longest).toHaveLength(EMAIL_MAX)
    expect(emailSchema.safeParse(longest).success).toBe(true)
    const result = emailSchema.safeParse(`a${longest}`)
    expect(result.error?.issues[0]?.message).toBe(EMAIL_INVALID)
  })

  test('o que não é texto é recusado', () => {
    expect(emailSchema.safeParse(123).success).toBe(false)
    expect(emailSchema.safeParse(null).success).toBe(false)
  })
})
