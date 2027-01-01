import { expect, test, type Page } from '@playwright/test'
import { getPayload } from 'payload'

import { WITHDRAWAL_MESSAGES } from '@/lib/order/withdrawalMessages'
import { PAYMENT_ISSUES, STOCK_ISSUE } from '@/lib/orderIssue'
import config from '@/payload.config'

import { seedCatalogFixtures } from '../helpers/catalogFixtures'
import { storedCheckoutData } from '../helpers/checkoutData'
import { base, expectNoAxeViolations, newCustomer } from '../helpers/checkoutE2e'
import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { createPaidOrder } from '../helpers/paidOrder'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Meus pedidos, a tela do pedido e a desistência (parte 5 do checkout, passos 7 a 9), no navegador: a lista da
 * conta, o pedido pelo código, o 404 do pedido de outra conta, a volta do login, o menu da conta
 * no celular e a impressão sem a moldura da loja. Os pedidos nascem pela API local, como a
 * liquidação os grava (o retrato, a entrega, o frete e a tentativa paga). Dados fictícios.
 */
const startedAt = new Date()

// A 1ª tentativa que falha guarda a gravação: a repetição de um teste instável passa, e a falha
// some sem prova (P-2455). Por arquivo, como no checkout.e2e.spec.ts. No topo: a gravação vale
// para o processo inteiro.
test.use({ trace: 'retain-on-first-failure' })

type Account = { email: string; password: string; id: number }

async function customerWithOrders(
  count: number,
  extra: Omit<Parameters<typeof createPaidOrder>[1], 'customer' | 'product' | 'seq'> = {},
): Promise<{ account: Account; codes: string[] }> {
  const payload = await getPayload({ config })
  const { email, password } = await newCustomer()
  const {
    docs: [user],
  } = await payload.find({ collection: 'users', where: { email: { equals: email } }, limit: 1 })
  // Um item com a página do produto no ar: o nome dele é link (P-1310).
  if (count > 0) await seedCatalogFixtures(payload)
  const {
    docs: [product],
  } = await payload.find({
    collection: 'products',
    where: { slug: { equals: 'e2e-catalogo-01' } },
    depth: 0,
    limit: 1,
  })
  if (count > 0 && !product) throw new Error('Produto e2e-catalogo-01 fora do catálogo do e2e')
  const codes: string[] = []
  for (let i = 0; i < count; i++) {
    codes.unshift(
      await createPaidOrder(payload, {
        ...extra,
        customer: user!.id,
        product: product?.id,
        seq: i,
      }),
    )
  }
  return { account: { email, password, id: user!.id }, codes }
}

async function signIn(page: Page, { email, password }: Account) {
  const response = await page.request.post(`${base}/api/users/login`, {
    data: { email, password },
  })
  expect(response.status()).toBe(200)
}

/** Em 320 px: axe, toque de 44 px e sem rolagem lateral. */
async function expectNarrowAccessible(page: Page) {
  await page.setViewportSize({ width: 320, height: 800 })
  await expectNoAxeViolations(page)
  expect(await smallTouchTargets(page)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
}

test.afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

test.describe('Meus pedidos', () => {
  test('a lista da conta, do mais novo, e o pedido pelo código; axe, toque e largura', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(2)
    await signIn(page, account)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${base}/orders`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Meus pedidos')
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
      codes.map((code) => `Pedido ${code}`),
    )
    // O que foi comprado, em cada cartão; o total com o rótulo para o leitor de tela.
    const cards = page.getByRole('main').getByRole('article')
    await expect(cards.first()).toContainText('Vela de sete dias')
    await expect(cards.first()).toContainText(/Total pago\s*R\$/)
    await expect(page).toHaveTitle(/^Meus pedidos \| /)
    await expectNoAxeViolations(page)
    await expectNarrowAccessible(page)

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('link', { name: `Ver pedido ${codes[0]}` }).click()
    await expect(page).toHaveURL(`${base}/orders/${codes[0]}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${codes[0]}`)
    // O título da aba lê o pedido (`generateMetadata`), e o Next o manda depois da tela (streaming
    // metadata): o axe só confere depois que ele chega.
    await expect(page).toHaveTitle(new RegExp(`^Pedido ${codes[0]} \\| `))
    const items = page.getByRole('region', { name: 'Itens' })
    await expect(items.getByRole('link', { name: 'Vela de sete dias' })).toHaveAttribute(
      'href',
      '/produto/e2e-catalogo-01',
    )
    await expect(items).toContainText('Cor: Branca')
    const summary = page.getByRole('region', { name: 'Resumo' })
    await expect(summary).toContainText('Desconto Pix')
    await expect(summary).toContainText('Pix')
    await expect(page.getByRole('region', { name: 'Entrega' })).toContainText('CEP 01310-100')
    // Nada do contato: nem CPF, nem telefone.
    await expect(page.getByRole('main')).not.toContainText(storedCheckoutData().contact.cpf)
    await expect(page.getByRole('main')).not.toContainText(storedCheckoutData().contact.phone)
    await expectNoAxeViolations(page)
    await expectNarrowAccessible(page)
  })

  test('pedido de outra conta: o mesmo 404 de um que não existe, dentro da conta', async ({
    page,
  }) => {
    const { codes } = await customerWithOrders(1)
    const { account } = await customerWithOrders(0)
    await signIn(page, account)
    await page.setViewportSize({ width: 1440, height: 900 })
    for (const code of [codes[0], 'ZZZ-ZZZZ']) {
      const response = await page.goto(`${base}/orders/${code}`)
      expect(response?.status()).toBe(404)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pedido não encontrado')
      // A aba diz "Meus pedidos", nunca o código que veio no endereço.
      await expect(page).toHaveTitle(/^Meus pedidos \| /)
      await expect(page.getByRole('navigation', { name: 'Minha conta' })).toBeVisible()
      await expect(page.getByRole('main').getByRole('link', { name: 'Meus pedidos' })).toHaveCount(
        2,
      )
    }
    await expectNoAxeViolations(page)
  })

  test('mais de 10 pedidos: a 2ª página diz qual é no título da aba', async ({ page }) => {
    test.setTimeout(90_000)
    const { account, codes } = await customerWithOrders(11)
    await signIn(page, account)
    await page.goto(`${base}/orders`)
    await expect(page.getByText('Página 1 de 2')).toBeVisible()
    await page
      .getByRole('navigation', { name: 'Paginação' })
      .getByRole('link', { name: '2' })
      .click()
    await expect(page).toHaveURL(`${base}/orders?pagina=2`)
    await expect(page).toHaveTitle(/^Meus pedidos – página 2 \| /)
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
      `Pedido ${codes[10]}`,
    ])
  })

  test('na tela do pedido: o menu diz "atual", só o aberto sublinhado, data e hora, e "Imprimir pedido"', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(1)
    await signIn(page, account)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${base}/orders/${codes[0]}`)
    const menu = page.getByRole('navigation', { name: 'Minha conta' })
    await expect(menu.getByRole('link', { name: 'Meus pedidos' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    const underline = (name: string) =>
      menu.getByRole('link', { name }).evaluate((link) => getComputedStyle(link).textDecorationLine)
    expect(await underline('Meus pedidos')).toBe('underline')
    expect(await underline('Minha conta')).toBe('none')
    await expect(page.getByText(/^Feito em \d{1,2} de \w+ de \d{4} às \d{2}:\d{2}$/)).toBeVisible()
    // O nome do produto parece link sem o mouse.
    const product = page.getByRole('region', { name: 'Itens' }).getByRole('link')
    expect(await product.evaluate((link) => getComputedStyle(link).textDecorationLine)).toBe(
      'underline',
    )
    await expect(page.getByRole('button', { name: 'Imprimir pedido' })).toBeVisible()
  })

  test('pedido sem estoque: a frase abaixo do selo; a Confirmação diz "Recebemos seu pagamento", com o nome de quem comprou', async ({
    page,
  }) => {
    const payload = await getPayload({ config })
    const { email, password } = await newCustomer()
    const {
      docs: [user],
    } = await payload.find({ collection: 'users', where: { email: { equals: email } }, limit: 1 })
    const reference = crypto.randomUUID()
    const code = await createPaidOrder(payload, {
      customer: user!.id,
      reference,
      stockIssue: STOCK_ISSUE,
      noRecipient: true,
    })
    await signIn(page, { email, password, id: user!.id })
    await page.goto(`${base}/orders/${code}`)
    await expect(page.getByText('Em análise pela loja', { exact: true })).toBeVisible()
    await expect(
      page.getByText('Estamos conferindo seu pedido e vamos falar com você.'),
    ).toBeVisible()
    // Sem "quem recebe": o nome de quem comprou.
    await expect(page.getByRole('region', { name: 'Entrega' })).toContainText('Para Maria da Silva')

    await page.goto(`${base}/checkout/confirmacao/${reference}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Recebemos seu pagamento', {
      timeout: 15_000,
    })
    const main = page.getByRole('main')
    await expect(main).toContainText('Entrega para Maria — São Paulo/SP')
    await expect(main).toContainText('Correios SEDEX')
    // O pedido com problema não promete a chegada.
    await expect(main).not.toContainText('chega até')
    await expect(main.getByRole('link', { name: 'Ver meu pedido' })).toHaveAttribute(
      'href',
      `/orders/${code}`,
    )
  })

  test('quem recebe é outra pessoa: o nome dela no pedido e na Confirmação; devolvido inteiro, a Confirmação leva ao pedido', async ({
    page,
  }) => {
    const payload = await getPayload({ config })
    const { email, password } = await newCustomer()
    const {
      docs: [user],
    } = await payload.find({ collection: 'users', where: { email: { equals: email } }, limit: 1 })
    const reference = crypto.randomUUID()
    const code = await createPaidOrder(payload, { customer: user!.id, reference })
    await signIn(page, { email, password, id: user!.id })
    await page.goto(`${base}/orders/${code}`)
    await expect(page.getByRole('region', { name: 'Entrega' })).toContainText('Para Ana Souza')

    await page.goto(`${base}/checkout/confirmacao/${reference}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${code} confirmado`, {
      timeout: 15_000,
    })
    await expect(page.getByRole('main')).toContainText('Entrega para Ana — São Paulo/SP')

    // O dono devolve o valor inteiro: o carrinho já foi comprado, então nada de pagar de novo.
    await payload.update({
      collection: 'orders',
      where: { code: { equals: code } },
      overrideAccess: true,
      data: { paymentIssue: 'estornado' },
    })
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagamento devolvido', {
      timeout: 15_000,
    })
    const main = page.getByRole('main')
    await expect(main).toContainText(
      'O valor inteiro foi devolvido. No cartão, pode demorar para aparecer na fatura.',
    )
    await expect(main.getByRole('link', { name: 'Voltar ao pagamento' })).toHaveCount(0)
    await expect(main.getByRole('link', { name: 'Voltar à loja' })).toBeVisible()
    await main.getByRole('link', { name: 'Ver meu pedido' }).click()
    await expect(page).toHaveURL(`${base}/orders/${code}`)
    await expect(page.getByText('Pagamento devolvido', { exact: true })).toBeVisible()
  })

  test('sem login: "Entrar", que volta à mesma página da lista', async ({ page }) => {
    await page.goto(`${base}/orders?pagina=2`)
    await expect(page).toHaveURL(`${base}/login?redirect=${encodeURIComponent('/orders?pagina=2')}`)
  })

  test('sem login: "Entrar", que volta ao pedido', async ({ page }) => {
    await page.goto(`${base}/orders/K7P-2Q9M`)
    await expect(page).toHaveURL(`${base}/login?redirect=${encodeURIComponent('/orders/K7P-2Q9M')}`)
  })

  test('no celular, o menu da conta leva aos pedidos', async ({ page }) => {
    const { account } = await customerWithOrders(1)
    await signIn(page, account)
    await page.setViewportSize({ width: 375, height: 800 })
    await page.goto(`${base}/account`)
    const menu = page.getByRole('navigation', { name: 'Minha conta' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('link', { name: 'Minha conta' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await menu.getByRole('link', { name: 'Meus pedidos' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Meus pedidos')
  })

  test('imprimir o pedido: só o pedido, sem a moldura da loja nem o menu da conta', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(1)
    await signIn(page, account)
    await page.goto(`${base}/orders/${codes[0]}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pedido ${codes[0]}`)
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('header').first()).toBeHidden()
    await expect(page.locator('footer').first()).toBeHidden()
    // `getByRole` ignora o que está escondido: aqui, pelo seletor, para provar que existe e some.
    const menus = page.locator('nav[aria-label="Minha conta"]')
    await expect(menus).toHaveCount(2)
    for (const nav of await menus.all()) await expect(nav).toBeHidden()
    const back = page.locator('#conteudo a[href="/orders"]')
    await expect(back).not.toHaveCount(0)
    for (const link of await back.all()) await expect(link).toBeHidden()
    await expect(page.getByRole('region', { name: 'Itens' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Resumo' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Imprimir pedido' })).toBeHidden()
    // No papel, quem vendeu: a linha legal do rodapé, que na tela não aparece.
    const legal = page.locator('[data-imprimir-pedido] [data-slot="legal-line"]')
    await expect(legal).toBeVisible()
    await expect(legal).toContainText(/© \d{4} /)
    await page.emulateMedia({ media: 'screen' })
    await expect(legal).toBeHidden()
  })

  test('desistir da compra: pergunta, motivo, confirmação com a hora, e a situação muda; axe, toque e largura', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(1)
    await signIn(page, account)
    await page.goto(`${base}/orders/${codes[0]}`)
    const section = page.getByRole('region', { name: 'Desistir da compra' })
    // Depois da desistência, o título da seção muda.
    const received = page.getByRole('region', { name: 'Desistência da compra' })
    await section.getByRole('button', { name: 'Desistir da compra' }).click()
    await expect(
      section.getByRole('heading', { name: 'Quer mesmo desistir deste pedido?' }),
    ).toBeFocused()
    await section.getByRole('radio', { name: 'Mudei de ideia' }).check()
    await expectNarrowAccessible(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await section.getByRole('button', { name: 'Confirmar desistência' }).click()
    const done = received.getByRole('status')
    await expect(done).toContainText(
      /Desistência recebida em \d{1,2} de [a-zç]+ de \d{4} às \d{2}:\d{2}\./,
    )
    await expect(done).toBeFocused()
    // A página lida de novo: a situação do pedido mudou, o foco ficou, e recarregar mostra a mesma
    // confirmação.
    await expect(page.getByText('Desistência recebida', { exact: true })).toBeVisible()
    await expect(done).toBeFocused()
    await page.reload()
    await expect(received.getByRole('status')).toContainText('Desistência recebida em')
    await expect(received.getByRole('button')).toHaveCount(0)
    await expectNarrowAccessible(page)
  })

  test('pedido em análise: o contato da loja no lugar do botão', async ({ page }) => {
    const { account, codes } = await customerWithOrders(1, { stockIssue: STOCK_ISSUE })
    await signIn(page, account)
    await page.goto(`${base}/orders/${codes[0]}`)
    const section = page.getByRole('region', { name: 'Desistir da compra' })
    await expect(section).toContainText('fale com a gente')
    await expect(section.getByRole('button')).toHaveCount(0)
    await expectNarrowAccessible(page)
  })

  // O pedido muda com a pergunta aberta. Contestado, a página lida de novo traz o contato; devolvido,
  // a seção ficaria vazia e sumiria: nos dois, a frase da recusa fica, com o foco nela.
  for (const [issue, badge, contact] of [
    [PAYMENT_ISSUES.chargedBack, 'Pagamento contestado', true],
    [PAYMENT_ISSUES.refunded, 'Pagamento devolvido', false],
  ] as const) {
    test(`a situação muda na hora de confirmar (${issue}): a recusa fica à vista, com o foco`, async ({
      page,
    }) => {
      const { account, codes } = await customerWithOrders(1)
      await signIn(page, account)
      await page.goto(`${base}/orders/${codes[0]}`)
      const section = page.getByRole('region', { name: 'Desistir da compra' })
      await section.getByRole('button', { name: 'Desistir da compra' }).click()
      const payload = await getPayload({ config })
      await payload.update({
        collection: 'orders',
        where: { code: { equals: codes[0] } },
        data: { paymentIssue: issue },
        overrideAccess: true,
      })
      await section.getByRole('button', { name: 'Confirmar desistência' }).click()
      await expect(page.getByText(badge, { exact: true })).toBeVisible()
      const notice = section.getByRole('status')
      await expect(notice).toHaveText(WITHDRAWAL_MESSAGES.refused)
      await expect(notice).toBeFocused()
      await expect(section.getByRole('button')).toHaveCount(0)
      await expect(section.getByText(/^Para desistir ou tirar dúvidas/)).toHaveCount(
        contact ? 1 : 0,
      )
      await expectNarrowAccessible(page)
    })
  }

  test('sessão vencida na hora de confirmar: vai a "Entrar", que volta a este pedido', async ({
    page,
  }) => {
    const { account, codes } = await customerWithOrders(1)
    await signIn(page, account)
    await page.goto(`${base}/orders/${codes[0]}`)
    const section = page.getByRole('region', { name: 'Desistir da compra' })
    await section.getByRole('button', { name: 'Desistir da compra' }).click()
    await page.context().clearCookies()
    await section.getByRole('button', { name: 'Confirmar desistência' }).click()
    await expect(page).toHaveURL(
      `${base}/login?redirect=${encodeURIComponent(`/orders/${codes[0]}`)}`,
    )
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Entrar')
  })
})
