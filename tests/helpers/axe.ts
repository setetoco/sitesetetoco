import axe from 'axe-core'

/**
 * Violações do axe no trecho renderizado (jsdom), em "regra: html" para a
 * falha dizer o que quebrou. O axe-core é o da mesma versão do `@axe-core/playwright` (o e2e),
 * fixada no package.json (P-1114): o mesmo motor de regras nos dois níveis. Contraste fica de
 * fora: o jsdom não calcula cor (o gate `pnpm contrast` e o axe do e2e cobrem). O axe não entra
 * nos iframes (o jsdom não tem a janela deles, e ele pararia com erro); o próprio iframe segue
 * medido (`frame-title`).
 */
export async function axeViolations(container: Element): Promise<string[]> {
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
    iframes: false,
  })
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`))
}
