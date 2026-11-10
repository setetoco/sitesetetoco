import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'

import { FIXTURE_PRODUCTS } from '../helpers/catalogFixtures'

/**
 * 404 da loja no build de produção (`pnpm test:perf`): o `notFound()` do
 * `[slug]` e o da página do produto (slug inexistente ou rascunho) precisam
 * responder 404 com a página da loja (cabeçalho e rodapé) e ficar parados, sem
 * recarregar em laço; o produto à venda responde 200, também sem laço. E o
 * painel (/admin), que carrega os 404 acima das duas root layouts no próprio
 * bundle, não pode citar nem baixar o CSS e as fontes da loja (com qualquer nome
 * de arquivo) nem o CSS do 404 global.
 */
const base = 'http://localhost:3000'
const bySlug = (slug: string) => FIXTURE_PRODUCTS.find((item) => item.slug === slug)!
/** Produto simples à venda e o rascunho do catálogo do e2e (tests/helpers/catalogFixtures.ts). */
const SIMPLE = bySlug('e2e-catalogo-01')
const DRAFT = bySlug('e2e-catalogo-15')
const NOT_FOUND_PATHS = ['/nao-existe', '/produto/nao-existe', `/produto/${DRAFT.slug}`]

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

test('painel: nem o CSS nem as fontes da loja entram no /admin, e o painel abre', async ({
  page,
  request,
}) => {
  // stylesheets e fontes pré-carregadas que a loja usa, lidos da home de produção
  const home = await (await request.get(`${base}/`)).text()
  const storeAssets = [
    ...home.matchAll(/<link rel="(?:stylesheet|preload)"[^>]*href="(\/_next\/static\/[^"]+)"/g),
  ]
    .map((m) => m[1])
    .filter((href) => href.endsWith('.css') || href.endsWith('.woff2'))
  expect(storeAssets.some((h) => h.endsWith('.css'))).toBe(true)
  expect(storeAssets.some((h) => h.endsWith('.woff2'))).toBe(true)

  // o CSS do 404 global (src/app/global-not-found.css, chunk próprio), lido de um endereço sem rota
  const global404 = await (await request.get(`${base}/a/b/c`)).text()
  const global404Css = [
    ...global404.matchAll(/<link rel="stylesheet"[^>]*href="(\/_next\/static\/[^"]+\.css)"/g),
  ].map((m) => m[1])
  expect(global404Css.length, 'o 404 global tem CSS próprio').toBeGreaterThan(0)
  /** Qualquer arquivo das fontes da loja, com o nome que o `next/font` der (hash muda). */
  const STORE_FONT = /InterVariable|Lora_wght/

  const requested: string[] = []
  page.on('request', (r) => requested.push(r.url().replace(base, '')))

  for (const path of ['/admin/login', '/admin']) {
    const html = await (await request.get(`${base}${path}`)).text()
    expect(
      storeAssets.filter((href) => html.includes(href)),
      `${path} cita CSS/fonte da loja`,
    ).toEqual([])
    expect(html, `${path} cita fonte da loja`).not.toMatch(STORE_FONT)
    expect(
      global404Css.filter((href) => html.includes(href)),
      `${path} cita o CSS do 404 global`,
    ).toEqual([])

    requested.length = 0
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' })
    await expect(page.locator('input[name="email"]')).toBeVisible()
    expect(
      requested.filter((u) => storeAssets.includes(u)),
      `${path} baixou CSS/fonte da loja`,
    ).toEqual([])
    expect(
      requested.filter((u) => STORE_FONT.test(u)),
      `${path} baixou fonte da loja`,
    ).toEqual([])
    expect(
      requested.filter((u) => global404Css.includes(u)),
      `${path} baixou o CSS do 404 global`,
    ).toEqual([])
  }
})
