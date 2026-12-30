import { describe, expect, test } from 'vitest'

import type { InitiateOutcome } from '@/components/Checkout/api'
import { paymentRefusal } from '@/components/Checkout/paymentRefusal'

/**
 * Etapa 11, tarefa 16B1: a recusa do `initiate` lida num lugar só (o Pix e o Cartão usam a
 * mesma). Um caso por código, iguais ao que o painel do Pix fazia antes de a regra sair
 * dele: o efeito de cada caso (gravar o frete, ler o carrinho, ir à Entrega) segue no painel.
 */

type Failure = Extract<InitiateOutcome, { ok: false }>
const fail = (status: number, code?: string, details?: Record<string, unknown>): Failure => ({
  ok: false,
  status,
  message: `mensagem do servidor (${code ?? status})`,
  ...(code ? { code } : {}),
  ...(details ? { details } : {}),
})

describe('paymentRefusal', () => {
  test('frete_mudou com os centavos: confirmar com o frete novo', () => {
    expect(paymentRefusal(fail(409, 'frete_mudou', { cents: 3190 }))).toEqual({
      action: 'confirm',
      changed: 'shipping',
      cents: 3190,
      message: 'mensagem do servidor (frete_mudou)',
    })
  })

  test('frete_mudou com o prazo da cotação nova: vai junto, nos nomes do estado da tela', () => {
    const details = { cents: 3190, prazoMin: 6, prazoMax: 9, chegaAte: '2026-12-15' }
    expect(paymentRefusal(fail(409, 'frete_mudou', details))).toEqual({
      action: 'confirm',
      changed: 'shipping',
      cents: 3190,
      days: { minDays: 6, maxDays: 9, chegaAte: '2026-12-15' },
      message: 'mensagem do servidor (frete_mudou)',
    })
  })

  test.each([
    ['sem o dia', { prazoMin: 6, prazoMax: 9 }],
    ['prazo quebrado', { prazoMin: 6.5, prazoMax: 9, chegaAte: '2026-12-15' }],
    ['prazo negativo', { prazoMin: -1, prazoMax: 9, chegaAte: '2026-12-15' }],
    ['mínimo acima do máximo', { prazoMin: 10, prazoMax: 9, chegaAte: '2026-12-15' }],
    ['dia fora do formato', { prazoMin: 6, prazoMax: 9, chegaAte: '15/12/2026' }],
    // o estado gravado só aceita um dia que existe: outro apagaria a Entrega no F5
    ['dia que não existe', { prazoMin: 6, prazoMax: 9, chegaAte: '2026-02-30' }],
  ])('frete_mudou com o prazo torto (%s): confirmar o frete novo, sem prazo', (_, days) => {
    expect(paymentRefusal(fail(409, 'frete_mudou', { cents: 3190, ...days }))).toEqual({
      action: 'confirm',
      changed: 'shipping',
      cents: 3190,
      message: 'mensagem do servidor (frete_mudou)',
    })
  })

  test('total_mudou nunca leva prazo (o frete não mudou)', () => {
    const details = { cents: 9000, prazoMin: 6, prazoMax: 9, chegaAte: '2026-12-15' }
    expect(paymentRefusal(fail(409, 'total_mudou', details))).not.toHaveProperty('days')
  })

  test('total_mudou com os centavos: confirmar com o total dos produtos novo', () => {
    expect(paymentRefusal(fail(409, 'total_mudou', { cents: 9000 }))).toEqual({
      action: 'confirm',
      changed: 'products',
      cents: 9000,
      message: 'mensagem do servidor (total_mudou)',
    })
  })

  test('0 centavos ainda é um valor (frete grátis da cotação)', () => {
    expect(paymentRefusal(fail(409, 'frete_mudou', { cents: 0 }))).toMatchObject({
      action: 'confirm',
      cents: 0,
    })
  })

  test.each([
    ['sem details', undefined],
    ['centavos ausentes', {}],
    ['texto', { cents: '3190' }],
    ['quebrado', { cents: 31.9 }],
    ['negativo', { cents: -1 }],
    ['acima do inteiro seguro', { cents: 2 ** 53 }],
  ])('frete_mudou/total_mudou com centavos tortos (%s): tentar de novo', (_, details) => {
    for (const code of ['frete_mudou', 'total_mudou']) {
      expect(paymentRefusal(fail(409, code, details))).toEqual({
        action: 'retry',
        message: `mensagem do servidor (${code})`,
      })
    }
  })

  test.each(['frete_indisponivel', 'frete_nao_confirmado'])(
    '%s: volta à Entrega, com a mensagem no cartão "Forma de envio"',
    (code) => {
      expect(paymentRefusal(fail(409, code))).toEqual({
        action: 'delivery',
        target: 'shipping',
        message: `mensagem do servidor (${code})`,
      })
    },
  )

  test.each([
    [{ campo: 'city' }, 'city'],
    [{ campo: 'state' }, 'state'],
    // Sem o campo, ou com um que a tela não conhece: a Cidade, que é quem a frase manda corrigir.
    [undefined, 'city'],
    [{ campo: 'postalCode' }, 'city'],
    [{ campo: 7 }, 'city'],
  ])('endereco_cep com %j: volta à Entrega, com a mensagem no campo %s', (details, target) => {
    expect(paymentRefusal(fail(400, 'endereco_cep', details))).toEqual({
      action: 'delivery',
      target,
      message: 'mensagem do servidor (endereco_cep)',
    })
  })

  // P-1151: sem login no servidor (a sessão caiu: e-mail trocado ou saiu noutro aparelho), a
  // tela volta à Entrega, que pede o login; "Tentar de novo" só repetiria a recusa.
  test('login (401): entrar de novo', () => {
    expect(paymentRefusal(fail(401, 'login'))).toEqual({
      action: 'login',
      message: 'mensagem do servidor (login)',
    })
  })

  // O carrinho na tela não é o da conta logada (outra conta entrou noutra aba): a mensagem do
  // servidor pede para atualizar a página.
  test('conta (403): a mensagem do servidor, que pede para atualizar a página', () => {
    expect(paymentRefusal(fail(403, 'conta'))).toEqual({
      action: 'retry',
      message: 'mensagem do servidor (conta)',
    })
  })

  // Teto de recusas (decisão 4 da parte 6): 3 na conta ou 10 no IP numa hora pausam o cartão; o Pix segue.
  test('cartao_pausado (429): o cartão pausado, com a mensagem do servidor', () => {
    expect(paymentRefusal(fail(429, 'cartao_pausado'))).toEqual({
      action: 'paused',
      message: 'mensagem do servidor (cartao_pausado)',
    })
    // O 429 do limite de pedidos por IP (sem código) não pausa: tentar de novo.
    expect(paymentRefusal(fail(429)).action).toBe('retry')
  })

  test('itens: voltar ao carrinho', () => {
    expect(paymentRefusal(fail(409, 'itens'))).toEqual({
      action: 'cart',
      message: 'mensagem do servidor (itens)',
    })
  })

  test('409 sem código (já comprado): voltar ao carrinho; outro status sem código não', () => {
    expect(paymentRefusal(fail(409))).toEqual({
      action: 'cart',
      message: 'mensagem do servidor (409)',
    })
    expect(paymentRefusal(fail(400)).action).toBe('retry')
  })

  // A5: o "já comprado" com a referência da compra da própria conta: a Confirmação dela.
  test('409 sem código com a referência da compra: a Confirmação dela; referência vazia ou torta não', () => {
    expect(paymentRefusal(fail(409, undefined, { reference: 'ref-compra' }))).toEqual({
      action: 'bought',
      reference: 'ref-compra',
      message: 'mensagem do servidor (409)',
    })
    for (const reference of ['', 12, null]) {
      expect(paymentRefusal(fail(409, undefined, { reference })).action).toBe('cart')
    }
    expect(paymentRefusal(fail(400, undefined, { reference: 'ref-compra' })).action).toBe('retry')
  })

  test('confirmando: esperar', () => {
    expect(paymentRefusal(fail(409, 'confirmando'))).toEqual({
      action: 'wait',
      message: 'mensagem do servidor (confirmando)',
    })
  })

  test.each([
    ['confirmando', 409, 'wait'],
    ['confirmando', 502, 'wait'],
    ['em_andamento', 409, 'ongoing'],
  ])('%s (%s) com a referência da tentativa em curso: %s, com ela', (code, status, action) => {
    expect(paymentRefusal(fail(status, code, { reference: 'ref-em-curso' }))).toEqual({
      action,
      message: `mensagem do servidor (${code})`,
      reference: 'ref-em-curso',
    })
  })

  // P-1106, item 1.2: o Pix desta compra criado sem código; nunca "sendo confirmado".
  test('pix_gerando: a espera própria, com a mensagem do servidor e a referência (ou sem ela)', () => {
    expect(paymentRefusal(fail(409, 'pix_gerando', { reference: 'ref-gerando' }))).toEqual({
      action: 'generating',
      message: 'mensagem do servidor (pix_gerando)',
      reference: 'ref-gerando',
    })
    expect(paymentRefusal(fail(409, 'pix_gerando'))).toEqual({
      action: 'generating',
      message: 'mensagem do servidor (pix_gerando)',
    })
  })

  // P-1112: o 503 da tentativa anterior não confirmada tem código próprio; sem ele, `retry`.
  test('conferindo_anterior (503): a espera do pagamento anterior, com a mensagem do servidor', () => {
    expect(paymentRefusal(fail(503, 'conferindo_anterior'))).toEqual({
      action: 'previous',
      message: 'mensagem do servidor (conferindo_anterior)',
    })
    expect(paymentRefusal(fail(503)).action).toBe('retry')
  })

  test('em_andamento sem referência: a tentativa anterior ainda sem resposta', () => {
    expect(paymentRefusal(fail(409, 'em_andamento'))).toEqual({
      action: 'ongoing',
      message: 'mensagem do servidor (em_andamento)',
    })
  })

  test.each([
    ['vazia', { reference: '' }],
    ['número', { reference: 42 }],
    ['objeto', { reference: { id: 'ref' } }],
  ])('referência torta (%s): sem referência', (_, details) => {
    for (const [code, action] of [
      ['confirmando', 'wait'],
      ['em_andamento', 'ongoing'],
    ]) {
      expect(paymentRefusal(fail(409, code, details))).toEqual({
        action,
        message: `mensagem do servidor (${code})`,
      })
    }
  })

  test.each([
    [403, 'turnstile'],
    [503, 'frete_fora'],
    [503, 'pix_cancelamento'],
    // Sem Access Token ou conta do MP não conferida: nada foi ao MP, nunca "não pague de novo".
    [503, 'pagamento_indisponivel'],
    [400, undefined],
    [502, undefined],
    [503, undefined],
    [0, undefined],
  ])('o resto (%s %s): tentar de novo com a mensagem do servidor', (status, code) => {
    expect(paymentRefusal(fail(status, code))).toEqual({
      action: 'retry',
      message: `mensagem do servidor (${code ?? status})`,
    })
  })
})
