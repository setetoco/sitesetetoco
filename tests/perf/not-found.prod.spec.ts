import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'

import { FIXTURE_PRODUCTS } from '../helpers/catalogFixtures'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * 404 da loja no build de produção (`pnpm test:perf`): o `notFound()` do
 * `[slug]`, o da página do produto (slug inexistente ou rascunho) e o da
 * categoria precisam responder 404 com a página da loja (cabeçalho e rodapé),
 * com a aba "Página não encontrada | <loja>", e ficar parados, sem
 * recarregar em laço; o produto à venda responde 200, também sem laço. E o
 * painel (/admin), que carrega os 404 acima das duas root layouts no próprio
 * bundle, não pode citar nem baixar o CSS e as fontes da loja (com qualquer nome
 * de arquivo) nem o CSS do 404 global.
 */
const base = STORE_URL
const bySlug = (slug: string) => FIXTURE_PRODUCTS.find((item) => item.slug === slug)!
/** Produto simples à venda e o rascunho do catálogo do e2e (tests/helpers/catalogFixtures.ts). */
const SIMPLE = bySlug('e2e-catalogo-01')
const DRAFT = bySlug('e2e-catalogo-15')
const NOT_FOUND_PATHS = [
  '/nao-existe',
  '/produto/nao-existe',
  `/produto/${DRAFT.slug}`,
  '/categoria/nao-existe',
]

/**
 * Abre o endereço e fica 4 s olhando: o laço de recarga aparecia em menos de 1 s
 * (~20 cargas por segundo). Conta os documentos com o `status` esperado, as buscas
 * do RSC do endereço e os erros do console; o aviso do próprio navegador para um
 * documento 404 é contado à parte (`document-404`).
 */
async function watchLoad(page: Page, url: string, status: number, assertPage: () => Promise<void>) {
  let documents = 0
  let rscRefetches = 0
  const errors: string[] = []
  const isOwnDocument404 = (msg: ConsoleMessage) =>
    msg.text().startsWith('Failed to load resource') && msg.location().url === url
  page.on('response', (r) => {
    if (r.url() === url && r.request().resourceType() === 'document' && r.status() === status) {
      documents++
    }
  })
  page.on('request', (r) => {
    if (r.url().startsWith(`${url}?_rsc=`)) rscRefetches++
  })
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    errors.push(status === 404 && isOwnDocument404(msg) ? 'document-404' : msg.text())
  })
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))

  await page.goto(url)
  await assertPage()
  // espera fixa de propósito: prova que nada recarrega a página nesse tempo (o que se
  // conta é a ausência de pedidos, que não tem evento para esperar)
  await page.waitForTimeout(4000)
  expect(documents, `o documento ${status} foi carregado uma vez`).toBe(1)
  expect(rscRefetches, 'no máximo uma busca do RSC do endereço').toBeLessThanOrEqual(1)
  expect(errors.filter((e) => e !== 'document-404')).toEqual([])
  expect(errors.filter((e) => e === 'document-404').length).toBeLessThanOrEqual(1)
}

for (const path of NOT_FOUND_PATHS) {
  test(`${path}: 404 da loja com cabeçalho e rodapé, uma carga só e console limpo`, async ({
    page,
    request,
  }) => {
    const url = `${base}${path}`
    expect((await request.get(url)).status()).toBe(404)

    await watchLoad(page, url, 404, async () => {
      await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página não encontrada')
      await expect(page).toHaveTitle('Página não encontrada | Loja 7 Toco')
      await expect(page.getByRole('banner')).toBeVisible()
      await expect(page.getByRole('contentinfo', { name: 'Rodapé' })).toBeVisible()
    })
  })
}

test('produto à venda: 200 com a página do produto, uma carga só e console limpo', async ({
  page,
  request,
}) => {
  const url = `${base}/produto/${SIMPLE.slug}`
  expect((await request.get(url)).status()).toBe(200)

  await watchLoad(page, url, 200, async () => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(SIMPLE.title)
  })
})

/** Marca do CSS da loja (um token de `tokens.css`): vale com o CSS no arquivo ou dentro da página. */
const STORE_CSS = '--color-acao-destaque-forte'
/** Qualquer arquivo das fontes da loja, com o nome que o `next/font` der (hash muda). */
const STORE_FONT = /InterVariable|Lora_wght/

test('painel: nem o CSS nem as fontes da loja entram no /admin, e o painel abre', async ({
  page,
  request,
}) => {
  // Com o `inlineCss` (P-1101) o CSS vem dentro do HTML (<style>); sem ele, num <link>.
  // A prova é pelo conteúdo: a página da loja e o 404 global trazem a marca, o painel não.
  const cssOf = async (html: string) => {
    const files = [
      ...html.matchAll(/<link rel="stylesheet"[^>]*href="(\/_next\/static\/[^"]+\.css)"/g),
    ]
    const linked = await Promise.all(
      files.map(async ([, href]) => (await request.get(`${base}${href}`)).text()),
    )
    return [html, ...linked].join('\n')
  }
  const home = await (await request.get(`${base}/`)).text()
  expect(await cssOf(home), 'a home tem o CSS da loja').toContain(STORE_CSS)
  expect(home, 'a home pré-carrega as fontes da loja').toMatch(STORE_FONT)
  const global404 = await (await request.get(`${base}/a/b/c`)).text()
  expect(await cssOf(global404), 'o 404 global tem o CSS da loja').toContain(STORE_CSS)

  const cssDownloads: Promise<string>[] = []
  const requested: string[] = []
  page.on('response', (r) => {
    requested.push(r.url().replace(base, ''))
    if (r.request().resourceType() === 'stylesheet') cssDownloads.push(r.text().catch(() => ''))
  })

  for (const path of ['/admin/login', '/admin']) {
    const html = await (await request.get(`${base}${path}`)).text()
    // booleano: a falha diz o quê, sem despejar o HTML inteiro
    expect(html.includes(STORE_CSS), `${path} traz o CSS da loja`).toBe(false)
    expect(STORE_FONT.test(html), `${path} cita fonte da loja`).toBe(false)

    requested.length = 0
    cssDownloads.length = 0
    // rede parada de propósito (P-2010): o teste confere TUDO o que o painel baixou
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' })
    await expect(page.locator('input[name="email"]')).toBeVisible()
    expect(
      requested.filter((u) => STORE_FONT.test(u)),
      `${path} baixou fonte da loja`,
    ).toEqual([])
    const css = await Promise.all(cssDownloads)
    expect(
      css.filter((text) => text.includes(STORE_CSS)).length,
      `${path} baixou CSS da loja`,
    ).toBe(0)
  }
})
