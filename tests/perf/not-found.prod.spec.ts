import { expect, test, type ConsoleMessage } from '@playwright/test'

/**
 * 404 da loja no build de produção (`pnpm test:perf`): o `notFound()` do
 * `[slug]` precisa responder 404 com a página da loja (cabeçalho e rodapé) e
 * ficar parado, sem recarregar em laço. E o painel (/admin), que carrega os
 * 404 acima das duas root layouts no próprio bundle, não pode citar nem baixar
 * o CSS e as fontes da loja (com qualquer nome de arquivo) nem o CSS do 404 global.
 */
const base = 'http://localhost:3000'
const url = `${base}/nao-existe`

/** Só o aviso do próprio navegador para o documento 404 é esperado, e uma vez. */
function unexpectedError(msg: ConsoleMessage) {
  const isOwnDocument404 =
    msg.text().startsWith('Failed to load resource') && msg.location().url === url
  return msg.type() === 'error' && !isOwnDocument404
}

test('/nao-existe: 404 da loja com cabeçalho e rodapé, uma carga só e console limpo', async ({
  page,
  request,
}) => {
  const response = await request.get(url)
  expect(response.status()).toBe(404)

  let documents404 = 0
  let rscRefetches = 0
  const errors: string[] = []
  page.on('response', (r) => {
    if (r.url() === url && r.request().resourceType() === 'document' && r.status() === 404) {
      documents404++
    }
  })
  page.on('request', (r) => {
    if (r.url().startsWith(`${url}?_rsc=`)) rscRefetches++
  })
  page.on('console', (msg) => {
    if (unexpectedError(msg)) errors.push(`${msg.type()}: ${msg.text()}`)
    else if (msg.type() === 'error') errors.push('document-404')
  })
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))

  await page.goto(url)
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página não encontrada')
  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.getByRole('contentinfo', { name: 'Rodapé' })).toBeVisible()

  // o laço de recarga aparecia em menos de 1 s (~20 cargas por segundo)
  await page.waitForTimeout(4000)
  expect(documents404, 'o documento 404 foi carregado uma vez').toBe(1)
  expect(rscRefetches, 'no máximo uma busca do RSC do endereço').toBeLessThanOrEqual(1)
  expect(errors.filter((e) => e !== 'document-404')).toEqual([])
  expect(errors.filter((e) => e === 'document-404').length).toBeLessThanOrEqual(1)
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
