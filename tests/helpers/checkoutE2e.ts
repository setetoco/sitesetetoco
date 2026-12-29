import AxeBuilder from '@axe-core/playwright'
import {
  expect,
  type APIRequestContext,
  type Browser,
  type Page,
  type Response,
} from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { deleteCatalogPages, seedCatalogPages } from './catalogE2e'
import { CART_PATH, DESKTOP, GUIDE, openCartWithGuide } from './cartE2e'
import { withScriptlessCopy } from './scriptless'
import { smallTouchTargets } from './touch'
import { expectHydrated } from './hydration'
import { STORE_URL } from './storeUrl'

/**
 * O carrinho e a Entrega do checkout no e2e (tests/e2e/checkout*.e2e.spec.ts): o 13
 * na Pequena (R$ 32,90) do catálogo do e2e, posto no carrinho de uma cliente com conta
 * (só compra quem tem conta, D-0036), e a Entrega aberta pelo "Finalizar compra" do
 * `/carrinho`. O caminho de quem chega sem conta (o bloco da conta na Entrega) tem os
 * testes dele, com `{ guest: true }`.
 */
export const base = STORE_URL
export const entrega = `${base}/checkout/entrega`
/** A leitura do carrinho salvo (`GET /api/carts/<id>`), que a guarda da Entrega espera. */
export const CART_READ = /\/api\/carts\/\d+(\?|$)/

/** O 13 na página dele, o `/carrinho` e a Entrega: o que os specs do checkout abrem primeiro. */
const CHECKOUT_PAGES = { products: [GUIDE], paths: [CART_PATH, '/checkout/entrega'] }

/**
 * O `beforeAll` dos specs do checkout: grava o catálogo do e2e e compila no dev as
 * rotas, antes das checagens com prazo curto.
 */
export async function seedCheckoutCatalog(request: APIRequestContext) {
  await seedCatalogPages(request, CHECKOUT_PAGES)
}

/** O `afterAll`: apaga os carrinhos da rodada (criados desde `startedAt`) e o catálogo. */
export async function deleteCheckoutCatalog(request: APIRequestContext, startedAt: Date) {
  await deleteCatalogPages(request, startedAt, CHECKOUT_PAGES)
}

/**
 * Prende as leituras do carrinho salvo (`CART_READ`, só o GET) desta página até `release()`;
 * depois dele, todas passam. `held()`: quantas ficaram presas. É a rede lenta com a ordem
 * garantida (o login ou o estado da compra responde antes do carrinho), sem prazo: sem o
 * `release()`, o carrinho nunca chega.
 */
export async function holdCartReads(page: Page) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  let held = 0
  await page.route(CART_READ, async (route) => {
    if (route.request().method() === 'GET') {
      held += 1
      await released
    }
    await route.continue()
  })
  return { release, held: () => held }
}

/** A resposta chegou inteira e a página terminou de usá-la (ociosa depois dela). */
export async function responseUsed(page: Page, response: Promise<Response>) {
  await (await response).finished()
  await page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => resolve())))
}

/**
 * Marca o carrinho como comprado no banco, como o webhook do pagamento faz ao criar o
 * pedido (`src/payments/mercadopago/settle.ts`): os e2e respondem o estado da compra pelo
 * `page.route`, e o carrinho de verdade segue no banco.
 */
export async function markCartPurchased(cartID: number | string | null) {
  const payload = await getPayload({ config })
  const marked = await payload.db.updateOne({
    collection: 'carts',
    id: Number(cartID),
    data: { purchasedAt: new Date().toISOString() },
  })
  expect(marked?.purchasedAt, `carrinho ${cartID} marcado como comprado`).toBeTruthy()
}

/** Reexportado: os specs do checkout o importam daqui. */
export { expectHydrated }

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/**
 * Espera o fim das animações finitas (a entrada dos cartões e do resumo, as transições):
 * nada é medido no meio delas. O brilho infinito do esqueleto fica de fora.
 */
export async function waitForFiniteAnimations(page: Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().iterations === Infinity,
      ),
  )
}

/** As violações WCAG 2.2 AA da página inteira, em "regra: alvo | alvo". */
export async function axeViolationsOf(page: Page): Promise<string[]> {
  const found = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  return [
    ...found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`),
    ...(await gradientContrastFailures(page, found.incomplete)),
  ]
}

type AxeResult = Awaited<ReturnType<AxeBuilder['analyze']>>['incomplete'][number]

/**
 * O contraste que o axe não mede (P-1216): no checkout o fundo do `<main>` é um gradiente
 * (`CHECKOUT_BACKGROUND`, src/components/StoreChrome.tsx), e o número das etapas da Entrega tem
 * outro (`DeliveryCard`); o axe deixa o `color-contrast` do texto sobre eles em `incomplete`
 * (`bgGradient`), que não reprova. Aqui, cada um desses textos é medido: a cor efetiva (com a
 * transparência dela e a `opacity` dos ancestrais) sobre cada cor do gradiente mais próximo, contra
 * o mínimo que o próprio axe pede (4,5:1, ou 3:1 no texto grande), nas cores e no meio entre elas. Reprova também, em vez de medir
 * errado: cor que o teste não lê, gradiente com cor translúcida ou com imagem, fundo entre o texto e
 * o gradiente, opacidade no gradiente ou acima dele, alvo em iframe ou shadow DOM. Fora da medida: o que o axe marca com outro motivo
 * (`shortTextContent`; `pseudoContent`; `elmPartiallyObscured`; `imgNode`).
 */
async function gradientContrastFailures(page: Page, incomplete: AxeResult[]): Promise<string[]> {
  const nodes = incomplete
    .filter(({ id }) => id === 'color-contrast')
    .flatMap(({ nodes }) => nodes)
    .filter(({ any }) =>
      any.every(
        (check) => (check.data as { messageKey?: string } | null)?.messageKey === 'bgGradient',
      ),
    )
  const failures: string[] = []
  for (const node of nodes) {
    const [selector, ...nested] = node.target
    if (typeof selector !== 'string' || nested.length > 0) {
      failures.push(
        `color-contrast (sobre o gradiente): ${JSON.stringify(node.target)} (alvo em iframe ou shadow DOM, que o teste não mede)`,
      )
      continue
    }
    const data = node.any[0]?.data as { expectedContrastRatio?: string } | undefined
    const expected = Number.parseFloat(data?.expectedContrastRatio ?? '4.5')
    const problem = await page.evaluate(
      ([selector, expected]) => {
        const element = document.querySelector(selector)
        if (!element) return 'não achado'
        const channels = (value: string): number[] | null => {
          const rgb = /^rgba?\(([^)]+)\)$/.exec(value)
          if (rgb) {
            const [r, g, b, a = 1] = rgb[1]!
              .split(/[\s,/]+/)
              .filter(Boolean)
              .map(Number)
            return [r!, g!, b!, a]
          }
          const srgb = /^color\(srgb ([^)]+)\)$/.exec(value)
          if (srgb) {
            const [r, g, b, a = 1] = srgb[1]!
              .split(/[\s/]+/)
              .filter(Boolean)
              .map(Number)
            return [r! * 255, g! * 255, b! * 255, a]
          }
          const hex = /^#([0-9a-f]{6})$/i.exec(value)
          if (hex) {
            const n = Number.parseInt(hex[1]!, 16)
            return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]
          }
          return null
        }
        const color = getComputedStyle(element).color
        const text = channels(color)
        if (!text) return `cor que o teste não lê: ${color}`
        // A transparência da cor e a `opacity` de cada ancestral abaixo do fundo com gradiente.
        let alpha = text[3]!
        let gradient: Element | null = element
        for (; gradient; gradient = gradient.parentElement) {
          const style = getComputedStyle(gradient)
          if (style.backgroundImage !== 'none') break
          const fill = channels(style.backgroundColor)
          if (!fill || fill[3])
            return `fundo próprio entre o texto e o gradiente: ${style.backgroundColor}`
          alpha *= Number(style.opacity)
        }
        if (!gradient) return 'sem o fundo com gradiente que o axe viu'
        // Opacidade do próprio gradiente ou acima dele mistura o gradiente com o que está atrás.
        for (let node: Element | null = gradient; node; node = node.parentElement) {
          const { opacity } = getComputedStyle(node)
          if (Number(opacity) !== 1) return `opacidade sobre o gradiente: ${opacity}`
        }
        // As cores do próprio gradiente (o Chromium devolve cada uma como `rgb(...)`), opacas, num
        // gradiente que cobre a caixa toda. Qualquer outra imagem, cor ou espaço de mistura reprova.
        const box = getComputedStyle(gradient)
        const image = box.backgroundImage
        if (
          !/^(?:linear|radial|conic)-gradient\(/.test(image) ||
          image.includes('url(') ||
          box.backgroundSize !== 'auto' ||
          box.backgroundRepeat !== 'repeat'
        ) {
          return `fundo que o teste não mede: ${image} (${box.backgroundSize}, ${box.backgroundRepeat})`
        }
        const colorPattern = /rgba?\([^)]*\)|color\(srgb [^)]*\)/g
        const stops = (image.match(colorPattern) ?? []).map(channels)
        const rest = image.replace(colorPattern, '')
        const space = / in (oklab|srgb)\b/.exec(rest)?.[1] ?? 'srgb'
        if (
          stops.length < 2 ||
          stops.some((stop) => !stop || stop[3] !== 1) ||
          /\b(?:oklch|oklab|lab|lch|hsla?|hwb|color|color-mix)\(|currentcolor|\bin (?!oklab\b|srgb\b)/i.test(
            rest,
          )
        ) {
          return `gradiente com cor ou mistura que o teste não mede: ${image}`
        }
        const linear = (c: number) => {
          const v = c / 255
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
        }
        const gamma = (v: number) =>
          255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055)
        const luminance = (rgb: number[]) => {
          const [r, g, b] = rgb.map(linear)
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
        }
        // O meio do gradiente pode ser mais escuro que as pontas: mede 32 pontos entre cada par
        // de cores vizinhas, misturadas no espaço que o gradiente usa (oklab ou sRGB).
        const toOklab = (rgb: number[]) => {
          const [r, g, b] = rgb.map(linear) as [number, number, number]
          const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
          const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
          const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
          return [
            0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
          ]
        }
        const fromOklab = ([L, A, B]: number[]) => {
          const l = (L! + 0.3963377774 * A! + 0.2158037573 * B!) ** 3
          const m = (L! - 0.1055613458 * A! - 0.0638541728 * B!) ** 3
          const s = (L! - 0.0894841775 * A! - 1.291485548 * B!) ** 3
          return [
            4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
          ].map(gamma)
        }
        const colors = stops as number[][]
        const shades = colors.flatMap((from, k) => {
          const to = colors[k + 1]
          if (!to) return [from]
          return Array.from({ length: 32 }, (_, step) => {
            const t = step / 32
            if (space === 'srgb') return from.map((c, i) => c + (to[i]! - c) * t)
            const [a, b] = [toOklab(from), toOklab(to)]
            return fromOklab(a.map((c, i) => c + (b[i]! - c) * t))
          })
        })
        const ratios = shades.map((stop) => {
          const shown = text.slice(0, 3).map((c, i) => c * alpha + stop[i]! * (1 - alpha))
          const [light, dark] = [luminance(shown), luminance(stop)].sort((a, b) => b - a)
          return (light! + 0.05) / (dark! + 0.05)
        })
        const worst = Math.min(...ratios)
        // Como o axe: passa só acima do mínimo (`contrast > expected`).
        return worst > expected ? null : `${worst.toFixed(2)}:1, pede ${expected}:1`
      },
      [selector, expected] as const,
    )
    if (problem) failures.push(`color-contrast (sobre o gradiente): ${selector} (${problem})`)
  }
  return failures
}

/** Página inteira (cabeçalho, etapas, conteúdo e rodapé) sem violação WCAG 2.2 AA. */
export async function expectNoAxeViolations(page: Page) {
  await waitForFiniteAnimations(page)
  expect(await axeViolationsOf(page), `axe em ${page.viewportSize()?.width} px`).toEqual([])
}

export const cartSummary = (page: Page) =>
  page.getByRole('complementary', { name: 'Resumo do pedido' })

/**
 * Só compra quem tem conta (D-0036): uma cliente nova (perfil `customer`), gravada pela API
 * local e logada neste contexto (o cookie do `POST /api/users/login` vale para a página). O
 * contexto que já tem conta fica com ela (o 2º carrinho do mesmo teste é da mesma cliente).
 * Sai no `afterAll` (`deleteDocsCreatedSince`). Devolve o e-mail da conta.
 */
export async function signInCustomer(page: Page): Promise<string> {
  const me = await asAccount(page, '/api/users/me')
  const signedIn = ((await me.json()) as { user?: { email?: string } | null }).user
  if (signedIn?.email) return signedIn.email
  const { email, password } = await newCustomer()
  const response = await page.request.post(`${base}/api/users/login`, {
    data: { email, password },
  })
  expect(response.status(), 'login da cliente do e2e').toBe(200)
  return email
}

/**
 * Um GET da API com a sessão deste contexto. O cookie de login só vale com a origem da loja: a
 * lista `csrf` do Payload barra o pedido sem `Origin` (o `page.request` não o manda), que então
 * chega como visitante.
 */
export function asAccount(page: Page, path: string) {
  return page.request.get(`${base}${path}`, { headers: { Origin: base } })
}

/** A senha de toda conta de `newCustomer` (o teste que entra de novo a usa). */
export const CUSTOMER_PASSWORD = 'senha-do-e2e-do-checkout'

/**
 * Uma conta de cliente nova, confirmada, pela API local (sai no `afterAll`). Sem nome, como a
 * conta criada no painel: a Entrega abre com o "Nome completo" vazio, e cada teste digita o dele.
 * Com `name`, a conta que deu o nome no cadastro (ele preenche a Identificação).
 */
export async function newCustomer(name?: string): Promise<{ email: string; password: string }> {
  const payload = await getPayload({ config })
  const email = `e2e-checkout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`
  const password = CUSTOMER_PASSWORD
  await payload.create({
    collection: 'users',
    data: { email, password, ...(name ? { name } : {}), roles: ['customer'] },
    // Como no cadastro da loja: num banco sem contas (o da CI), a 1ª viraria admin (`ensureFirstUserIsAdmin`).
    context: { disableRevalidate: true, publicSignup: true },
  })
  return { email, password }
}

/**
 * O 13 na Pequena no carrinho e a página `/carrinho` aberta (pelo mini-carrinho), em 1440 px,
 * com a cliente já logada (`signInCustomer`); `{ guest: true }`: sem conta. Devolve o e-mail
 * da conta (o que a Entrega mostra, só leitura); sem conta, `null`.
 */
export async function guideInCartPage(page: Page, { guest = false } = {}): Promise<string | null> {
  const email = guest ? null : await signInCustomer(page)
  await openCartWithGuide(page)
  return email
}

/**
 * Da `/carrinho` à Entrega pelo "Finalizar compra" do resumo, até a tela pronta
 * (o formulário à vista) e sem aviso na tela (o `<li>` do toast, focável, não é
 * alvo de toque).
 */
export async function cartToDelivery(page: Page) {
  const finish = cartSummary(page).getByRole('link', { name: 'Finalizar compra' })
  await expectHydrated(finish)
  await finish.click()
  await expectDeliveryReady(page)
}

/**
 * A Entrega pronta: no endereço dela (a guarda não levou ao `/carrinho`), o formulário à
 * vista e nenhum aviso na tela (o `<li>` do toast, focável, não é alvo de toque).
 */
export async function expectDeliveryReady(page: Page) {
  await expect(page).toHaveURL(entrega)
  await expect(page.getByRole('button', { name: 'Continuar para o pagamento' })).toBeVisible()
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 })
}

/** A Entrega aberta com o 13 na Pequena no carrinho da conta. Devolve o e-mail da conta. */
export async function openDelivery(page: Page): Promise<string> {
  const email = await guideInCartPage(page)
  await cartToDelivery(page)
  return email!
}

/**
 * Uma tela do checkout aberta sem JavaScript (spec "Telas" 18; docs/04-frontend/formularios.md Formulários
 * 7): o `h1`, o aviso e nada do que só funciona com JavaScript (o esqueleto de
 * `skeletonSlot`, um botão morto). O axe em 1440 e 320 px, com o toque de 44 px e sem
 * rolagem lateral em 320 px, rodam na cópia da página (`withScriptlessCopy`). O
 * `getByText` e o `getByRole` do Playwright pulam o `<noscript>`: o aviso é achado por CSS.
 * `signedIn`: a tela que só abre com login (a Confirmação, D-0093).
 */
export async function expectCheckoutWithoutScripts(
  browser: Browser,
  path: string,
  {
    title,
    skeletonSlot,
    signedIn = false,
  }: { title: string; skeletonSlot: string; signedIn?: boolean },
) {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: DESKTOP })
  try {
    const page = await context.newPage()
    if (signedIn) await signInCustomer(page)
    await page.goto(`${base}${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    const notice = page.getByRole('main').locator('noscript > p')
    await expect(notice).toHaveText('Ative o JavaScript para finalizar a compra.')
    await expect(notice).toBeVisible()
    await expect(page.locator(`[data-slot="${skeletonSlot}"]`)).toHaveCount(1)
    await expect(page.locator(`[data-slot="${skeletonSlot}"]`)).toBeHidden()
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
    await expect(page.getByRole('status')).toHaveCount(0)

    await withScriptlessCopy(page, browser, (copy) => expectNoAxeViolations(copy))
    await page.setViewportSize({ width: 320, height: 800 })
    await withScriptlessCopy(page, browser, async (copy) => {
      await expectNoAxeViolations(copy)
      expect(await smallTouchTargets(copy, 'body')).toEqual([])
      expect(await copy.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      )
    })
  } finally {
    await context.close()
  }
}
