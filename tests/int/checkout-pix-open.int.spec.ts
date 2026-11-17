// @vitest-environment node
import { describe, expect, test } from 'vitest'

import { checkoutFingerprint } from '@/lib/checkout/fingerprint'

import { checkoutData } from '../helpers/checkoutData'

/**
 * Etapa 11, tarefa 7: reabrir o Pix pendente (`POST /checkout/pix-aberto`) só
 * quando itens, frete, endereço, contato e e-mail são os mesmos da tentativa
 * (impressão digital do checkout, `transactions.checkoutFingerprint`).
 */

const base = () => ({
  email: 'cliente@exemplo.com.br',
  ...checkoutData(),
  items: [
    { product: 10, quantity: 2, unitCents: 5000 },
    { product: 11, variant: 3, quantity: 1, unitCents: 1990 },
  ],
})

describe('impressão digital do checkout', () => {
  test('SHA-256 em hex; a ordem das chaves e dos itens não muda o resultado', () => {
    const fp = checkoutFingerprint(base())
    expect(fp).toMatch(/^[0-9a-f]{64}$/)
    const { email, contact, delivery, shipping, items } = base()
    const reordered = {
      items: [...items].reverse().map(({ unitCents, quantity, ...rest }) => ({
        unitCents,
        quantity,
        ...rest,
      })),
      shipping: {
        maxDays: shipping.maxDays,
        minDays: shipping.minDays,
        cents: shipping.cents,
        service: shipping.service,
      },
      delivery: Object.fromEntries(Object.entries(delivery).reverse()) as typeof delivery,
      contact: { phone: contact.phone, name: contact.name },
      email,
    }
    expect(checkoutFingerprint(reordered)).toBe(fp)
    // E-mail é o mesmo com maiúsculas ou espaços nas pontas.
    expect(checkoutFingerprint({ ...base(), email: ' Cliente@Exemplo.com.BR ' })).toBe(fp)
  })

  test.each([
    ['e-mail', { email: 'outra@exemplo.com.br' }],
    ['telefone', { contact: { ...checkoutData().contact, phone: '11912345678' } }],
    ['nome', { contact: { ...checkoutData().contact, name: 'Maria da Silva Souza' } }],
    ['número do endereço', { delivery: { ...checkoutData().delivery, number: '1001' } }],
    ['complemento', { delivery: { ...checkoutData().delivery, complement: undefined } }],
    ['serviço do frete', { shipping: { ...checkoutData().shipping, service: 'pac' as const } }],
    ['valor do frete', { shipping: { ...checkoutData().shipping, cents: 2351 } }],
    ['quantidade', { items: [{ product: 10, quantity: 1, unitCents: 5000 }] }],
    [
      'preço',
      {
        items: [
          { product: 10, quantity: 2, unitCents: 4990 },
          { product: 11, variant: 3, quantity: 1, unitCents: 1990 },
        ],
      },
    ],
    [
      'variação',
      {
        items: [
          { product: 10, quantity: 2, unitCents: 5000 },
          { product: 11, variant: 4, quantity: 1, unitCents: 1990 },
        ],
      },
    ],
  ])('%s diferente → outra impressão', (_, change) => {
    expect(checkoutFingerprint({ ...base(), ...change })).not.toBe(checkoutFingerprint(base()))
  })
})
