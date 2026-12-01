import { expect, test, type Page, type Request } from '@playwright/test'

import {
  base,
  CART_READ,
  cartToDelivery,
  deleteCheckoutCatalog,
  entrega,
  expectDeliveryReady,
  expectNoAxeViolations,
  guideInCartPage,
  openDelivery,
  seedCheckoutCatalog,
} from '../helpers/checkoutE2e'
import { smallTouchTargets } from '../helpers/touch'

/**
 * Etapa 11, tarefa 9: moldura do checkout. Em `/checkout*` o cabeçalho, as
 * etapas e o rodapé são os do checkout (sem menu, busca nem mini-carrinho);
 * `/checkout` leva à Entrega.
 *
 * A Entrega só abre com um carrinho que pode ser comprado (a guarda leva o
 * carrinho vazio ao `/carrinho`; tarefa 13D). Cada teste põe o 13 na Pequena no
 * carrinho (contexto novo, carrinho de convidado) e chega à Entrega pelo
 * "Finalizar compra" do `/carrinho` ou pelo endereço (no dev, o StrictMode faz o
 * plugin apagar a chave do carrinho ao montar até a leitura dele voltar: a tela
 * espera o carrinho; tarefa 13D1B). O `beforeAll` grava o catálogo do e2e; o
 * `afterAll` apaga os carrinhos da rodada e o catálogo.
 */

const startedAt = new Date()

test.beforeAll(async ({ request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema: pode passar de 30 s.
  test.setTimeout(120_000)
  await seedCheckoutCatalog(request)
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  await deleteCheckoutCatalog(request, startedAt)
})

/** O `GET /api/users/me` do login da loja (`src/providers/Auth`), sem consulta. */
const LOGIN_READ = `${base}/api/users/me`

/**
 * A ordem da rede lenta, garantida: a leitura do carrinho salvo (`GET
 * /api/carts/<id>`) fica presa até a do login daquela navegação responder e a
 * página terminar de usar a resposta (ociosa: o login já está na tela). Cada
 * navegação tem o próprio marcador (o login de uma página anterior não conta).
 * Sem a resposta do login, o carrinho nunca chega: o teste falha no prazo, nunca
 * passa sem a corrida. `held()`: quantas leituras a navegação atual prendeu.
 */
async function holdCartReadsUntilLogin(page: Page) {
  const newNavigation = () => {
    let release = () => {}
    const loginUsed = new Promise<void>((resolve) => {
      release = resolve
    })
    return { loginUsed, release, held: 0 }
  }
  let navigation = newNavigation()
  /** De qual navegação é cada leitura do login. */
  const loginReads = new WeakMap<Request, ReturnType<typeof newNavigation>>()
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      navigation = newNavigation()
    } else if (request.url() === LOGIN_READ) {
      loginReads.set(request, navigation)
    }
  })
  page.on('response', async (response) => {
    const from = loginReads.get(response.request())
    if (!from) return
    await response.finished()
    // A página saiu no meio (outra navegação): o marcador dela já é outro.
    await page
      .evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => resolve())))
      .catch(() => {})
    from.release()
  })
  await page.route(CART_READ, async (route) => {
    if (route.request().method() === 'GET') {
      const from = navigation
      from.held += 1
      await from.loginUsed
    }
    await route.continue()
  })
  return { held: () => navigation.held }
}

/**
 * As ilustrações presas na tela dentro do `<main>` (a marca-d'água do checkout), com a
 * página rolada até o fim: se estão fora do leitor de tela e o que fica no canto de baixo
 * à direita delas (o que o clique acharia ali, por cima do rodapé).
 */
const watermarks = async (page: Page) => {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  return page.locator('main [data-slot="illustration"]').evaluateAll((drawings) =>
    drawings
      .filter((drawing) => getComputedStyle(drawing).position === 'fixed')
      .map((drawing) => {
        const box = drawing.getBoundingClientRect()
        const hit = document.elementFromPoint(
          Math.min(box.right, window.innerWidth) - 8,
          Math.min(box.bottom, window.innerHeight) - 8,
        )
        return {
          hidden: drawing.getAttribute('aria-hidden') === 'true',
          corner: !hit
            ? null
            : drawing.contains(hit)
              ? 'desenho'
              : hit.closest('footer')
                ? 'rodapé'
                : hit.tagName,
        }
      }),
  )
}

test.describe('moldura do checkout', () => {
  test("marca-d'água do heptagrama só no checkout, fora do leitor e sem clique", async ({
    page,
  }) => {
    await guideInCartPage(page)
    expect(await watermarks(page), '/carrinho').toEqual([])
    await cartToDelivery(page)
    expect(await watermarks(page)).toEqual([{ hidden: true, corner: 'rodapé' }])
  })

  test('/checkout redireciona para a Entrega', async ({ page }) => {
    await guideInCartPage(page)
    await page.goto(`${base}/checkout`)
    await expect(page).toHaveURL(entrega)
    await expect(page.getByRole('heading', { level: 1, name: 'Entrega' })).toBeAttached()
    await expect(page).toHaveTitle(/^Entrega — Finalizar compra/)
  })

  // Spec, "Telas" 11 e 14: abrir pelo endereço e o F5 mantêm a Entrega. A leitura do
  // carrinho salvo chega depois da do login (como numa rede lenta), em cada uma das 3
  // navegações: o carrinho ainda chegando não é carrinho vazio.
  test('abrir pelo endereço e recarregar mantêm a Entrega', async ({ page }) => {
    await guideInCartPage(page)
    const cartReads = await holdCartReadsUntilLogin(page)
    await page.goto(entrega)
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas ao abrir').toBeGreaterThan(0)
    await page.reload()
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas ao recarregar').toBeGreaterThan(0)
    await page.goto(`${base}/checkout`)
    await expectDeliveryReady(page)
    await expect(page).toHaveURL(entrega)
    expect(cartReads.held(), 'leituras do carrinho presas em /checkout').toBeGreaterThan(0)
  })

  test('em /checkout/entrega não há menu, busca nem mini-carrinho', async ({ page }) => {
    await openDelivery(page)
    const banner = page.getByRole('banner')
    await expect(banner).toHaveCount(1)
    await expect(banner.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveAttribute(
      'href',
      '/carrinho',
    )
    await expect(banner.getByText('Pagamento seguro pelo Mercado Pago')).toBeAttached()
    await expect(banner.getByRole('link', { name: 'Loja 7 Toco' })).toHaveAttribute('href', '/')

    await expect(page.getByRole('navigation', { name: 'Categorias' })).toHaveCount(0)
    await expect(page.getByText(/Busque por/)).toHaveCount(0)
    await expect(banner.getByRole('link', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(banner.getByRole('button', { name: /^Carrinho/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toHaveCount(0)

    // o que continua em toda rota: "Ir para o conteúdo" e o <main id="conteudo">
    await expect(page.getByRole('link', { name: 'Ir para o conteúdo' })).toHaveAttribute(
      'href',
      '#conteudo',
    )
    await expect(page.locator('main#conteudo')).toHaveCount(1)
  })

  test('a etapa atual tem aria-current', async ({ page }) => {
    await openDelivery(page)
    const steps = page.getByRole('navigation', { name: 'Etapas da compra' })
    await expect(steps.locator('[aria-current="step"]')).toHaveText(/Entrega/)
    await expect(steps.locator('[aria-current]')).toHaveCount(1)
    await expect(steps.getByRole('link', { name: /Carrinho/ })).toHaveAttribute('href', '/carrinho')
  })

  test('noindex', async ({ page }) => {
    await openDelivery(page)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    )
  })

  test('rodapé da loja e do checkout usam a mesma linha legal', async ({ page }) => {
    const legalLine = () =>
      page
        .getByRole('contentinfo')
        .locator('[data-slot="legal-line"]')
        .evaluate((el) => el.textContent)
    await guideInCartPage(page)
    const storeLine = await legalLine()
    expect(storeLine).toMatch(/^© \d{4} Loja 7 Toco/)
    await cartToDelivery(page)
    const footer = page.getByRole('contentinfo')
    expect(await legalLine()).toBe(storeLine)
    await expect(footer.getByRole('list', { name: 'Formas de pagamento aceitas' })).toHaveText(
      /Pix\s*Visa\s*Master\s*Elo/,
    )
    await expect(footer.getByText('Boleto')).toHaveCount(0)
  })

  test('fora do checkout a moldura é a da loja', async ({ page }) => {
    await page.goto(`${base}/carrinho`)
    await expect(page.getByRole('link', { name: 'Voltar ao carrinho' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toHaveCount(0)
  })

  for (const [width, height] of [
    [1440, 900],
    [320, 800],
  ]) {
    test(`axe sem violações (WCAG 2.2 AA) em ${width} px`, async ({ page }, testInfo) => {
      await openDelivery(page)
      await page.setViewportSize({ width, height })
      await expect(page.getByRole('navigation', { name: 'Etapas da compra' })).toBeVisible()

      await expectNoAxeViolations(page)

      await page.screenshot({ path: testInfo.outputPath(`checkout-${width}.png`), fullPage: true })
    })
  }

  test('reflow em 320 px sem rolagem lateral', async ({ page }) => {
    await openDelivery(page)
    await page.setViewportSize({ width: 320, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

  test('toque mínimo de 44 px em todo elemento clicável (320 px)', async ({ page }) => {
    await openDelivery(page)
    await page.setViewportSize({ width: 320, height: 800 })
    for (const root of ['header', '#conteudo', 'footer']) {
      expect(await smallTouchTargets(page, root), root).toEqual([])
    }
  })
})
