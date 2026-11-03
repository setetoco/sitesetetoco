import type { Page } from '@playwright/test'

/**
 * Cor de um token de tokens.css como o navegador a calcula (`rgb(…)`), lida da
 * própria página. O teste segue o token: trocar a cor em tokens.css não exige
 * mexer no teste. Token inexistente é erro, nunca uma cor herdada por acaso.
 */
export function tokenColor(page: Page, name: string): Promise<string> {
  return page.evaluate((token) => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(`--color-${token}`)
    if (!raw.trim()) throw new Error(`token --color-${token} não existe na página`)
    const probe = document.createElement('i')
    probe.style.color = `var(--color-${token})`
    document.body.append(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  }, name)
}
