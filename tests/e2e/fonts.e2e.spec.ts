import { expect, test } from '@playwright/test'
import { STORE_URL } from '../helpers/storeUrl'

/** Fontes da loja (src/app/(app)/fonts.ts) self-host: texto e título; mono = pilha do sistema. */
test('texto na fonte de texto, display na de título e font-sans/font-mono do template nos tokens', async ({
  page,
}) => {
  await page.goto(`${STORE_URL}/design-system`)
  await page.evaluate(() => document.fonts.ready)
  const r = await page.evaluate(() => {
    const family = (className: string) => {
      const el = document.createElement('span')
      el.className = className
      el.textContent = 'Aa'
      document.body.append(el)
      const f = getComputedStyle(el).fontFamily
      el.remove()
      return f
    }
    const first = (list: string) => list.split(',')[0]!.trim().replace(/["']/g, '')
    const loaded = (name: string) =>
      [...document.fonts].some(
        (f) => f.family.replace(/["']/g, '') === name && f.status === 'loaded',
      )
    const root = getComputedStyle(document.documentElement)
    const texto = first(root.getPropertyValue('--fonte-texto'))
    const titulo = first(root.getPropertyValue('--fonte-titulo'))
    return {
      body: first(getComputedStyle(document.body).fontFamily),
      sans: first(family('font-sans')),
      display: first(family('font-display')),
      mono: first(family('font-mono')),
      texto,
      titulo,
      // FontFace da família carregado de fato (document.fonts.check dá true sem face nenhuma)
      textoLoaded: loaded(texto),
      tituloLoaded: loaded(titulo),
    }
  })
  expect(r.texto).not.toBe('')
  expect(r.titulo).not.toBe('')
  expect(r.body).toBe(r.texto)
  expect(r.sans).toBe(r.texto)
  expect(r.display).toBe(r.titulo)
  expect(r.mono).toBe('ui-monospace')
  expect(r.textoLoaded).toBe(true)
  expect(r.tituloLoaded).toBe(true)
})
