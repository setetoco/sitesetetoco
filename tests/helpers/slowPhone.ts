import type { Page } from '@playwright/test'

/**
 * Medida de velocidade no celular lento (`pnpm test:perf`, playwright.perf.config.ts),
 * comum à home, à categoria e ao produto. Metas (spec "Qualidade medida"): LCP ≤ 2500 ms,
 * CLS ≤ 0,1 e INP ≤ 200 ms no celular, com CPU 4× mais lenta e rede "Fast 3G".
 */
export const LCP_BUDGET_MS = 2500
export const CLS_BUDGET = 0.1
export const INP_BUDGET_MS = 200

/** CPU 4× mais lenta: o celular médio do Lighthouse. */
const CPU_SLOWDOWN = 4
/** "Fast 3G" do DevTools (PredefinedNetworkConditions do Puppeteer), em bytes/s e ms. */
const FAST_3G = {
  offline: false,
  downloadThroughput: ((1.6 * 1000 * 1000) / 8) * 0.9,
  uploadThroughput: ((750 * 1000) / 8) * 0.9,
  latency: 150 * 3.75,
}
/** Espera mínima de qualquer arquivo pela rede lenta: o que chega antes disso não passou por ela. */
export const SLOW_NETWORK_LATENCY_MS = FAST_3G.latency

type Measures = {
  lcp: number
  lcpElement: string
  /** Endereço da imagem do LCP; vazio quando o LCP é texto. */
  lcpUrl: string
  cls: number
  shifts: string[]
  inp: number
  eventEntries: number
}

declare global {
  interface Window {
    __perf: Measures
  }
}

/**
 * Observadores instalados antes de qualquer script da página (e com `buffered`,
 * que também entrega o que veio antes). CLS aqui é a soma de todas as mudanças
 * sem toque recente: nunca menor que o CLS oficial (a maior janela de sessão).
 * INP: maior duração de evento com `interactionId` (a partir de 16 ms, o mínimo
 * da Event Timing; abaixo disso nem é registrado).
 */
export function installObservers() {
  window.__perf = {
    lcp: 0,
    lcpElement: '',
    lcpUrl: '',
    cls: 0,
    shifts: [],
    inp: 0,
    eventEntries: 0,
  }
  const describe = (node: Node | null | undefined) =>
    node instanceof Element
      ? `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}.${String(node.className).slice(0, 60)}`
      : String(node?.nodeName)

  new PerformanceObserver((list) => {
    type Lcp = PerformanceEntry & { element?: Element | null; url?: string }
    for (const entry of list.getEntries() as Lcp[]) {
      window.__perf.lcp = entry.startTime
      window.__perf.lcpElement = describe(entry.element)
      window.__perf.lcpUrl = entry.url ?? ''
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true })

  type Shift = PerformanceEntry & {
    value: number
    hadRecentInput: boolean
    sources?: { node?: Node | null }[]
  }
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as Shift[]) {
      if (entry.hadRecentInput) continue
      window.__perf.cls += entry.value
      window.__perf.shifts.push(
        `${entry.value.toFixed(4)} ${(entry.sources ?? []).map((s) => describe(s.node)).join(' | ')}`,
      )
    }
  }).observe({ type: 'layout-shift', buffered: true })

  type EventEntry = PerformanceEntry & { interactionId?: number }
  const onEvents = (list: PerformanceObserverEntryList) => {
    for (const entry of list.getEntries() as EventEntry[]) {
      if (!entry.interactionId) continue
      window.__perf.eventEntries++
      window.__perf.inp = Math.max(window.__perf.inp, entry.duration)
    }
  }
  new PerformanceObserver(onEvents).observe({
    type: 'event',
    buffered: true,
    durationThreshold: 16,
  } as PerformanceObserverInit)
  // a 1ª interação sempre vem aqui, mesmo abaixo de 16 ms: prova que a medida funciona
  new PerformanceObserver(onEvents).observe({ type: 'first-input', buffered: true })
}

/** Celular lento: CPU 4× e "Fast 3G" por CDP (Chromium), sem cache (aba nova). */
export async function openSlowPhone(page: Page, url: string) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN })
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', FAST_3G)
  await page.addInitScript(installObservers)
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 })
}

/**
 * A margem de entrega, medida. O LCP e a duração de um evento chegam ao observador depois
 * da pintura (no Chrome, quando o quadro chega à tela), e a página não tem um aviso
 * confiável disso: num teste, um marcador com `elementtiming` às vezes nunca chegava depois
 * de uma recarga. Sonda de 07/12/2026 no servidor de dev, só na Entrega, com CPU 4× e
 * "Fast 3G", 20 recargas e 20 primeiras interações: o maior atraso entre pintar e chegar ao
 * observador foi 39 ms (LCP; eventos 25 ms, mediana 16 ms), e nada pintado antes do fim
 * da espera chegou depois dele. Nenhum deslocamento de layout aconteceu na sonda: o CLS não
 * foi medido. 300 ms é quase 8× o pior caso. Numa sonda anterior, duas pinturas e a leitura
 * imediata da fila (`takeRecords`), sem margem, perderam entradas de evento.
 * Não medido: build de produção e as páginas do `test:perf` (home, categoria e produto).
 */
const DELIVERY_MARGIN_MS = 300

/** Espera a página entregar ao observador o que já pintou (duas pinturas e a margem de entrega). */
export async function settle(page: Page) {
  await page.evaluate(
    (margin) =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, margin))),
      ),
    DELIVERY_MARGIN_MS,
  )
}

export const measures = (page: Page) => page.evaluate(() => window.__perf)

/** O elemento aparece na janela do celular (nem que seja em parte). */
function inView(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const r = document.querySelector(sel)?.getBoundingClientRect()
    return !!r && r.top < window.innerHeight && r.bottom > 0
  }, selector)
}

/**
 * Rola até o rodapé e volta ao topo, uma tela (80%) por vez, esperando cada
 * pintura: as mudanças de layout da rolagem entram no CLS.
 */
export async function scrollToFooterAndBack(page: Page) {
  for (let i = 0; i < 40 && !(await inView(page, 'footer')); i++) {
    await page.evaluate(() => window.scrollBy(0, window.innerHeight * 0.8))
    await settle(page)
  }
  const reachedFooter = await inView(page, 'footer')
  for (let i = 0; i < 40 && (await page.evaluate(() => window.scrollY)) > 0; i++) {
    await page.evaluate(() => window.scrollBy(0, -window.innerHeight * 0.8))
    await settle(page)
  }
  return { reachedFooter, backAtTop: (await page.evaluate(() => window.scrollY)) === 0 }
}
