import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { CheckoutStatusResult } from '@/components/Checkout/api'
import { CheckoutStateProvider, useCheckoutState } from '@/components/Checkout/CheckoutState'
import { ConfirmationView } from '@/components/Checkout/ConfirmationView'
import { forgetPurchasedCart, purchaseMark } from '@/components/Checkout/forgetPurchasedCart'
import { PurchasedCartWatch } from '@/components/Cart/PurchasedCartWatch'
import { openCatalogFresh, openShopFresh } from '@/components/Cart/purchasedCart'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { formatBRL } from '@/lib/locale'
import type { Cart } from '@/payload-types'

import {
  FakeEcommerceProvider,
  cartWith,
  product,
  server,
  type CartItem,
} from '../helpers/fakeEcommerce'
import { axeViolations } from '../helpers/axe'
import { memoryStorage } from '../helpers/memoryStorage'

/**
 * Etapa 11, tarefa 18A: a Confirmação (`/checkout/confirmacao/<referência>`; spec
 * "Telas" 11 e 17, "Metas" 3, "Escolhas" 3). O estado da compra vem do
 * `fetchCheckoutStatus` falso (cada teste diz o que ele responde); o relógio é falso.
 * A tela só mostra o que o servidor diz: nunca confirma pagamento sozinha.
 */

const status = vi.hoisted(() =>
  vi.fn<(ref: string, signal?: AbortSignal) => Promise<CheckoutStatusResult>>(),
)
vi.mock('@/components/Checkout/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/Checkout/api')>()),
  fetchCheckoutStatus: status,
}))

vi.mock('@/providers/Auth', () => ({
  useAuth: () => ({ user: { id: 9, email: 'cliente@exemplo.com.br' }, setUser: vi.fn() }),
}))
// O carrinho do provider falso do plugin (como em tests/int/cart-page.int.spec.tsx): a
// Confirmação lê nele se o carrinho do navegador é o comprado.
vi.mock('@payloadcms/plugin-ecommerce/client/react', async () => ({
  useCart: (await import('../helpers/fakeEcommerce')).useFakeCart,
}))

// O endereço da tela, para o vigia do carrinho comprado (`PurchasedCartWatch`).
const nav = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }))

const REF = '0b9d4c4e-3f43-4d6e-9d55-1f0c3f9b7a10'
const NOW = new Date('2026-12-01T15:00:00.000Z')
const WAIT_MS = 5 * 60_000

const RESUMO: NonNullable<CheckoutStatus['resumo']> = {
  itens: [
    { title: 'Vela de 7 dias', quantity: 2, unitCents: 3000 },
    { title: 'Guia de miçangas', quantity: 1, unitCents: 4590 },
  ],
  subtotalCents: 10_590,
  freteCents: 2509,
  descontoCents: 529,
  jurosCents: 0,
  totalCents: 12_570,
  forma: 'pix',
  primeiroNome: 'Maria',
  cidade: 'Rio de Janeiro',
  uf: 'RJ',
  prazoMin: 5,
  prazoMax: 7,
  chegaAte: '2026-12-10',
}
const PAGO: CheckoutStatus = { estado: 'pago', pedido: 'K7P-2Q9M', resumo: RESUMO }
/** O mesmo pedido pago com cartão: sem desconto, os itens e o frete cheios. */
const PAGO_CARTAO: CheckoutStatus = {
  ...PAGO,
  resumo: { ...RESUMO, forma: 'card', descontoCents: 0, totalCents: 13_099 },
}

const ok = (value: CheckoutStatus): CheckoutStatusResult => ({ ok: true, status: value })
/** O servidor responde sempre `value` (o estado, ou o erro HTTP). */
const answer = (value: CheckoutStatus | number) =>
  status.mockImplementation(async () =>
    typeof value === 'number' ? { ok: false, httpStatus: value } : ok(value),
  )

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const settle = () => advance(0)

/** Sem carrinho no navegador (o provider falso do plugin, vazio). */
const view = (
  <FakeEcommerceProvider>
    <CheckoutStateProvider>
      <ConfirmationView reference={REF} />
    </CheckoutStateProvider>
  </FakeEcommerceProvider>
)

/** A tela que chega por navegação dentro do site (a do Pagamento): monta no navegador. */
async function renderView() {
  const rendered = render(view)
  await settle()
  return rendered
}

/** A carga nova do documento (endereço aberto direto ou F5): o HTML do servidor, hidratado. */
async function loadView() {
  const container = document.body.appendChild(document.createElement('div'))
  container.innerHTML = renderToString(view)
  render(view, { container, hydrate: true })
  await settle()
}

const title = () => screen.getByRole('heading', { level: 1 })
const text = () => document.body.textContent!.replace(/\s+/g, ' ')
const notice = () => document.querySelector('[data-slot="confirmation-notice"]')!.textContent
/** Uma linha do resumo (o termo e o valor), com espaço entre as partes. */
const row = (term: string) =>
  [...screen.getByText(term).parentElement!.children].map((part) => part.textContent).join(' ')
/** O valor de uma linha do resumo, em centavos (lido do "R$ 1.234,56" da tela). */
const cents = (term: string) => Number(row(term).split('R$')[1]!.replace(/\D/g, ''))
/** Os termos do resumo, na ordem da tela. */
const terms = () => [...document.querySelectorAll('dt')].map((dt) => dt.textContent)
const link = (name: string) => screen.getByRole('link', { name })
const calls = () => status.mock.calls.length

let visibility: DocumentVisibilityState
const setVisibility = async (next: DocumentVisibilityState) => {
  visibility = next
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
}

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
  vi.stubGlobal('sessionStorage', memoryStorage())
  vi.stubGlobal('localStorage', memoryStorage())
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  })
  answer({ estado: 'aguardando' })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  status.mockReset()
  server.mockReset()
  Reflect.deleteProperty(document, 'visibilityState')
})

describe('Confirmação — cada estado', () => {
  test('ao abrir, consulta o estado pela referência na hora; antes da resposta, o esqueleto', async () => {
    let release = (_: CheckoutStatusResult) => {}
    status.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await renderView()
    expect(status).toHaveBeenCalledTimes(1)
    expect(status.mock.calls[0]![0]).toBe(REF)
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).not.toBeNull()
    expect(title().textContent).toBe('Pedido')
    await act(async () => release(ok({ estado: 'aguardando' })))
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).toBeNull()
  })

  test('aguardando → "Confirmando seu pagamento…", e segue conferindo a cada 5 s', async () => {
    await renderView()
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(text()).toContain('Assim que o Mercado Pago confirmar, o número do pedido aparece aqui.')
    await advance(5_000)
    expect(calls()).toBe(2)
    await advance(5_000)
    expect(calls()).toBe(3)
  })

  test('pago → o nº do pedido, os itens, os valores, a forma, a entrega e o prazo; a espera para', async () => {
    answer(PAGO)
    await renderView()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    const page = text()
    expect(page).toContain('Anote o número do pedido para falar com a loja.')
    const items = screen.getAllByRole('listitem').map((li) => li.textContent!.replace(/\s+/g, ' '))
    expect(items).toEqual([
      expect.stringMatching(/^Vela de 7 dias.*Quantidade: 2.*R\$\s60,00$/),
      expect.stringMatching(/^Guia de miçangas.*Quantidade: 1.*R\$\s45,90$/),
    ])
    expect(terms()).toEqual([
      'Subtotal',
      'Entrega',
      'Desconto Pix',
      'Total pago',
      'Forma de pagamento',
    ])
    expect(row('Subtotal')).toMatch(/^Subtotal R\$\s105,90$/)
    expect(row('Entrega')).toMatch(/^Entrega R\$\s25,09$/)
    expect(row('Total pago')).toMatch(/^Total pago R\$\s125,70$/)
    expect(row('Forma de pagamento')).toBe('Forma de pagamento Pix')
    expect(page).toContain('Entrega para Maria — Rio de Janeiro/RJ')
    expect(page).toContain('5 a 7 dias úteis após a confirmação')
    expect(page).toContain('chega até qui., 10 de dez.')
    expect(link('Voltar à loja').getAttribute('href')).toBe('/')
    // O pedido em Meus pedidos, pelo código (passo 10 da parte 5).
    expect(link('Ver meu pedido').getAttribute('href')).toBe('/orders/K7P-2Q9M')
    await advance(60_000)
    expect(calls()).toBe(1)
  })

  test('pago no Pix → "Desconto Pix − R$ X", e Subtotal + Entrega − Desconto = Total pago', async () => {
    answer(PAGO)
    await renderView()
    // O sinal é só para os olhos; o leitor de tela ouve "menos".
    expect(row('Desconto Pix')).toMatch(/^Desconto Pix −menos R\$\s5,29$/)
    expect(screen.getByText('−').getAttribute('aria-hidden')).toBe('true')
    expect(cents('Subtotal') + cents('Entrega') - cents('Desconto Pix')).toBe(cents('Total pago'))
    expect(cents('Total pago')).toBe(12_570)
  })

  test('pago com cartão → "Cartão de crédito", sem a linha do desconto, e Subtotal + Entrega = Total pago', async () => {
    answer(PAGO_CARTAO)
    await renderView()
    expect(row('Forma de pagamento')).toBe('Forma de pagamento Cartão de crédito')
    expect(terms()).toEqual(['Subtotal', 'Entrega', 'Total pago', 'Forma de pagamento'])
    expect(text()).not.toContain('Desconto')
    expect(cents('Subtotal') + cents('Entrega')).toBe(cents('Total pago'))
    expect(cents('Total pago')).toBe(13_099)
  })

  // Como na tela do pedido (D-0056): o total é o que ela pagou, e os juros têm a linha deles.
  test('cartão parcelado com juros → a linha "Juros do parcelamento" e o Total pago com eles', async () => {
    answer({
      ...PAGO_CARTAO,
      resumo: { ...PAGO_CARTAO.resumo!, jurosCents: 1440, totalCents: 14_539 },
    })
    await renderView()
    expect(terms()).toEqual([
      'Subtotal',
      'Entrega',
      'Juros do parcelamento',
      'Total pago',
      'Forma de pagamento',
    ])
    expect(row('Juros do parcelamento')).toMatch(/^Juros do parcelamento R\$\s14,40$/)
    expect(cents('Subtotal') + cents('Entrega') + cents('Juros do parcelamento')).toBe(
      cents('Total pago'),
    )
    expect(cents('Total pago')).toBe(14_539)
  })

  test('o item mostra a variação gravada na compra, abaixo do nome (decisão 4 da parte 5)', async () => {
    const [vela, guia] = RESUMO.itens
    answer({
      ...PAGO,
      resumo: { ...RESUMO, itens: [{ ...vela!, variante: 'Cor: Branca' }, guia!] },
    })
    await renderView()
    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Vela de 7 diasCor: BrancaQuantidade: 2/),
      expect.stringMatching(/^Guia de miçangasQuantidade: 1/),
    ])
  })

  test('o resumo mostra só o primeiro nome e a cidade/UF da entrega', async () => {
    answer(PAGO)
    await renderView()
    const delivery = screen.getByText(/^Entrega para/)
    expect(delivery.textContent).toBe('Entrega para Maria — Rio de Janeiro/RJ')
    // Nada de endereço, CEP, CPF, e-mail ou telefone: a tela não tem onde mostrá-los.
    expect(text()).not.toMatch(/CEP|CPF|@|\d{5}-?\d{3}/)
  })

  // A tela do pedido diz o mesmo: as parcelas e o serviço; o Subtotal é o do servidor.
  test('cartão em 3x, o serviço de entrega e o Subtotal pronto do servidor', async () => {
    answer({
      ...PAGO_CARTAO,
      resumo: { ...PAGO_CARTAO.resumo!, parcelas: 3, servico: 'sedex', subtotalCents: 10_600 },
    })
    await renderView()
    expect(row('Forma de pagamento')).toBe('Forma de pagamento Cartão de crédito em 3x')
    // O servidor manda o Subtotal (o navegador não refaz a conta dos itens: daria R$ 105,90).
    expect(row('Subtotal')).toMatch(/^Subtotal R\$\s106,00$/)
    expect(text()).toContain('Entrega para Maria — Rio de Janeiro/RJCorreios SEDEX5 a 7 dias')
  })

  test('cartão com desconto (a loja não gera, mas o resumo traz) → "Desconto", como a tela do pedido', async () => {
    answer({ ...PAGO_CARTAO, resumo: { ...PAGO_CARTAO.resumo!, descontoCents: 500 } })
    await renderView()
    expect(terms()).toContain('Desconto')
    expect(terms()).not.toContain('Desconto Pix')
  })

  test('cada item com a miniatura: a foto do produto, ou o desenho da categoria, decorativa', async () => {
    vi.stubEnv('NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME', 'nuvem-teste')
    const [vela, guia] = RESUMO.itens
    answer({
      ...PAGO,
      resumo: {
        ...RESUMO,
        itens: [
          { ...vela!, foto: { publicId: 'loja/vela', alt: 'Vela branca' } },
          { ...guia!, icone: 'beads' },
        ],
      },
    })
    await renderView()
    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items.map((li) => li.querySelectorAll('[data-slot="store-image"]').length)).toEqual([
      1, 1,
    ])
    // Decorativa: o nome do produto já está ao lado. Sem foto, só o desenho (`OrderThumb`): o
    // nome ali repetido cortava palavras ("Guia de" no lugar de "Guia de miçangas").
    for (const li of items) {
      const thumb = li.querySelector('[data-slot="order-thumb"]')!
      expect(thumb.getAttribute('aria-hidden')).toBe('true')
      expect(thumb.contains(li.querySelector('[data-slot="store-image"]'))).toBe(true)
      expect(thumb.textContent).toBe('')
    }
    expect(items[0]!.querySelector('img')?.getAttribute('src')).toContain('loja/vela')
  })

  // A Confirmação diz a situação que Meus pedidos diz (pergunta 2 do item 6).
  test('pedido em análise pela loja (sem estoque ou pago em dobro) → "Recebemos seu pagamento", sem a data de chegada', async () => {
    answer({ ...PAGO, situacao: 'em_analise' })
    await renderView()
    expect(title().textContent).toBe('Recebemos seu pagamento')
    const page = text()
    expect(page).toContain('Estamos conferindo seu pedido e vamos falar com você.')
    expect(page).not.toContain('confirmado')
    expect(page).not.toContain('chega até')
    expect(page).toContain('Total pago')
    expect(link('Ver meu pedido').getAttribute('href')).toBe('/orders/K7P-2Q9M')
    await advance(60_000)
    expect(calls()).toBe(1)
  })

  test.each(['devolvido_em_parte', 'contestado', 'desistencia'] as const)(
    'pedido %s → "Pedido N confirmado", sem a data de chegada, com "Ver meu pedido" (onde está o contato)',
    async (situacao) => {
      answer({ ...PAGO, situacao })
      await renderView()
      expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
      expect(text()).toContain('Anote o número do pedido para falar com a loja.')
      expect(text()).not.toContain('chega até')
      expect(link('Ver meu pedido').getAttribute('href')).toBe('/orders/K7P-2Q9M')
    },
  )

  // O pedido devolvido inteiro: o carrinho dele já foi comprado, então nada de "escolha como
  // pagar"; a frase da tela do pedido, o caminho até ele e a loja.
  test('pedido devolvido inteiro → "Pagamento devolvido", a frase do pedido, "Ver meu pedido" e "Voltar à loja"', async () => {
    answer({ estado: 'devolvido', pedido: 'K7P-2Q9M' })
    await renderView()
    expect(title().textContent).toBe('Pagamento devolvido')
    expect(text()).toContain(
      'O valor inteiro foi devolvido. No cartão, pode demorar para aparecer na fatura.',
    )
    expect(text()).not.toContain('escolha como pagar')
    expect(link('Ver meu pedido').getAttribute('href')).toBe('/orders/K7P-2Q9M')
    expect(link('Voltar à loja').getAttribute('href')).toBe('/')
    expect(screen.queryByRole('link', { name: 'Voltar ao pagamento' })).toBeNull()
    await advance(60_000)
    expect(calls()).toBe(1)
  })

  test('pedido cancelado → "Pagamento cancelado", a frase do pedido, "Ver meu pedido" e "Voltar à loja"', async () => {
    answer({ estado: 'cancelado', pedido: 'K7P-2Q9M' })
    await renderView()
    expect(title().textContent).toBe('Pagamento cancelado')
    expect(text()).toContain(
      'Este pedido foi cancelado. Se o valor ainda não voltou para você, fale com a gente.',
    )
    expect(text()).not.toContain('Escolha como pagar')
    expect(text()).not.toContain('chega até')
    expect(link('Ver meu pedido').getAttribute('href')).toBe('/orders/K7P-2Q9M')
    expect(link('Voltar à loja').getAttribute('href')).toBe('/')
    expect(screen.queryByRole('link', { name: 'Voltar ao pagamento' })).toBeNull()
  })

  test('pedido sem problema: o selo de sucesso; com problema, o de aviso', async () => {
    answer(PAGO)
    const { unmount } = await renderView()
    expect(title().previousElementSibling!.className).toContain('sucesso')
    unmount()
    answer({ ...PAGO, situacao: 'contestado' })
    await renderView()
    expect(title().previousElementSibling!.className).toContain('aviso')
  })

  test('pago sem o resumo (pedido anterior ao checkout) → o nº do pedido e "Voltar à loja"', async () => {
    answer({ estado: 'pago', pedido: '77' })
    await renderView()
    expect(title().textContent).toBe('Pedido 77 confirmado')
    expect(text()).toContain('Anote o número do pedido para falar com a loja.')
    expect(screen.queryByText('Total pago')).toBeNull()
    expect(link('Voltar à loja').getAttribute('href')).toBe('/')
    expect(link('Ver meu pedido').getAttribute('href')).toBe('/orders/77')
  })

  test('sem o número do pedido: sem "Ver meu pedido"', async () => {
    answer({ estado: 'pago' })
    await renderView()
    expect(screen.queryByRole('link', { name: 'Ver meu pedido' })).toBeNull()
    expect(link('Voltar à loja').getAttribute('href')).toBe('/')
  })

  test('fora do pago, mesmo com um número de pedido na resposta: sem "Ver meu pedido"', async () => {
    answer({ estado: 'recusado', pedido: 'K7P-2Q9M' } as never)
    await renderView()
    expect(title().textContent).toBe('Pagamento não aprovado')
    expect(screen.getByRole('link', { name: 'Voltar ao pagamento' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Ver meu pedido' })).toBeNull()
  })

  // Decisão do dono (07/12/2026): fechada sem nada no Mercado Pago não é recusa.
  test('sem cobrança (fechada sem nada no Mercado Pago) → "Pagamento não concluído", o texto do dono e a volta ao Pagamento; a espera continua (nunca "não aprovado")', async () => {
    answer({ estado: 'sem_cobranca' })
    await renderView()
    expect(title().textContent).toBe('Pagamento não concluído')
    expect(text()).toContain(
      'Não encontramos cobrança deste pagamento. Você pode tentar de novo com o cartão ou pagar com Pix.',
    )
    expect(text()).not.toContain('não aprovado')
    expect(screen.getByRole('link', { name: 'Voltar ao pagamento' })).toBeTruthy()
    await advance(10_000)
    expect(calls()).toBe(3)
  })

  // P-1106: o Pix criado sem código. Textos do dono (17/12/2026).
  test('gerando → "Gerando seu código Pix…", sem botão; a espera continua e o QR entra quando chega', async () => {
    answer({ estado: 'gerando' })
    await renderView()
    expect(title().textContent).toBe('Gerando seu código Pix…')
    expect(text()).toContain('Assim que ele ficar pronto, aparece aqui para você pagar.')
    expect(screen.queryByRole('link', { name: 'Voltar ao pagamento' })).toBeNull()
    await advance(10_000)
    expect(calls()).toBe(3)
  })

  // Carrinho já comprado ou pagamento com problema: nunca "pague de novo" (texto do dono).
  test('conferindo → "Estamos conferindo seu pagamento", "Não pague de novo", sem botão de pagar; a espera continua', async () => {
    answer({ estado: 'conferindo' })
    await renderView()
    expect(title().textContent).toBe('Estamos conferindo seu pagamento')
    expect(text()).toContain(
      'Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.',
    )
    expect(screen.queryByRole('link', { name: 'Voltar ao pagamento' })).toBeNull()
    await advance(10_000)
    expect(calls()).toBe(3)
  })

  test('em análise → o que acontece, sem prazo inventado; a espera continua', async () => {
    answer({ estado: 'em_analise' })
    await renderView()
    expect(title().textContent).toBe('Pagamento em análise')
    expect(text()).toContain(
      'O Mercado Pago está analisando o pagamento. Quando ele responder, o resultado aparece nesta página.',
    )
    expect(text()).not.toMatch(/\d+\s*(minuto|hora|dia)/)
    await advance(10_000)
    expect(calls()).toBe(3)
  })

  test.each<[CheckoutStatus, string, string]>([
    [
      { estado: 'recusado', recusa: 'limite', forma: 'card' },
      'Pagamento não aprovado',
      'O cartão não tem limite disponível para esta compra. Use outro cartão ou pague com Pix.',
    ],
    [
      { estado: 'recusado' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    // Só a tentativa de cartão ganha o motivo do cartão, pela forma que o servidor diz; o Pix
    // nunca recebe texto de cartão, e sem a forma (tentativa sem meio gravado) não se sabe.
    [
      { estado: 'recusado', recusa: 'banco', forma: 'card' },
      'Pagamento não aprovado',
      'O banco recusou o pagamento. Use outro cartão ou pague com Pix.',
    ],
    [
      { estado: 'recusado', recusa: 'banco', forma: 'pix' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    [
      { estado: 'recusado', recusa: 'banco', forma: 'pix' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    [
      { estado: 'recusado', recusa: 'banco' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    [
      { estado: 'recusado', recusa: 'banco' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    // Erro técnico ou pagamento duplicado: o aviso de conferir antes de pagar de novo vale
    // também aqui (dono, 05/12/2026).
    [
      { estado: 'recusado', recusa: 'conferir', forma: 'card' },
      'Pagamento não aprovado',
      'Não conseguimos confirmar este pagamento. Antes de tentar de novo, confira no app do seu cartão se a compra foi aprovada.',
    ],
    // Textos do painel do Cartão que não servem aqui: não há seletor de parcelas nesta tela,
    // e o "acabou de ser feito" pode ser lido horas depois (decisão do dono, 03/12/2026).
    [
      { estado: 'recusado', recusa: 'parcelas', forma: 'card' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    [
      { estado: 'recusado', recusa: 'duplicado', forma: 'card' },
      'Pagamento não aprovado',
      'Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    // B2 do item 5 da revisão da etapa 11: a recusa tardia que pausou o cartão. "Use outro
    // cartão" mandaria a cliente a um cartão que a loja não aceita agora.
    [
      { estado: 'recusado', recusa: 'limite', forma: 'card', cartaoPausado: true },
      'Pagamento não aprovado',
      'Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Pague com Pix ou tente o cartão mais tarde.',
    ],
    [
      { estado: 'recusado', recusa: 'conferir', forma: 'card', cartaoPausado: true },
      'Pagamento não aprovado',
      'Antes de pagar de novo, confira no app do seu cartão se a compra foi aprovada. Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Se precisar, pague com Pix.',
    ],
    [
      { estado: 'expirado' },
      'Código Pix vencido',
      'Este código Pix venceu. Gere um novo para pagar.',
    ],
    [
      { estado: 'cancelado' },
      'Pagamento cancelado',
      'Este pagamento foi cancelado. Escolha como pagar para tentar de novo.',
    ],
    // Texto do dono (26/12/2026).
    [
      { estado: 'devolvido' },
      'Pagamento devolvido',
      'O valor inteiro deste pagamento foi devolvido. No cartão, pode demorar para aparecer na fatura. Se ainda quiser comprar, escolha como pagar.',
    ],
  ])('%j → o motivo e "Voltar ao pagamento"; a espera para', async (value, heading, reason) => {
    answer(value)
    await renderView()
    expect(title().textContent).toBe(heading)
    expect(text()).toContain(reason)
    expect(link('Voltar ao pagamento').getAttribute('href')).toBe('/checkout/pagamento')
    await advance(60_000)
    expect(calls()).toBe(1)
  })

  test.each([400, 404])(
    'referência inválida (%i) → a mensagem e "Voltar à loja"; a espera para',
    async (code) => {
      answer(code)
      await renderView()
      expect(title().textContent).toBe('Pedido não encontrado')
      expect(text()).toContain('Confira se o endereço desta página está completo.')
      expect(link('Voltar à loja').getAttribute('href')).toBe('/')
      await advance(60_000)
      expect(calls()).toBe(1)
    },
  )

  test('nenhum estado promete e-mail', async () => {
    const states: (CheckoutStatus | number)[] = [
      { estado: 'aguardando' },
      PAGO,
      { estado: 'em_analise' },
      { estado: 'recusado' },
      { estado: 'expirado' },
      { estado: 'cancelado' },
      404,
    ]
    for (const value of states) {
      answer(value)
      await renderView()
      expect(text(), JSON.stringify(value)).not.toMatch(/e-?mail/i)
      cleanup()
    }
  })
})

describe('Confirmação — a espera', () => {
  test('rede caída ou 503: segue tentando a cada 5 s, sem aviso, no esqueleto', async () => {
    answer(0)
    await renderView()
    answer(503)
    await advance(5_000)
    expect(calls()).toBe(2)
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).not.toBeNull()
    answer({ estado: 'aguardando' })
    await advance(5_000)
    expect(title().textContent).toBe('Confirmando seu pagamento…')
  })

  test('aba escondida: para; ao voltar, confere na hora e segue a cada 5 s', async () => {
    await renderView()
    await setVisibility('hidden')
    await advance(60_000)
    expect(calls()).toBe(1)
    await setVisibility('visible')
    expect(calls()).toBe(2)
    await advance(5_000)
    expect(calls()).toBe(3)
  })

  test('~5 min sem mudança: para, com o aviso e "Atualizar", que confere na hora e volta a esperar', async () => {
    await renderView()
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    await advance(WAIT_MS)
    const atWait = calls()
    await advance(60_000)
    expect(calls()).toBe(atWait)
    expect(text()).toContain('Esta página parou de se atualizar sozinha.')
    expect(notice()).toBe('Esta página parou de se atualizar sozinha.')
    const refresh = screen.getByRole('button', { name: 'Atualizar' })
    refresh.focus()
    await act(async () => void fireEvent.click(refresh))
    await settle()
    expect(calls()).toBe(atWait + 1)
    // O botão sai: o foco vai ao título do estado, não ao `body`.
    expect(document.activeElement).toBe(title())
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    await advance(5_000)
    expect(calls()).toBe(atWait + 2)
  })

  test('a 2ª parada é anunciada de novo: o "Atualizar" limpa o aviso da 1ª', async () => {
    await renderView()
    await advance(WAIT_MS + 60_000)
    expect(notice()).toBe('Esta página parou de se atualizar sozinha.')
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Atualizar' })))
    await settle()
    expect(notice()).toBe('')
    await advance(WAIT_MS + 60_000)
    expect(notice()).toBe('Esta página parou de se atualizar sozinha.')
  })

  // Os ~5 min correm com a aba escondida (o Pix pago no app do banco): ao voltar, a página
  // não fica parada esperando um "Atualizar".
  test('parou com a aba escondida → ao voltar, confere na hora e volta a esperar', async () => {
    await renderView()
    await setVisibility('hidden')
    await advance(WAIT_MS + 60_000)
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeTruthy()
    const before = calls()
    answer(PAGO)
    await setVisibility('visible')
    await settle()
    expect(calls()).toBe(before + 1)
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
  })

  // No celular a página congela em segundo plano: os ~5 min vencem só quando ela volta, e a
  // volta à vista chega antes da parada. A página não pode parar com o cliente olhando.
  test('os ~5 min vencem logo depois de a aba voltar à vista → volta a esperar, sem parar', async () => {
    await renderView()
    await setVisibility('hidden')
    await advance(WAIT_MS - 2_000)
    await setVisibility('visible')
    await advance(2_000)
    await settle()
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    expect(notice()).not.toBe('Esta página parou de se atualizar sozinha.')
    const before = calls()
    await advance(5_000)
    expect(calls()).toBe(before + 1)
  })

  // O limite: voltou há menos de 15 s → recomeça; há mais → para.
  test.each([
    [12_000, false],
    [20_000, true],
  ])('a aba voltou há %i ms quando os ~5 min vencem → parada: %s', async (ago, stops) => {
    await renderView()
    await setVisibility('hidden')
    await advance(WAIT_MS - ago)
    await setVisibility('visible')
    await advance(ago)
    await settle()
    expect(screen.queryByRole('button', { name: 'Atualizar' }) !== null).toBe(stops)
  })

  test('a aba voltou à vista há mais de 15 s e os ~5 min vencem → para, com "Atualizar"', async () => {
    await renderView()
    await setVisibility('hidden')
    await setVisibility('visible')
    await advance(WAIT_MS + 60_000)
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeTruthy()
  })

  test('a retomada ao voltar à aba tira o "Atualizar" focado → o foco vai ao título, não ao body', async () => {
    await renderView()
    await advance(WAIT_MS + 60_000)
    screen.getByRole('button', { name: 'Atualizar' }).focus()
    await setVisibility('hidden')
    await setVisibility('visible')
    await settle()
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    expect(document.activeElement).toBe(title())
  })

  test('a retomada ao voltar à aba com o foco noutro lugar não mexe no foco', async () => {
    await renderView()
    await advance(WAIT_MS + 60_000)
    ;(document.activeElement as HTMLElement | null)?.blur()
    expect(document.activeElement).toBe(document.body)
    await setVisibility('hidden')
    await setVisibility('visible')
    await settle()
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    expect(document.activeElement).toBe(document.body)
  })

  test('parou com a aba à vista → fica parada até o "Atualizar" (nada confere sozinho)', async () => {
    await renderView()
    await advance(WAIT_MS + 60_000)
    const before = calls()
    await advance(10 * 60_000)
    expect(calls()).toBe(before)
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeTruthy()
  })

  test('mudança de estado recomeça os ~5 min', async () => {
    await renderView()
    await advance(4 * 60_000)
    answer({ estado: 'em_analise' })
    await advance(5_000)
    expect(title().textContent).toBe('Pagamento em análise')
    // 5 min depois da 1ª consulta, mas só 1 depois da mudança: segue esperando.
    await advance(60_000)
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    const before = calls()
    await advance(5_000)
    expect(calls()).toBe(before + 1)
    await advance(WAIT_MS)
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeTruthy()
  })

  test('na última consulta dos ~5 min, um estado final vale sem "Atualizar"', async () => {
    await renderView()
    await advance(WAIT_MS - 1)
    answer(PAGO)
    await advance(1)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
  })

  test('sem nenhuma resposta em ~5 min → "Não foi possível consultar o pedido agora." e "Atualizar"', async () => {
    answer(0)
    await renderView()
    await advance(WAIT_MS + 10_000)
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).toBeNull()
    expect(text()).toContain('Não foi possível consultar o pedido agora.')
    answer(PAGO)
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Atualizar' })))
    await settle()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
  })
})

describe('Confirmação — anúncio e foco', () => {
  /** O que o 1º estado "aguardando" anuncia: o título e o texto abaixo dele. */
  const WAITING =
    'Confirmando seu pagamento… Assim que o Mercado Pago confirmar, o número do pedido aparece aqui.'

  test('carga nova do documento: o 1º estado é anunciado uma vez, com o texto, sem mexer no foco', async () => {
    await loadView()
    expect(notice()).toBe(WAITING)
    expect(document.activeElement).toBe(document.body)
    await advance(5_000)
    expect(notice()).toBe(WAITING)
    expect(document.activeElement).toBe(document.body)
  })

  // O leitor de tela ouvia "Pagamento não aprovado" sem o motivo, e "Estamos conferindo seu
  // pagamento" sem o "Não pague de novo".
  test.each<[CheckoutStatus, string]>([
    [
      { estado: 'recusado' },
      'Pagamento não aprovado Você pode tentar de novo com Pix ou com outro cartão.',
    ],
    [
      { estado: 'conferindo' },
      'Estamos conferindo seu pagamento Não pague de novo. Se precisar, fale com a gente pelos contatos no fim da página.',
    ],
    [PAGO, 'Pedido K7P-2Q9M confirmado Anote o número do pedido para falar com a loja.'],
  ])('carga nova: o 1º estado %j é anunciado com o texto abaixo do título', async (value, said) => {
    answer(value)
    await loadView()
    expect(notice()).toBe(said)
  })

  test('chegada do Pagamento: o foco no título; o 1º estado leva o foco ao título dele, sem anúncio', async () => {
    let release = (_: CheckoutStatusResult) => {}
    status.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await renderView()
    expect(title().textContent).toBe('Pedido')
    expect(document.activeElement).toBe(title())
    await act(async () => release(ok({ estado: 'aguardando' })))
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(document.activeElement).toBe(title())
    // O foco diz o título; a região viva, só o texto abaixo dele.
    expect(notice()).toBe('Assim que o Mercado Pago confirmar, o número do pedido aparece aqui.')
  })

  test('o estado mudou → o foco vai ao título novo (só na mudança)', async () => {
    await loadView()
    answer({ estado: 'em_analise' })
    await advance(5_000)
    expect(document.activeElement).toBe(title())
    expect(title().textContent).toBe('Pagamento em análise')
    // O texto abaixo do título (a região viva também o diz agora).
    const lead = document.querySelector<HTMLElement>('h1 + p')!
    expect(lead.textContent).toMatch(/^O Mercado Pago está analisando/)
    lead.setAttribute('tabindex', '-1')
    lead.focus()
    await advance(5_000)
    // O mesmo estado: o foco fica onde o cliente o deixou.
    expect(document.activeElement).not.toBe(title())
    answer({ estado: 'recusado' })
    await advance(5_000)
    expect(document.activeElement).toBe(title())
    expect(title().textContent).toBe('Pagamento não aprovado')
    // O foco já diz o título novo: a região viva diz só o motivo, abaixo dele.
    expect(notice()).toBe('Você pode tentar de novo com Pix ou com outro cartão.')
  })
})

/**
 * Decisão 4 do dono (07/12/2026): a Confirmação de um Pix pendente (aberta noutro aparelho,
 * ou de novo depois de fechar a página) mostra o QR, o copia e cola e a validade, para pagar
 * dali. Só o estado `aguardando` com o `pix` do servidor e antes da validade: substituído
 * (o Pix novo cancela este), cancelado, vencido ou pago, o QR sai na hora.
 */
describe('Confirmação — o Pix pendente', () => {
  /** Vale 1 h (15:00 → 16:00 UTC; 13:00 em São Paulo). */
  const PIX = {
    qrCode: '00020101021226850014br.gov.bcb.pix-confirmacao',
    qrCodeBase64: 'iVBORw0KGgoAAAANSUhEUg==',
    expiresAt: '2026-12-01T16:00:00.000Z',
    totalCents: 11_850,
    primeiroNome: 'Maria',
    cidade: 'Rio de Janeiro',
    uf: 'RJ',
  }
  const PENDENTE: CheckoutStatus = { estado: 'aguardando', pix: PIX }
  /** O valor como a tela o lê (o espaço fixo do `formatBRL` vira espaço comum). */
  const brl = (cents: number) => formatBRL(cents).replace(/\s/g, ' ')
  const qr = () => screen.queryByRole('img', { name: /QR Code do Pix/ })
  const code = () =>
    screen.queryByRole<HTMLInputElement>('textbox', { name: 'Código Pix copia e cola' })

  test('aguardando com o Pix → "Aguardando o pagamento do Pix", o QR, o copia e cola, "Copiar código" e a validade; o foco fica no título', async () => {
    answer(PENDENTE)
    await renderView()
    // com um Pix para pagar à vista (texto do dono, 17/12/2026); sem ele, "Confirmando…"
    expect(title().textContent).toBe('Aguardando o pagamento do Pix')
    expect(qr()).not.toBeNull()
    expect(code()!.value).toBe(PIX.qrCode)
    expect(screen.getByRole('button', { name: 'Copiar código' })).toBeTruthy()
    expect(text()).toContain('Vale até 13:00 (horário de Brasília)')
    // aberta depois, a duração cheia enganaria: só a hora de vencer
    expect(text()).not.toContain('vale por')
    expect(document.activeElement).toBe(title())
  })

  // Texto do dono (17/12/2026): o título com QR só enquanto há um Pix para pagar.
  test('o QR sai na validade → o título volta a "Confirmando seu pagamento…"', async () => {
    answer(PENDENTE)
    await renderView()
    expect(title().textContent).toBe('Aguardando o pagamento do Pix')
    await advance(Date.parse(PIX.expiresAt) - Date.now())
    expect(qr()).toBeNull()
    expect(title().textContent).toBe('Confirmando seu pagamento…')
  })

  test.each(['gerando', 'conferindo'] as const)('%s: sem violações do axe', async (estado) => {
    answer({ estado })
    const { container } = await renderView()
    vi.useRealTimers()
    expect(await axeViolations(container)).toEqual([])
  })

  test('aguardando com o Pix: sem violações do axe', async () => {
    answer(PENDENTE)
    const { container } = await renderView()
    vi.useRealTimers()
    expect(await axeViolations(container)).toEqual([])
  })

  // Decisão D do dono (17/12/2026): como pagar, sob o QR, também aqui.
  test('com o Pix: os 3 passos do dono numa lista ordenada', async () => {
    answer(PENDENTE)
    await renderView()
    const steps = screen.getByRole('list')
    expect(steps.tagName).toBe('OL')
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Abra o app do seu banco.',
      'Escolha pagar com Pix e use o QR Code ou o código copia e cola.',
      'Confirme. A confirmação aqui é automática, sem enviar comprovante.',
    ])
  })

  // Decisão B do dono (07/12/2026): o valor e para quem é, sem dado pessoal além do
  // primeiro nome e da cidade/UF.
  test('com o Pix: "Pix de R$ X" e "Entrega para <primeiro nome> — <cidade>/<UF>"; o QR leva o valor no nome', async () => {
    answer(PENDENTE)
    await renderView()
    expect(text()).toContain(`Pix de ${brl(11_850)}`)
    expect(text()).toContain('Entrega para Maria — Rio de Janeiro/RJ')
    expect(screen.getByRole('img', { name: /^QR Code do Pix de R\$\s118,50$/ })).toBeTruthy()
  })

  test('tentativa sem entrega gravada → "Pix de R$ X", sem a linha da entrega', async () => {
    answer({
      estado: 'aguardando',
      pix: {
        qrCode: PIX.qrCode,
        qrCodeBase64: PIX.qrCodeBase64,
        expiresAt: PIX.expiresAt,
        totalCents: 11_850,
      },
    })
    await renderView()
    expect(text()).toContain(`Pix de ${brl(11_850)}`)
    expect(text()).not.toContain('Entrega para')
  })

  test('o Pix chega depois do 1º estado → a espera também vai até depois da validade', async () => {
    await renderView()
    answer(PENDENTE)
    await advance(5_000)
    expect(qr()).not.toBeNull()
    await advance(30 * 60_000)
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    expect(qr()).not.toBeNull()
  })

  test('a espera vai até 5 min depois da validade; o servidor ainda em "aguardando" → para, com "Atualizar"', async () => {
    answer(PENDENTE)
    await renderView()
    await advance(65 * 60_000 - 1)
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    await advance(10_001)
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeTruthy()
  })

  test('validade fora do formato → nenhum QR', async () => {
    answer({ estado: 'aguardando', pix: { ...PIX, expiresAt: 'amanhã' } })
    await renderView()
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(qr()).toBeNull()
  })

  test('o QR vence com o foco no "Copiar código" → o foco vai ao título e "Este código Pix venceu." é anunciado', async () => {
    answer(PENDENTE)
    await renderView()
    act(() => screen.getByRole('button', { name: 'Copiar código' }).focus())
    await advance(60 * 60_000)
    expect(qr()).toBeNull()
    expect(document.activeElement).toBe(title())
    expect(notice()).toBe('Este código Pix venceu.')
  })

  test('o QR vence com o foco fora dele → o foco fica, e o vencimento é anunciado', async () => {
    answer(PENDENTE)
    await renderView()
    const outside = document.body.appendChild(document.createElement('button'))
    act(() => outside.focus())
    await advance(60 * 60_000)
    expect(document.activeElement).toBe(outside)
    expect(notice()).toBe('Este código Pix venceu.')
    outside.remove()
  })

  test('o 1º estado sem o Pix (o servidor ainda não leu o Mercado Pago) e o seguinte com ele → o QR aparece, sem mexer no foco, e o título novo é anunciado', async () => {
    await loadView()
    expect(qr()).toBeNull()
    answer(PENDENTE)
    await advance(5_000)
    expect(qr()).not.toBeNull()
    expect(document.activeElement).not.toBe(title())
    expect(title().textContent).toBe('Aguardando o pagamento do Pix')
    expect(notice()).toBe('Aguardando o pagamento do Pix')
    // Um Pix novo no lugar deste (o mesmo título): nada a anunciar de novo.
    answer({ ...PENDENTE, pix: { ...PIX, qrCode: `${PIX.qrCode}-novo` } })
    await advance(5_000)
    expect(code()!.value).toBe(`${PIX.qrCode}-novo`)
    expect(notice()).toBe('Aguardando o pagamento do Pix')
  })

  test('uma resposta sem o Pix depois de ele aparecer (a leitura do Mercado Pago falhou) → o QR válido fica', async () => {
    answer(PENDENTE)
    await renderView()
    answer({ estado: 'aguardando' })
    await advance(5_000)
    expect(qr()).not.toBeNull()
  })

  test.each([
    [
      'cancelado (um Pix novo, gerado noutra aba ou aparelho, cancela este)',
      { estado: 'cancelado' },
      'Pagamento cancelado',
    ],
    ['vencido', { estado: 'expirado' }, 'Código Pix vencido'],
    ['recusado', { estado: 'recusado', forma: 'pix' }, 'Pagamento não aprovado'],
  ] as const)('%s → o QR e o copia e cola saem; o estado certo', async (_, next, heading) => {
    answer(PENDENTE)
    await renderView()
    answer(next as CheckoutStatus)
    await advance(5_000)
    expect(title().textContent).toBe(heading)
    expect(qr()).toBeNull()
    expect(code()).toBeNull()
    expect(text()).not.toContain(PIX.qrCode)
  })

  test('pago muito depois dos ~5 min (o cliente pagou no celular) → a tela confere sozinha e mostra o pedido', async () => {
    answer(PENDENTE)
    await renderView()
    await advance(40 * 60_000)
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    expect(qr()).not.toBeNull()
    answer(PAGO)
    await advance(5_000)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(qr()).toBeNull()
  })

  test('na validade, o QR sai pelo relógio, mesmo com o servidor ainda em "aguardando"; a última consulta decide', async () => {
    answer(PENDENTE)
    await renderView()
    await advance(60 * 60_000 - 1)
    expect(qr()).not.toBeNull()
    await advance(1)
    expect(qr()).toBeNull()
    expect(code()).toBeNull()
    answer({ estado: 'expirado' })
    await advance(10_000)
    expect(title().textContent).toBe('Código Pix vencido')
  })

  test('Pix já vencido no relógio do aparelho → nenhum QR', async () => {
    answer({ estado: 'aguardando', pix: { ...PIX, expiresAt: '2026-12-01T14:59:59.000Z' } })
    await renderView()
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(qr()).toBeNull()
  })

  test('em análise com um Pix no corpo → nenhum QR (só o `aguardando` mostra)', async () => {
    answer({ estado: 'em_analise', pix: PIX })
    await renderView()
    expect(qr()).toBeNull()
  })
})

// D-0093: a conta saiu (noutra aba, noutro aparelho) com a tela esperando. A página abre de novo, e o
// servidor pede o login e volta para a mesma compra.
describe('Confirmação — sem login na consulta (401)', () => {
  const PIX = {
    qrCode: 'copia-e-cola',
    qrCodeBase64: 'aW1n',
    expiresAt: new Date(NOW.getTime() + 60 * 60_000).toISOString(),
    totalCents: 12_570,
    primeiroNome: 'Maria',
    cidade: 'Rio de Janeiro',
    uf: 'RJ',
  }
  const qr = () => screen.queryByRole('img', { name: /QR Code do Pix/ })
  const replace = vi.fn<(url: string) => void>()
  beforeEach(() => {
    replace.mockReset()
    vi.stubGlobal('location', { ...window.location, replace })
  })
  const REOPENED = `/checkout/confirmacao/${REF}`

  test('na 1ª consulta → abre a página de novo, uma vez, e não pergunta mais', async () => {
    answer(401)
    await renderView()
    expect(replace).toHaveBeenCalledExactlyOnceWith(REOPENED)
    await advance(60_000)
    expect(calls()).toBe(1)
    expect(replace).toHaveBeenCalledTimes(1)
  })

  test('com o Pix à vista → o Pix, o nome e a cidade saem na hora, antes de a página trocar', async () => {
    answer({ estado: 'aguardando', pix: PIX })
    await renderView()
    expect(qr()).not.toBeNull()
    answer(401)
    await advance(5_000)
    expect(replace).toHaveBeenCalledExactlyOnceWith(REOPENED)
    expect(qr()).toBeNull()
    expect(text()).not.toContain('Maria')
    expect(document.querySelector('[data-slot="confirmation-skeleton"]')).not.toBeNull()
  })

  test.each([
    ['no título', { estado: 'aguardando' }, () => title()],
    [
      'no "Copiar código"',
      { estado: 'aguardando', pix: PIX },
      () => screen.getByRole('button', { name: 'Copiar código' }),
    ],
    ['no "Voltar ao pagamento"', { estado: 'sem_cobranca' }, () => link('Voltar ao pagamento')],
  ] as const)(
    'com o foco %s → vai ao título do esqueleto, nunca ao `body`',
    async (_, before, focused) => {
      answer(before)
      await renderView()
      act(() => focused().focus())
      answer(401)
      await advance(5_000)
      expect(title().textContent).toBe('Pedido')
      expect(document.activeElement).toBe(title())
    },
  )

  test('a página nova não veio (cancelada com Esc) → "Atualizar", que abre de novo', async () => {
    answer(401)
    await renderView()
    await advance(30_000)
    expect(text()).toContain('Não foi possível consultar o pedido agora.')
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Atualizar' })))
    await settle()
    expect(replace.mock.calls).toEqual([[REOPENED], [REOPENED]])
  })

  test('na última consulta da espera → também', async () => {
    await renderView()
    await advance(WAIT_MS - 1_000)
    answer(401)
    await advance(1_000)
    expect(replace).toHaveBeenCalledExactlyOnceWith(REOPENED)
  })

  test('sem conexão ou 503 → não é falta de login: segue conferindo', async () => {
    answer(503)
    await renderView()
    await advance(5_000)
    expect(calls()).toBe(2)
    expect(replace).not.toHaveBeenCalled()
  })
})

/**
 * O carrinho do navegador só sai se for o comprado (o COMUM da revisão da rodada 11D: o link
 * da Confirmação aberto noutro aparelho apagava o carrinho de lá). Quem diz é o `purchasedAt`
 * do carrinho do plugin: a tela o lê de novo ao ver o `pago` (o que está em memória pode ser
 * de antes do pagamento). Aqui o carrinho é o do provider falso, e `server('refresh')` é a
 * leitura: por padrão, o servidor responde o carrinho já comprado.
 */
/**
 * A2 do item 6: o Pix aberto no celular e pago com cartão no computador. O Pix fecha (cancelado
 * ou vencido), e o servidor diz qual compra da conta pagou o carrinho (`compra`): a tela abre a
 * Confirmação dela, como o Pagamento já faz, e nunca manda pagar de novo.
 */
describe('Confirmação — o carrinho pago por outro caminho', () => {
  const replace = vi.fn<(url: string) => void>()
  const OTHER = '5c1e2f7a-9b3d-4c8e-8f21-6a7b8c9d0e1f'
  beforeEach(() => {
    replace.mockReset()
    vi.stubGlobal('location', { ...window.location, replace })
  })

  test.each(['cancelado', 'expirado'] as const)(
    '%s com a compra que pagou → abre a Confirmação dela, sem "Voltar ao pagamento"',
    async (estado) => {
      answer({ estado, compra: OTHER })
      await renderView()
      expect(replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${OTHER}`)
      expect(screen.queryByRole('link', { name: 'Voltar ao pagamento' })).toBeNull()
      expect(text()).not.toMatch(/cancelado|venceu|Gere um novo/)
      await advance(60_000)
      expect(calls()).toBe(1)
      expect(replace).toHaveBeenCalledTimes(1)
    },
  )

  test('o Pix à vista e depois cancelado com a compra → o QR sai, e a Confirmação da compra abre', async () => {
    answer({
      estado: 'aguardando',
      pix: {
        qrCode: 'copia-e-cola',
        qrCodeBase64: 'aW1n',
        expiresAt: new Date(NOW.getTime() + 60 * 60_000).toISOString(),
        totalCents: 12_570,
      },
    })
    await renderView()
    expect(screen.queryByRole('img', { name: /QR Code do Pix/ })).not.toBeNull()
    answer({ estado: 'cancelado', compra: OTHER })
    await advance(5_000)
    expect(screen.queryByRole('img', { name: /QR Code do Pix/ })).toBeNull()
    expect(replace).toHaveBeenCalledExactlyOnceWith(`/checkout/confirmacao/${OTHER}`)
  })

  test('a página nova não veio (cancelada com Esc) → "Não foi possível consultar o pedido agora." e "Atualizar"', async () => {
    answer({ estado: 'cancelado', compra: OTHER })
    await renderView()
    await advance(30_000)
    expect(text()).toContain('Não foi possível consultar o pedido agora.')
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeTruthy()
  })

  test('cancelado sem a compra → "Pagamento cancelado" e "Voltar ao pagamento", como antes', async () => {
    answer({ estado: 'cancelado' })
    await renderView()
    expect(replace).not.toHaveBeenCalled()
    expect(title().textContent).toBe('Pagamento cancelado')
  })
})

describe('Confirmação — o carrinho comprado sai só do navegador (Tarefa 18B)', () => {
  /** O caminho da própria Confirmação: a recarga volta a ele. */
  const PATH = `/checkout/confirmacao/${REF}`
  /** O e-mail que a Entrega deixou no estado do checkout (fictício). */
  const EMAIL = 'cliente@exemplo.com'
  const CHECKOUT = JSON.stringify({
    version: 3,
    account: 9,
    email: EMAIL,
    contact: null,
    delivery: null,
    shipping: null,
  })
  const VELA = { id: 'linha-vela', product: product(3, 'Vela de sete dias'), quantity: 1 }
  /** O carrinho como estava no navegador antes do pagamento. */
  const CART = cartWith(VELA as unknown as CartItem)
  /** O mesmo carrinho depois de pago: o webhook marcou a compra (`settle.ts`). */
  const BOUGHT: Cart = { ...CART, purchasedAt: '2026-12-01T14:59:00.000Z' }
  /** Outro carrinho, montado depois (ou noutro aparelho) e ainda não comprado. */
  const OTHER: Cart = { ...CART, id: 43 }

  let replace: ReturnType<typeof vi.fn<(url: string) => void>>

  /** O que o estado do checkout tem agora (o e-mail), para ver a limpeza. */
  function CheckoutEmail() {
    return <output data-testid="checkout-email">{useCheckoutState().email ?? ''}</output>
  }
  const checkoutEmail = () => screen.getByTestId('checkout-email').textContent

  /** A Confirmação com `cart` em memória no plugin (`null`: nenhum, ou o salvo ainda chegando). */
  async function renderWithState(reference = REF, cart: Cart | null = CART) {
    render(
      <FakeEcommerceProvider initial={cart ?? undefined}>
        <CheckoutStateProvider>
          <CheckoutEmail />
          <ConfirmationView reference={reference} />
        </CheckoutStateProvider>
      </FakeEcommerceProvider>,
    )
    await settle()
  }

  /** O carrinho de convidado do plugin no `localStorage` (id e segredo fictícios). */
  const saveGuestCart = (id = '1', secret = 'segredo-do-convidado') => {
    localStorage.setItem('cart', id)
    localStorage.setItem('cart_secret', secret)
  }
  /** A página da compra paga saiu, e o cliente montou outro carrinho e voltou à Entrega. */
  const leaveAndShopAgain = () => {
    window.dispatchEvent(new Event('pagehide'))
    cleanup()
    saveGuestCart('43', 'segredo-novo')
    sessionStorage.setItem('checkout', CHECKOUT)
  }
  /**
   * O servidor responde `cart` a cada leitura do carrinho (um objeto novo por resposta, como
   * na rede); outro pedido é erro do teste.
   */
  const cartOnServer = (cart: Cart) =>
    server.mockImplementation(async (action) => {
      if (action === 'refresh') return { ...cart }
      throw new Error(`pedido inesperado: ${action}`)
    })
  /** As referências que este navegador marcou como já tratadas. */
  const MARK = 'checkout_forgotten_carts'
  const marked = (): unknown => JSON.parse(localStorage.getItem(MARK)!)
  const savedKeys = () => [localStorage.getItem('cart'), localStorage.getItem('cart_secret')]
  /** O que a tela pediu ao servidor do carrinho. */
  const cartRequests = () => server.mock.calls.map(([action]) => action)
  /** A Confirmação aberta neste endereço (o caminho dela, com o que vier depois). */
  const openAt = (suffix = '') => {
    const { href, pathname, search, hash } = new URL(`http://localhost:3000${PATH}${suffix}`)
    vi.stubGlobal('location', { href, pathname, search, hash, replace })
  }

  beforeEach(() => {
    replace = vi.fn<(url: string) => void>()
    openAt()
    cartOnServer(BOUGHT)
    sessionStorage.setItem('checkout', CHECKOUT)
    saveGuestCart()
  })

  // A página "saiu": a guarda da saída (uma vez) de um teste não sobra para o próximo.
  afterEach(() => void window.dispatchEvent(new Event('pagehide')))

  test.each(['devolvido', 'cancelado'] as const)(
    'pedido %s → o carrinho comprado sai como no pago, e a página recarrega 1 vez',
    async (estado) => {
      answer({ estado, pedido: 'K7P-2Q9M' })
      await renderWithState()
      expect(savedKeys()).toEqual([null, null])
      expect(sessionStorage.getItem('checkout')).toBeNull()
      expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
      expect(cartRequests()).toEqual(['refresh'])
    },
  )

  test('pago → o carrinho é lido de novo (1 vez) e, comprado, as 2 chaves saem, o estado do checkout é limpo e a página recarrega 1 vez; nada é gravado no servidor', async () => {
    answer(PAGO)
    await renderWithState()
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(sessionStorage.getItem('checkout')).toBeNull()
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith(PATH)
    // Só a leitura: nenhum `clear`, nenhuma escrita.
    expect(cartRequests()).toEqual(['refresh'])
    // O pedido só aparece na carga nova: aqui, nem o título nem o "Ver meu pedido" (um clique
    // nele seria engolido pela recarga, visto no `test:sandbox` em 17/12/2026).
    expect(title().textContent).toBe('Pedido')
    expect(screen.queryByRole('link', { name: 'Ver meu pedido' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
  })

  test('pago com a leitura do carrinho no ar → o pedido espera a leitura (esqueleto, sem "Atualizar"); comprado, a página recarrega sem mostrá-lo', async () => {
    let respond: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (respond = resolve)))
    answer(PAGO)
    await renderWithState()
    expect(title().textContent).toBe('Pedido')
    expect(screen.queryByRole('link', { name: 'Ver meu pedido' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    await act(async () => respond({ ...BOUGHT }))
    await settle()
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
    expect(title().textContent).toBe('Pedido')
  })

  // Na rede lenta, a cliente sai pelo "Continuar comprando" (ou pelo logo, ou por "Voltar à
  // loja") enquanto a tela ainda lê o carrinho: a recarga da limpeza não pode vencer o clique e
  // trazê-la de volta à Confirmação. Ela abre a página pedida.
  test.each([
    ['"Continuar comprando"', openCatalogFresh, '/shop'],
    ['o logo', openShopFresh, '/'],
  ])(
    'a cliente sai por %s com a leitura do carrinho no ar → as chaves saem, e a carga nova é a da página que ela pediu',
    async (_, open, destination) => {
      const assign = vi.fn<(url: string) => void>()
      const { href, pathname, search, hash } = new URL(`http://localhost:3000${PATH}`)
      vi.stubGlobal('location', { href, pathname, search, hash, replace, assign })
      let respond: (cart: Cart) => void = () => {}
      server.mockImplementation(() => new Promise<Cart>((resolve) => (respond = resolve)))
      answer(PAGO)
      await renderWithState()
      act(() =>
        open({
          preventDefault: () => {},
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          altKey: false,
        }),
      )
      expect(assign).toHaveBeenCalledExactlyOnceWith(destination)
      await act(async () => respond({ ...BOUGHT }))
      await settle()
      expect(savedKeys()).toEqual([null, null])
      // Numa entrada nova do histórico, como o clique: o "Voltar" traz a Confirmação.
      expect(assign.mock.calls).toEqual([[destination], [destination]])
      expect(replace).not.toHaveBeenCalled()
    },
  )

  // A cliente parou a carga que o clique pediu (o navegador avisa pelo `navigateerror`) e ficou
  // na Confirmação: o pago que chega depois mostra a Confirmação, não a página que ela desistiu
  // de abrir.
  test('a cliente parou a carga do clique e ficou → a recarga da limpeza volta a ser a da Confirmação', async () => {
    const assign = vi.fn<(url: string) => void>()
    const { href, pathname, search, hash } = new URL(`http://localhost:3000${PATH}`)
    vi.stubGlobal('location', { href, pathname, search, hash, replace, assign })
    const navigation = new EventTarget()
    vi.stubGlobal('navigation', navigation)
    openCatalogFresh({
      preventDefault: () => {},
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    })
    navigation.dispatchEvent(new Event('navigateerror'))
    answer(PAGO)
    await renderWithState()
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
  })

  // O 2º clique corta a carga do 1º, e o navegador avisa o corte pelo mesmo `navigateerror`, já
  // dentro do `location.assign` (visto no Chromium): ela continua saindo, agora pelo 2º.
  test('dois cliques na rede lenta (o 2º corta a carga do 1º) → a recarga da limpeza é a do 2º', async () => {
    const navigation = new EventTarget()
    vi.stubGlobal('navigation', navigation)
    const assign = vi.fn<(url: string) => void>(() => {
      if (assign.mock.calls.length === 2) navigation.dispatchEvent(new Event('navigateerror'))
    })
    const { href, pathname, search, hash } = new URL(`http://localhost:3000${PATH}`)
    vi.stubGlobal('location', { href, pathname, search, hash, replace, assign })
    const click = {
      preventDefault: () => {},
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    }
    openCatalogFresh(click)
    openShopFresh(click)
    answer(PAGO)
    await renderWithState()
    expect(assign).toHaveBeenLastCalledWith('/')
    expect(replace).not.toHaveBeenCalled()
  })

  test('a página saiu e voltou do histórico (a mesma, guardada pelo navegador) → a recarga da limpeza volta a valer', async () => {
    const assign = vi.fn<(url: string) => void>()
    const { href, pathname, search, hash } = new URL(`http://localhost:3000${PATH}`)
    vi.stubGlobal('location', { href, pathname, search, hash, replace, assign })
    openCatalogFresh({
      preventDefault: () => {},
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    })
    window.dispatchEvent(new Event('pagehide'))
    answer(PAGO)
    await renderWithState()
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
  })

  test('o Pix à vista na Confirmação e o pago chega com a leitura do carrinho no ar → o QR sai na hora; o título segue até a recarga', async () => {
    let respond: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (respond = resolve)))
    answer({
      estado: 'aguardando',
      pix: {
        qrCode: '00020126580014br.gov.bcb.pix0136teste',
        qrCodeBase64: 'iVBORw0KGgo=',
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        totalCents: 11_850,
      },
    })
    await renderWithState()
    expect(screen.queryByRole('img', { name: /QR Code do Pix/ })).not.toBeNull()
    act(() => screen.getByRole('button', { name: 'Copiar código' }).focus())
    answer(PAGO)
    await advance(5_000)
    // Pago: o código que já foi pago não fica à vista para pagar de novo; o foco que estava
    // nele vai ao título, e nada é anunciado (o pedido vem na carga nova).
    expect(screen.queryByRole('img', { name: /QR Code do Pix/ })).toBeNull()
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(document.activeElement).toBe(title())
    expect(notice()).not.toBe('Este código Pix venceu.')
    await act(async () => respond({ ...BOUGHT }))
    await settle()
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
  })

  test('a recarga não sai em 10 s (a leitura do carrinho não responde) → o pedido aparece', async () => {
    server.mockImplementation(() => new Promise(() => {}))
    answer(PAGO)
    await renderWithState()
    await advance(9_999)
    expect(title().textContent).toBe('Pedido')
    await advance(1)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(link('Ver meu pedido').getAttribute('href')).toBe('/orders/K7P-2Q9M')
    expect(replace).not.toHaveBeenCalled()
  })

  test('o carrinho em memória já veio comprado (a carga nova, depois do pagamento) → sai sem ler de novo', async () => {
    answer(PAGO)
    await renderWithState(REF, BOUGHT)
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).toHaveBeenCalledTimes(1)
    expect(cartRequests()).toEqual([])
    expect(title().textContent).toBe('Pedido')
  })

  test('o carrinho salvo chega depois do pago (a carga nova da Confirmação) → é lido de novo e sai', async () => {
    let arrive: (cart: Cart) => void = () => {}
    server.mockImplementation((action) =>
      action === 'restore'
        ? new Promise<Cart>((resolve) => (arrive = resolve))
        : Promise.resolve(BOUGHT),
    )
    answer(PAGO)
    await renderWithState(REF, null)
    // O carrinho salvo ainda chegando pode ser o comprado: o pedido espera por ele.
    expect(title().textContent).toBe('Pedido')
    expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(replace).not.toHaveBeenCalled()

    await act(async () => arrive(CART))
    await settle()
    expect(cartRequests()).toEqual(['restore', 'refresh'])
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).toHaveBeenCalledTimes(1)
    expect(title().textContent).toBe('Pedido')
  })

  // O plugin apaga as chaves quando não consegue restaurar o carrinho, e a tela não é avisada.
  test('o carrinho salvo não pôde ser restaurado (as chaves saíram) → o pedido aparece em 1 s', async () => {
    server.mockImplementation(() => new Promise(() => {}))
    answer(PAGO)
    await renderWithState(REF, null)
    expect(title().textContent).toBe('Pedido')
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    await advance(1_000)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(replace).not.toHaveBeenCalled()
  })

  // No `next dev`, o StrictMode faz o plugin apagar a chave ao montar; ela volta com o carrinho.
  test('no dev, a chave do 1º desenho some (StrictMode) e o carrinho comprado chega depois → o pedido espera e a página recarrega', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    let arrive: (cart: Cart) => void = () => {}
    server.mockImplementation((action) =>
      action === 'restore'
        ? new Promise<Cart>((resolve) => (arrive = resolve))
        : Promise.resolve({ ...BOUGHT }),
    )
    answer(PAGO)
    await renderWithState(REF, null)
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    await advance(1_000)
    expect(title().textContent).toBe('Pedido')
    saveGuestCart()
    await act(async () => arrive({ ...BOUGHT }))
    await settle()
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
    expect(title().textContent).toBe('Pedido')
  })

  test('o carrinho salvo nunca chega → o pedido aparece em 10 s, sem recarga', async () => {
    server.mockImplementation(() => new Promise(() => {}))
    answer(PAGO)
    await renderWithState(REF, null)
    expect(title().textContent).toBe('Pedido')
    await advance(10_000)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(replace).not.toHaveBeenCalled()
  })

  // Com `#` no endereço, `location.replace` do mesmo endereço só rola até a âncora.
  test.each([
    ['#conteudo', PATH],
    ['?origem=pix#conteudo', `${PATH}?origem=pix`],
  ])('endereço terminado em "%s" → recarrega sem a âncora', async (suffix, reloaded) => {
    openAt(suffix)
    answer(PAGO)
    await renderWithState()
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith(reloaded)
  })

  // `em_analise` ainda pode terminar em recusa: o cliente voltaria ao Pagamento sem carrinho.
  test.each<[string, CheckoutStatus | number]>([
    ['aguardando', { estado: 'aguardando' }],
    ['em_analise', { estado: 'em_analise' }],
    ['recusado', { estado: 'recusado' }],
    ['expirado', { estado: 'expirado' }],
    ['cancelado', { estado: 'cancelado' }],
    ['devolvido', { estado: 'devolvido' }],
    ['referência inválida', 404],
  ])('%s → o carrinho e o estado ficam; sem recarga nem leitura do carrinho', async (_, value) => {
    answer(value)
    await renderWithState()
    await advance(5_000)
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
    expect(replace).not.toHaveBeenCalled()
    expect(cartRequests()).toEqual([])
  })

  // Depois da recarga não há carrinho no navegador nem estado do checkout (saíram antes dela).
  test('depois da recarga (sem carrinho no navegador), o pago não recarrega de novo', async () => {
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    sessionStorage.removeItem('checkout')
    answer(PAGO)
    await renderWithState(REF, null)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(checkoutEmail()).toBe('')
    expect(replace).not.toHaveBeenCalled()
    expect(cartRequests()).toEqual([])
  })

  // A compra já tratada neste navegador e o comprado de volta na memória (outra aba o tinha):
  // nada sai nem recarrega, e o pedido não fica esperando uma recarga que não vem.
  test('a compra já marcada e o carrinho comprado na memória → o pedido aparece na hora, sem recarga', async () => {
    localStorage.setItem(MARK, JSON.stringify([purchaseMark(REF)]))
    answer(PAGO)
    await renderWithState(REF, BOUGHT)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(replace).not.toHaveBeenCalled()
    expect(checkoutEmail()).toBe(EMAIL)
  })

  // O "Voltar ao pagamento" do `sem_cobranca` não vale mais quando o pago chega.
  test('pagamento não concluído e depois pago → "Confirmando seu pagamento…" (com o foco) e sem botões enquanto o pedido espera a recarga', async () => {
    let respond: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (respond = resolve)))
    answer({ estado: 'sem_cobranca' })
    await renderWithState()
    act(() => link('Voltar ao pagamento').focus())
    answer(PAGO)
    await advance(5_000)
    // "Não encontramos cobrança" já não vale: a tela confirma, e o título novo leva o foco
    // (o que estava no botão que saiu nunca fica no `body`).
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(screen.queryByRole('link')).toBeNull()
    expect(document.activeElement).toBe(title())
    await act(async () => respond({ ...BOUGHT }))
    await settle()
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
  })

  test('em análise e depois pago na mesma página → o carrinho fica na análise e sai, uma vez, no pago (a tela confirma até a recarga)', async () => {
    answer({ estado: 'em_analise' })
    await renderWithState()
    await advance(5_000)
    expect(title().textContent).toBe('Pagamento em análise')
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(replace).not.toHaveBeenCalled()
    answer(PAGO)
    await advance(5_000)
    // A análise já não vale: "Confirmando" até a recarga, e o pedido só na carga nova.
    expect(title().textContent).toBe('Confirmando seu pagamento…')
    expect(screen.queryByRole('link', { name: 'Ver meu pedido' })).toBeNull()
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).toHaveBeenCalledTimes(1)
  })

  test('a mesma Confirmação reaberta com um carrinho novo (voltar, o link de novo ou F5) → o carrinho novo e o estado ficam; sem recarga', async () => {
    answer(PAGO)
    await renderWithState()
    expect(replace).toHaveBeenCalledTimes(1)
    leaveAndShopAgain()
    cartOnServer(OTHER)
    await renderWithState(REF, OTHER)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(savedKeys()).toEqual(['43', 'segredo-novo'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
    expect(replace).toHaveBeenCalledTimes(1)
    // Nem ao sair: nenhuma guarda da saída ficou para apagar o carrinho novo.
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['43', 'segredo-novo'])
  })

  // Expectativa trocada por decisão do dono (02/12/2026): antes, uma referência paga ainda
  // não marcada neste navegador apagava o carrinho dele, qualquer que fosse.
  test('referência paga de outro carrinho (o link da Confirmação aberto noutro aparelho) → o carrinho do navegador, que não foi comprado, e o estado ficam; sem recarga', async () => {
    saveGuestCart('43', 'segredo-de-outro-aparelho')
    cartOnServer(OTHER)
    answer(PAGO)
    await renderWithState(REF, OTHER)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    // A tela conferiu no servidor, uma vez só (nem a cada desenho, nem de tempo em tempo), e
    // o carrinho de lá não é o comprado.
    await advance(30_000)
    expect(cartRequests()).toEqual(['refresh'])
    expect(savedKeys()).toEqual(['43', 'segredo-de-outro-aparelho'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(sessionStorage.getItem('checkout')).toBe(CHECKOUT)
    expect(replace).not.toHaveBeenCalled()
    expect(localStorage.getItem(MARK)).toBeNull()
    // Nem ao sair: nenhuma guarda da saída ficou para apagar o carrinho.
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['43', 'segredo-de-outro-aparelho'])
  })

  // Sem saber se é o comprado, o carrinho fica: o vigia da loja o tira depois, quando o ler
  // comprado (`PurchasedCartWatch`).
  test('a leitura do carrinho falha → o carrinho e o estado ficam; sem recarga', async () => {
    server.mockRejectedValue(new Error('Failed to fetch cart'))
    answer(PAGO)
    await renderWithState()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(cartRequests()).toEqual(['refresh'])
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(checkoutEmail()).toBe(EMAIL)
    expect(replace).not.toHaveBeenCalled()
  })

  // O pedido já entrou na tela com a 1ª falha: a recarga engoliria um clique nele.
  test('a leitura do carrinho falha e a seguinte responde comprado (5 s depois) → o carrinho sai sem recarga; o pedido fica, e "Voltar à loja" abre numa carga nova', async () => {
    server.mockRejectedValueOnce(new Error('Failed to fetch cart'))
    answer(PAGO)
    await renderWithState()
    expect(cartRequests()).toEqual(['refresh'])
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    await advance(4_999)
    expect(cartRequests()).toEqual(['refresh'])
    await advance(1)
    expect(cartRequests()).toEqual(['refresh', 'refresh'])
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(marked()).toEqual([purchaseMark(REF)])
    expect(replace).not.toHaveBeenCalled()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    // O plugin regrava as chaves (outra leitura): elas saem de novo quando a página sai.
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    act(() => void link('Voltar à loja').dispatchEvent(click))
    expect(click.defaultPrevented).toBe(true)
    expect(assign).toHaveBeenCalledExactlyOnceWith('/')
  })

  // A recarga pedida perto do prazo: a página nova ainda a caminho na rede lenta.
  test('a leitura responde comprado aos 8 s e a recarga não sai → o pedido espera a recarga até 30 s depois dela', async () => {
    let respond: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (respond = resolve)))
    answer(PAGO)
    await renderWithState()
    await advance(8_000)
    await act(async () => respond({ ...BOUGHT }))
    await settle()
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
    await advance(2_000)
    expect(title().textContent).toBe('Pedido')
    await advance(27_999)
    expect(title().textContent).toBe('Pedido')
    await advance(1)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(replace).toHaveBeenCalledTimes(1)
  })

  // A leitura (rede lenta) passa dos 10 s: o pedido já entrou na tela.
  test('a leitura do carrinho responde comprado depois dos 10 s → o carrinho sai sem recarga', async () => {
    let respond: (cart: Cart) => void = () => {}
    server.mockImplementation(() => new Promise<Cart>((resolve) => (respond = resolve)))
    answer(PAGO)
    await renderWithState()
    await advance(10_000)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    await act(async () => respond({ ...BOUGHT }))
    await settle()
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).not.toHaveBeenCalled()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
  })

  test('a leitura do carrinho falha sempre → 3 tentativas e para; o carrinho fica', async () => {
    server.mockRejectedValue(new Error('Failed to fetch cart'))
    answer(PAGO)
    await renderWithState()
    // Um passo por tentativa: o `act` só aplica o estado novo quando o passo acaba.
    for (let step = 0; step < 6; step += 1) await advance(5_000)
    expect(cartRequests()).toEqual(['refresh', 'refresh', 'refresh'])
    expect(savedKeys()).toEqual(['1', 'segredo-do-convidado'])
    expect(replace).not.toHaveBeenCalled()
  })

  // Sem resposta nas 3 leituras, o carrinho comprado segue na memória como não comprado:
  // pelo roteador, a loja mostraria os itens já pagos. Numa carga nova, o carrinho é lido do
  // servidor e o vigia da loja o tira.
  test('as 3 leituras falharam → "Voltar à loja" abre a loja numa carga nova', async () => {
    server.mockRejectedValue(new Error('Failed to fetch cart'))
    answer(PAGO)
    await renderWithState()
    for (let step = 0; step < 6; step += 1) await advance(5_000)
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    act(() => void link('Voltar à loja').dispatchEvent(click))
    expect(click.defaultPrevented).toBe(true)
    expect(assign).toHaveBeenCalledExactlyOnceWith('/')
  })

  test('a 1ª leitura falhou e a tela ainda vai tentar de novo → "Voltar à loja" já abre a loja numa carga nova', async () => {
    server.mockRejectedValue(new Error('Failed to fetch cart'))
    answer(PAGO)
    await renderWithState()
    expect(cartRequests()).toEqual(['refresh'])
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    act(() => void link('Voltar à loja').dispatchEvent(click))
    expect(click.defaultPrevented).toBe(true)
    expect(assign).toHaveBeenCalledExactlyOnceWith('/')
  })

  test('a leitura do carrinho ainda no ar quando o pedido aparece (10 s) → "Voltar à loja" abre a loja numa carga nova', async () => {
    server.mockImplementation(() => new Promise(() => {}))
    answer(PAGO)
    await renderWithState()
    await advance(10_000)
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    act(() => {
      link('Voltar à loja').dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      )
    })
    expect(assign).toHaveBeenCalledExactlyOnceWith('/')
  })

  test('sem carrinho no navegador → o pedido aparece na hora e "Voltar à loja" segue pelo roteador', async () => {
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    answer(PAGO)
    await renderWithState(REF, null)
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(cartRequests()).toEqual([])
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    act(() => {
      link('Voltar à loja').dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      )
    })
    expect(assign).not.toHaveBeenCalled()
  })

  test('o carrinho foi lido (não é o comprado) → "Voltar à loja" segue pelo roteador', async () => {
    cartOnServer(OTHER)
    answer(PAGO)
    await renderWithState(REF, OTHER)
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    act(() => {
      link('Voltar à loja').dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      )
    })
    expect(assign).not.toHaveBeenCalled()
  })

  test('a tela sai com a leitura do carrinho no ar e ela falha depois → nenhuma tentativa nova', async () => {
    let fail!: (error: Error) => void
    server.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)))
    answer(PAGO)
    await renderWithState()
    expect(cartRequests()).toEqual(['refresh'])
    cleanup()
    const timers = vi.getTimerCount()
    await act(async () => fail(new Error('Failed to fetch cart')))
    // Nenhum relógio agendado para a tentativa seguinte.
    expect(vi.getTimerCount()).toBe(timers)
    await advance(60_000)
    expect(cartRequests()).toEqual(['refresh'])
  })

  test('a leitura responde um carrinho não comprado (o link aberto noutro aparelho) → não lê de novo', async () => {
    cartOnServer(OTHER)
    answer(PAGO)
    await renderWithState(REF, OTHER)
    await advance(60_000)
    expect(cartRequests()).toEqual(['refresh'])
  })

  test('a referência é marcada antes de as chaves saírem', async () => {
    const order: string[] = []
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', {
      ...storage,
      setItem: (key: string, value: string) => {
        order.push(`set ${key}`)
        storage.setItem(key, value)
      },
      removeItem: (key: string) => {
        order.push(`remove ${key}`)
        storage.removeItem(key)
      },
    })
    saveGuestCart()
    order.length = 0
    forgetPurchasedCart(REF, BOUGHT.id, () => order.push('clear'))
    expect(order).toEqual([`set ${MARK}`, 'remove cart', 'remove cart_secret', 'clear'])
    expect(marked()).toEqual([purchaseMark(REF)])
  })

  // A referência é a chave da Confirmação e do estado da compra: não fica guardada inteira
  // no navegador (um computador dividido), só uma marca curta que não leva de volta a ela.
  test('a marca não guarda a referência: só um resumo curto dela', () => {
    forgetPurchasedCart(REF, BOUGHT.id, () => {})
    const saved = localStorage.getItem(MARK)!
    expect(saved).not.toContain(REF)
    for (const part of REF.split('-')) expect(saved).not.toContain(part)
    expect(purchaseMark(REF)).toMatch(/^[0-9a-z]{6,13}$/)
    expect(purchaseMark(REF)).toBe(purchaseMark(REF))
    expect(purchaseMark(REF)).not.toBe(purchaseMark(REF.replace(/0$/, '1')))
  })

  // Navegadores que usaram a versão anterior têm a referência inteira guardada.
  test('referência inteira deixada pela versão anterior → sai da marca na compra seguinte', () => {
    localStorage.setItem(MARK, JSON.stringify([REF, 'outra-referencia-antiga', 42, null]))
    forgetPurchasedCart('referencia-nova', BOUGHT.id, () => {})
    expect(marked()).toEqual([purchaseMark('referencia-nova')])
    expect(localStorage.getItem(MARK)).not.toContain(REF)
  })

  test('a marca guarda as últimas 50 compras', () => {
    const refs = Array.from({ length: 52 }, (_, index) => `referencia-${index}`)
    const clear = vi.fn<() => void>()
    for (const ref of refs) forgetPurchasedCart(ref, BOUGHT.id, clear)
    expect(clear).toHaveBeenCalledTimes(52)
    expect(marked()).toEqual(refs.slice(-50).map(purchaseMark))
    // As 50 últimas seguem marcadas (nada acontece); as 2 mais antigas, não.
    for (const ref of refs.slice(-50)) forgetPurchasedCart(ref, BOUGHT.id, clear)
    expect(clear).toHaveBeenCalledTimes(52)
    forgetPurchasedCart(refs[0]!, BOUGHT.id, clear)
    expect(clear).toHaveBeenCalledTimes(53)
    expect(marked()).toHaveLength(50)
  })

  test.each(['não é JSON', '{"de":"outro formato"}'])(
    'marca ilegível (%s) → vale como nenhuma: o carrinho comprado sai e a marca é regravada',
    async (saved) => {
      localStorage.setItem(MARK, saved)
      answer(PAGO)
      await renderWithState()
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledTimes(1)
      expect(marked()).toEqual([purchaseMark(REF)])
    },
  )

  // P-1149: o carrinho comprado da conta sai da memória também. Na carga nova o plugin abre o
  // carrinho aberto mais novo da conta (o da sobra) ou nenhum: o cart da conta lista só os
  // abertos (D-0049), e o cabeçalho e o /carrinho não mostram mais o comprado.
  test('cliente logado (o carrinho da conta, sem segredo): a chave e o estado saem, e a página recarrega 1 vez', async () => {
    localStorage.removeItem('cart_secret')
    answer(PAGO)
    await renderWithState()
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
    expect(cartRequests()).toEqual(['refresh'])
  })

  /**
   * O vigia do carrinho comprado vale para a loja inteira (`PurchasedCartWatch`, decisão do
   * dono de 03/12/2026) e fica acima desta tela. Aqui ele não age: quem tira o carrinho é a
   * Confirmação, que recarrega a si mesma e mostra o pedido na carga nova. Se agisse, o cliente
   * que acabou de pagar iria ao `/carrinho` com "Este carrinho já foi comprado." sem ver o
   * número do pedido.
   */
  test.each<[string, Cart]>([
    ['o carrinho em memória já veio comprado', BOUGHT],
    ['o carrinho é lido de novo no pago e chega comprado', CART],
  ])(
    'com o vigia da loja acima (%s) → só a Confirmação recarrega, uma vez, e o pedido fica para a carga nova; o /carrinho não abre e nenhum aviso é marcado',
    async (_case, cart) => {
      nav.pathname = PATH
      answer(PAGO)
      render(
        <FakeEcommerceProvider initial={cart}>
          <PurchasedCartWatch>
            <CheckoutStateProvider>
              <ConfirmationView reference={REF} />
            </CheckoutStateProvider>
          </PurchasedCartWatch>
        </FakeEcommerceProvider>,
      )
      await settle()
      expect(title().textContent).toBe('Pedido')
      expect(savedKeys()).toEqual([null, null])
      expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
      expect(sessionStorage.getItem('cart_purchased_notice')).toBeNull()
    },
  )

  /**
   * O Important da revisão da correção 1: as chaves do navegador já eram de um carrinho novo,
   * montado noutra aba, e a aba com o comprado na memória as apagava. Elas só saem quando a
   * chave `cart` é a do carrinho comprado.
   */
  test('a chave já é de outro carrinho (montado noutra aba) → nada sai, nem ao sair; o estado do checkout é limpo e a página recarrega', async () => {
    saveGuestCart('43', 'segredo-novo')
    answer(PAGO)
    await renderWithState(REF, BOUGHT)
    expect(savedKeys()).toEqual(['43', 'segredo-novo'])
    expect(checkoutEmail()).toBe('')
    // A carga nova mostra o carrinho atual.
    expect(replace).toHaveBeenCalledExactlyOnceWith(PATH)
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['43', 'segredo-novo'])
  })

  test('outra aba monta um carrinho novo entre a saída das chaves e a saída da página → o novo fica', async () => {
    answer(PAGO)
    await renderWithState()
    expect(savedKeys()).toEqual([null, null])
    saveGuestCart('43', 'segredo-novo')
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual(['43', 'segredo-novo'])
  })

  test('o plugin regrava as chaves antes de a página sair (leitura do carrinho que chega depois) → elas saem ao sair', async () => {
    answer(PAGO)
    await renderWithState()
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })

  test('as chaves sumiram entre o 1º desenho e o pago (StrictMode do dev) → recarrega mesmo assim', async () => {
    let release = (_: CheckoutStatusResult) => {}
    status.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
    await renderWithState()
    // O plugin apaga as chaves ao montar (no dev) e as regrava quando a leitura do carrinho volta.
    localStorage.removeItem('cart')
    localStorage.removeItem('cart_secret')
    // Nesse instante a chave não existe: não é "outro carrinho", é o comprado.
    await act(async () => release(ok(PAGO)))
    await settle()
    expect(replace).toHaveBeenCalledTimes(1)
    // O plugin regrava as chaves do comprado logo depois: elas saem quando a página sai.
    saveGuestCart()
    window.dispatchEvent(new Event('pagehide'))
    expect(savedKeys()).toEqual([null, null])
  })

  // Sem a marca, a Confirmação recarregada tiraria o carrinho de novo, sem fim.
  test('a marca não grava (localStorage cheio) → as chaves saem e o estado é limpo, sem recarga', async () => {
    const storage = localStorage
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.getItem(key),
      removeItem: (key: string) => storage.removeItem(key),
      setItem: (key: string, value: string) => {
        if (key === MARK) throw new DOMException('cheio', 'QuotaExceededError')
        storage.setItem(key, value)
      },
    })
    localStorage.removeItem('cart_secret')
    answer(PAGO)
    await renderWithState()
    expect(savedKeys()).toEqual([null, null])
    expect(checkoutEmail()).toBe('')
    expect(replace).not.toHaveBeenCalled()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
  })

  test('localStorage que lança erro → a tela segue, o estado é limpo e não recarrega', async () => {
    const blocked = () => {
      throw new DOMException('bloqueado', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    answer(PAGO)
    await renderWithState()
    expect(title().textContent).toBe('Pedido K7P-2Q9M confirmado')
    expect(checkoutEmail()).toBe('')
    expect(replace).not.toHaveBeenCalled()
  })
})
