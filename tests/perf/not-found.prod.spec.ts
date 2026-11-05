import { expect, test, type ConsoleMessage } from '@playwright/test'

/**
 * 404 da loja no build de produção (`pnpm test:perf`): o `notFound()` do
 * `[slug]` precisa responder 404 com a página da loja (cabeçalho e rodapé) e
 * ficar parado, sem recarregar em laço. E o painel não pode baixar CSS nem
 * fontes da loja por causa dos 404 acima das duas root layouts.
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

/**
 * As fontes (Inter/Lora) ainda são pré-carregadas no painel: o `globals.css` do
 * `global-not-found` divide o chunk com o `@font-face` do `next/font`, e o
 * `global-not-found` entra em toda rota. Pendência registrada no relatório da
 * Task 15 (Fix round 1); por isso aqui só o CSS.
 */
test('painel: o CSS da loja não entra no /admin, e o painel abre normalmente', async ({
  page,
  request,
}) => {
  // stylesheets que a loja usa, lidos da home de produção
  const home = await (await request.get(`${base}/`)).text()
  const storeCss = [
    ...home.matchAll(/<link rel="stylesheet"[^>]*href="(\/_next\/static\/[^"]+\.css)"/g),
  ].map((m) => m[1])
  expect(storeCss.length).toBeGreaterThan(0)

  for (const path of ['/admin/login', '/admin']) {
    const html = await (await request.get(`${base}${path}`)).text()
    expect(
      storeCss.filter((href) => html.includes(href)),
      `${path} cita CSS da loja`,
    ).toEqual([])

    const requested: string[] = []
    page.on('request', (r) => requested.push(r.url().replace(base, '')))
    await page.goto(`${base}${path}`)
    await expect(page.locator('input[name="email"]')).toBeVisible()
    expect(
      requested.filter((u) => storeCss.includes(u)),
      `${path} baixou CSS da loja`,
    ).toEqual([])
  }
})
