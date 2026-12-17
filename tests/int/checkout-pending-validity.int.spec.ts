import { describe, expect, test } from 'vitest'

import { sameDeliveryChoice, shippingHolds } from '@/lib/checkout/pendingValidity'

/**
 * P-1113 (item 4.2 da auditoria): a validade do pagamento pendente numa regra só, a mesma no
 * frete cobrado (`shippingForCharge`) e no Pix reaberto (`/checkout/pix-aberto`), e a escolha
 * da Entrega do clique nas respostas do "Pagar" (`usePaymentAttempt`).
 */
describe('o frete de antes ainda vale diante do mais novo (shippingHolds)', () => {
  const before = { service: 'pac', cents: 2490, maxDays: 7 }

  test('o mesmo frete, ou o mesmo chegando antes: vale', () => {
    expect(shippingHolds(before, before)).toBe(true)
    expect(shippingHolds(before, { ...before, maxDays: 5 })).toBe(true)
  })

  test.each([
    ['outro serviço', { ...before, service: 'sedex' }],
    ['outro valor (mais caro)', { ...before, cents: 2590 }],
    ['outro valor (mais barato)', { ...before, cents: 2390 }],
    ['chega depois', { ...before, maxDays: 8 }],
  ])('%s: não vale', (_name, after) => {
    expect(shippingHolds(before, after)).toBe(false)
  })

  test('sem um dos prazos (a página de antes não o manda): só o serviço e o valor', () => {
    expect(shippingHolds(before, { ...before, maxDays: undefined })).toBe(true)
    expect(shippingHolds({ ...before, maxDays: undefined }, { ...before, maxDays: 30 })).toBe(true)
  })
})

describe('a escolha da Entrega de agora ainda é a do clique (sameDeliveryChoice)', () => {
  const clicked = { postalCode: '20040020', shipping: { service: 'pac', seenCents: 2490 } }

  test('o mesmo CEP, serviço e valor: é a do clique (o prazo não conta)', () => {
    expect(sameDeliveryChoice(clicked, { ...clicked })).toBe(true)
  })

  test.each([
    ['o CEP trocado', { ...clicked, postalCode: '01310100' }],
    ['outro serviço', { ...clicked, shipping: { service: 'sedex', seenCents: 2490 } }],
    ['outro valor', { ...clicked, shipping: { service: 'pac', seenCents: 3190 } }],
  ])('%s: não é', (_name, latest) => {
    expect(sameDeliveryChoice(clicked, latest)).toBe(false)
  })

  test('sem a escolha gravada: não é', () => {
    expect(sameDeliveryChoice(clicked, null)).toBe(false)
  })
})
