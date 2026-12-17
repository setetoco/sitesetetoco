import fs from 'fs'
import path from 'path'

import {
  devices,
  expect,
  test,
  type APIRequestContext,
  type Page,
  type Response,
} from '@playwright/test'
import { getPayload } from 'payload'

import config from '../../src/payload.config.js'
import { FIXTURE_PRODUCTS } from '../helpers/catalogFixtures'
import { hideRealGuidePhotos, showRealGuidePhotos } from '../helpers/productPhoto'
import {
  CLS_BUDGET,
  INP_BUDGET_MS,
  measures,
  openSlowPhone,
  scrollToFooterAndBack,
  settle,
  SLOW_NETWORK_LATENCY_MS,
} from '../helpers/slowPhone'
import { STORE_URL } from '../helpers/storeUrl'

/**
 * Meta provisória do LCP só nesta página (D-0061, P-2004): o produto no celular lento mede 2560 a
 * 2630 ms (a foto principal pela rede lenta), na beira dos 2500 da loja, e passa ou não conforme a
 * rodada. O dono aceitou até a etapa 20 (desempenho), que volta à meta de `LCP_BUDGET_MS` (`tests/helpers/slowPhone.ts`). O resto
 * do teste (CLS, a foto certa no LCP, INP) segue com as metas da loja.
 */
const PRODUCT_LCP_BUDGET_MS = 2700

/**
 * Página do produto no build de produção (`pnpm test:perf`), com as mesmas metas e o
 * mesmo celular lento da home e da categoria, no produto 13 do catálogo do e2e
 * (tests/helpers/catalogFixtures.ts: Pequena à venda, Grande esgotada, 4 fotos).
 *
 * Foto de verdade (tests/helpers/productPhoto.ts): as fixtures não têm arquivo, e sem
 * foto o LCP seria texto. O `beforeAll` aponta as 4 fotos do 13 para uma foto na pasta
 * de teste do Cloudinary (subida uma vez por rodada; o globalTeardown a apaga); o
 * navegador baixa do CDN pela rede lenta (resposta falsa do `page.route` não passa pelo
 * limite de rede do CDP). Uma visita sem limite antes das medidas gera no Cloudinary os
 * tamanhos que o celular pede, como numa loja no ar. O `afterAll` devolve as fotos do
 * 13 a sem arquivo.
 *
 * A página do produto tem cache próprio no servidor (por slug, 1 h): o pedido com o
 * cabeçalho de revalidação do Next (o id do build, em .next/prerender-manifest.json)
 * regrava o do 13 com as fotos de agora, no início e no fim.
 */
const base = STORE_URL
const GUIDE = FIXTURE_PRODUCTS.find((item) => item.slug === 'e2e-catalogo-13')!
const url = `${base}/produto/${GUIDE.slug}`

/** Regrava o cache da página do 13 no servidor de produção com o que está no banco. */
async function refreshGuidePage(request: APIRequestContext) {
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), '.next/prerender-manifest.json'), 'utf8'),
  ) as { preview: { previewModeId: string } }
  const response = await request.get(url, {
    headers: { 'x-prerender-revalidate': manifest.preview.previewModeId },
  })
  expect(response.status()).toBe(200)
  return response.text()
}

const purchase = (page: Page) => page.getByRole('region', { name: 'Informações de compra' })
/** A foto principal (a 1ª da galeria; as miniaturas vêm depois). */
const mainPhoto = (page: Page) =>
  page
    .getByRole('region', { name: 'Fotos do produto' })
    .locator('[data-slot="store-image"]')
    .first()
    .getByRole('img')

/** O produto de verdade está na tela (sem isso, "rápida" não prova nada). */
async function expectRealProduct(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(GUIDE.title)
}

let publicId = ''

test.beforeAll(async ({ browser, request }) => {
  // A 1ª chamada ao Payload neste processo sobe o schema no Neon; o envio vai ao Cloudinary.
  test.setTimeout(120_000)
  publicId = await showRealGuidePhotos(await getPayload({ config }))
  expect(publicId).toMatch(/^test\//)
  expect(await refreshGuidePage(request), 'o cache da página tem a foto de agora').toContain(
    publicId,
  )

  // Sem limite de rede: o Cloudinary gera os tamanhos que o celular pede (o 1º pedido de
  // cada tamanho espera a conversão; numa loja no ar, a foto já foi vista antes).
  const warmUp = await browser.newContext({ ...devices['Moto G4'] })
  const page = await warmUp.newPage()
  // rede parada de propósito (P-2010): o aquecimento espera todo tamanho da foto ser gerado
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 })
  await expect
    .poll(() => mainPhoto(page).evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  await warmUp.close()
})

test.afterAll(async ({ request }) => {
  test.setTimeout(120_000)
  await hideRealGuidePhotos(await getPayload({ config }))
  // Sem isto, a página do 13 seguiria no cache com a foto de verdade, que o fim da rodada apaga.
  const html = await refreshGuidePage(request)
  // P-2011: sem foto real gravada (beforeAll parou antes), não há o que procurar
  if (publicId) expect(html, 'o cache da página não tem mais a foto real').not.toContain(publicId)
})

test('celular lento: LCP ≤ 2700 ms na foto principal (provisório, D-0061) e CLS ≤ 0,1 rolando até o rodapé e voltando', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const responses = new Map<string, Response>()
  page.on('response', (response) => responses.set(response.url(), response))
  await openSlowPhone(page, url)
  await expectRealProduct(page)
  await settle(page)
  // LCP antes de rolar: a rolagem encerra a medida
  const { lcp, lcpElement, lcpUrl } = await measures(page)
  console.log(`LCP ${lcp.toFixed(0)} ms (${lcpElement} ${lcpUrl})`)
  expect(lcp, `LCP em ${lcpElement}`).toBeGreaterThan(0)
  // soft: com o LCP estourado ou fora da foto, o CLS ainda é medido e aparece no relatório
  expect.soft(lcp, `LCP em ${lcpElement}`).toBeLessThanOrEqual(PRODUCT_LCP_BUDGET_MS)
  const photo = await mainPhoto(page).evaluate((img) => {
    const src = img instanceof HTMLImageElement ? img.currentSrc : ''
    const [timing] = performance.getEntriesByName(src) as PerformanceResourceTiming[]
    return {
      src,
      loadedMs: timing?.duration ?? 0,
      startMs: timing?.startTime ?? 0,
      endMs: timing?.responseEnd ?? 0,
    }
  })
  const sizes = await responses.get(photo.src)?.request().sizes()
  const photoWidth = photo.src.match(/\bw_(\d+)\b/)?.[1]
  console.log(
    `foto principal: w_${photoWidth ?? '?'}, ${sizes?.responseBodySize ?? '?'} B, de ${photo.startMs.toFixed(0)} a ${photo.endMs.toFixed(0)} ms`,
  )
  // Moto G4 (360 px, tela 3×): caixa de 320 px em 2× (phoneMaxDensity, src/lib/imageUsages.ts)
  // = 640, a escolha real do Chrome; sem o teto, a de 1080 (3×).
  expect.soft(photoWidth, 'a foto principal vem em 2× a caixa, não 3×').toBe('640')
  // a foto do Cloudinary, e a principal (não uma miniatura; texto não tem endereço)
  expect.soft(lcpUrl, `o LCP é a foto do Cloudinary (foi ${lcpElement})`).toContain(publicId)
  expect.soft(lcpUrl, `o LCP é a foto principal (foi ${lcpElement})`).toBe(photo.src)
  // pela rede lenta, nenhum arquivo chega antes da latência dela
  expect
    .soft(photo.loadedMs, 'a foto principal veio pela rede lenta')
    .toBeGreaterThanOrEqual(SLOW_NETWORK_LATENCY_MS)

  const { reachedFooter, backAtTop } = await scrollToFooterAndBack(page)
  expect(reachedFooter, 'a rolagem chegou ao rodapé').toBe(true)
  expect(backAtTop, 'a rolagem voltou ao topo').toBe(true)

  const { cls, shifts } = await measures(page)
  console.log(`CLS ${cls.toFixed(4)}`)
  expect(cls, `mudanças de layout:\n${shifts.join('\n')}`).toBeLessThanOrEqual(CLS_BUDGET)
})

test('celular lento: INP ≤ 200 ms ao trocar de Grande para Pequena', async ({ page }) => {
  test.setTimeout(120_000)
  // aberta na Grande (esgotada) pelo link: a troca para a Pequena é de verdade (preço, foto, endereço)
  await openSlowPhone(page, `${url}?variacao=e2e-grande`)
  await expectRealProduct(page)
  // a hidratação termina antes do toque (senão o botão não responde) e o INP é medido com a
  // rede parada, sem foto chegando no meio: aqui o `networkidle` é de propósito (P-2010)
  await page.waitForLoadState('networkidle', { timeout: 60_000 })

  const size = (label: string) =>
    purchase(page).getByRole('radio', { name: new RegExp(`^${label}\\b`) })
  await expect(size('Grande')).toHaveAttribute('aria-checked', 'true')

  await size('Pequena').click()
  await expect(size('Pequena')).toHaveAttribute('aria-checked', 'true')
  // a troca pintou: preço e foto da Pequena, sem ir ao servidor (`pushState`)
  await expect(purchase(page).locator('span.tnum')).toHaveText('R$ 32,90')
  await expect(mainPhoto(page)).toHaveAccessibleName(GUIDE.photos![2]!.alt)
  await expect(page).toHaveURL(`${url}?variacao=e2e-pequena`)
  await settle(page)

  const { inp, eventEntries } = await measures(page)
  console.log(`INP ${inp.toFixed(0)} ms (${eventEntries} eventos)`)
  expect(eventEntries, 'a Event Timing registrou a interação').toBeGreaterThan(0)
  expect(inp).toBeLessThanOrEqual(INP_BUDGET_MS)
})
