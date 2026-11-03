import { expect, test } from '@playwright/test'

/** Fontes da loja: Inter (texto) e Lora (display) self-host; mono = pilha do sistema. */
test('texto em Inter, display em Lora e font-sans/font-mono do template nos tokens', async ({
  page,
}) => {
  await page.goto('http://localhost:3000/design-system')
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
    const root = getComputedStyle(document.documentElement)
    const inter = first(root.getPropertyValue('--fonte-inter'))
    const lora = first(root.getPropertyValue('--fonte-lora'))
    return {
      body: first(getComputedStyle(document.body).fontFamily),
      sans: first(family('font-sans')),
      display: first(family('font-display')),
      mono: first(family('font-mono')),
      inter,
      lora,
      interLoaded: document.fonts.check(`16px ${inter}`),
      loraLoaded: document.fonts.check(`16px ${lora}`),
    }
  })
  expect(r.body).toBe(r.inter)
  expect(r.sans).toBe(r.inter)
  expect(r.display).toBe(r.lora)
  expect(r.mono).toBe('ui-monospace')
  expect(r.interLoaded).toBe(true)
  expect(r.loraLoaded).toBe(true)
})
