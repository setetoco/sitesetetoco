import { createRequire } from 'node:module'

type Violation = { id: string; help: string; nodes: { html: string }[] }
type Axe = {
  run: (
    context: Element,
    options?: { rules?: Record<string, { enabled: boolean }> },
  ) => Promise<{ violations: Violation[] }>
}

/**
 * O axe-core que já vem com o `@axe-core/playwright` (a mesma versão do e2e),
 * sem dependência nova: o pnpm só o expõe para quem o pede, então ele é
 * carregado a partir do pacote do Playwright.
 */
const axe = createRequire(createRequire(import.meta.url).resolve('@axe-core/playwright'))(
  'axe-core',
) as Axe

/**
 * Violações do axe no trecho renderizado (jsdom), em "regra: html" para a
 * falha dizer o que quebrou. Contraste fica de fora: o jsdom não calcula cor
 * (o gate `pnpm contrast` e o axe do e2e cobrem).
 */
export async function axeViolations(container: Element): Promise<string[]> {
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  })
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`))
}
