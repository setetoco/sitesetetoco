import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'

/** Papéis de controle na árvore de acessibilidade (`ariaSnapshot`: `- radio "Grande" [checked]`). */
const CONTROL_LINE =
  /^- (button|link|radio|checkbox|combobox|textbox|searchbox|option|switch|slider|spinbutton|tab|menuitem)\b/

/**
 * Os controles visíveis da página (papel, nome acessível e estado), em ordem alfabética.
 * O `ariaSnapshot` pula o `<noscript>` (ignorado para ARIA, mesmo renderizado sem
 * JavaScript): os filhos dele entram um a um, por isso a lista é ordenada, não posicional.
 */
async function visibleControls(page: Page): Promise<string[]> {
  const parts = [page.locator('body'), ...(await page.locator('noscript > *').all())]
  const lines: string[] = []
  for (const part of parts) lines.push(...(await part.ariaSnapshot()).split('\n'))
  return lines
    .map((line) => line.trim())
    .filter((line) => CONTROL_LINE.test(line))
    .sort()
}

/**
 * O axe (e o `smallTouchTargets`) rodam como script na página, e sem JavaScript os timers
 * deles nunca disparam (a análise não termina). O CDP aceita `Emulation.setEmulatedMedia`
 * com `scripting: none`, mas não aplica (medido no Chromium 153: `(scripting: none)` segue
 * falso). Então `run` recebe uma cópia: o DOM da página sem JavaScript (o conteúdo do
 * `<noscript>` já virou elementos), sem os `<script>` e com o `<noscript>` como `<div>`,
 * aberta no mesmo endereço (mesmos estilos e fontes) num contexto com JavaScript, onde nada
 * hidrata. Lá o `scripting` é `enabled`: a regra do `noscript:hidden` (Tailwind:
 * `@media (scripting: none)`) entra à mão. A cópia só vale se expõe exatamente os mesmos
 * controles visíveis (papel, nome e estado) que a página sem JavaScript de verdade: isso é
 * conferido antes de `run`. `prepare` ajusta o contexto da cópia antes de abri-la (ex.: as
 * fotos do e2e servidas).
 */
export async function withScriptlessCopy(
  page: Page,
  browser: Browser,
  run: (copy: Page) => Promise<void>,
  prepare: (context: BrowserContext) => Promise<unknown> = async () => {},
) {
  const url = page.url()
  const controls = await visibleControls(page)
  expect(controls, 'controles da página sem JavaScript').not.toEqual([])
  const html = (await page.content())
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<(\/?)noscript>/gi, '<$1div>')
  const context = await browser.newContext({
    viewport: page.viewportSize(),
    reducedMotion: 'reduce',
  })
  await prepare(context)
  await context.route(
    (address) => address.href === url,
    (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
  )
  const copy = await context.newPage()
  try {
    await copy.goto(url)
    await copy.addStyleTag({ content: '.noscript\\:hidden { display: none !important; }' })
    expect(await visibleControls(copy), 'a cópia expõe os mesmos controles').toEqual(controls)
    await run(copy)
  } finally {
    await context.close()
  }
}
