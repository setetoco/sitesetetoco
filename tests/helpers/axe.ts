import axe from 'axe-core'

/**
 * Violações do axe no trecho renderizado (jsdom), em "regra: html" para a
 * falha dizer o que quebrou. O axe-core é o da mesma versão do `@axe-core/playwright` (o e2e),
 * fixada no package.json (P-1114): o mesmo motor de regras nos dois níveis. Contraste fica de
 * fora: o jsdom não calcula cor (o gate `pnpm contrast` e o axe do e2e cobrem). O axe não entra
 * nos iframes (o jsdom não tem a janela deles, e ele pararia com erro); o próprio iframe segue
 * medido (`frame-title`).
 *
 * Só `violations` reprova; o `incomplete` (o que o axe não decide sozinho e deixa para revisão
 * humana) fica de fora de propósito, o mesmo critério do axe do e2e. No jsdom ele só traz o que
 * o jsdom não deixa medir: o `frame-tested` de cada iframe (fora, acima) e regras que precisam
 * de canvas ou de layout, que o axe pula com erro (`label-content-name-mismatch`). Quem mede a
 * página de verdade é o axe do e2e, no navegador.
 */
export async function axeViolations(container: Element): Promise<string[]> {
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
    iframes: false,
  })
  return violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html}`))
}
