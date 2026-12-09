import { globSync, readFileSync } from 'node:fs'

/**
 * Anel de foco no gate de contraste. O anel da loja é o outline global
 * (token `foco`, 2px, validado ≥ 3:1 em pairs.ts). Uma classe enfraquece esse anel quando:
 * - esconde o outline (`outline-none`, `outline-hidden`, `outline-0`);
 * - pinta o outline com cor fora do token (com ou sem variante: a classe de
 *   cor vence a regra global no foco), translúcida ou arbitrária;
 * - no foco, afina o outline abaixo de 2px ou pinta anel (`ring`) fora do token.
 * Em CSS/SCSS do app e em estilo inline, `outline: none|0` também reprova.
 * O CSS de bibliotecas não passa por aqui: o e2e do /design-system mede o anel real.
 */
const FOCUS_COLORS = new Set(['foco', 'foco-inverso', 'ring'])
const STYLE = /^(?:inset|solid|dashed|dotted|double)$/

function weakens(className: string): boolean {
  const parts = className.split(':')
  const utility = parts.at(-1) ?? ''
  const onFocus = parts.slice(0, -1).some((v) => v.includes('focus'))
  if (/^outline-(?:none|hidden|0)$/.test(utility)) {
    return true
  }
  const match = /^(ring|outline)(?:-(.+))?$/.exec(utility)
  if (!match) {
    return false
  }
  const [, kind, value] = match
  if (value === undefined) {
    return kind === 'outline' && onFocus // `outline` puro = 1px
  }
  if (value.startsWith('offset-') || STYLE.test(value)) {
    return false
  }
  const width = /^(\d+)$|^\[(\d+(?:\.\d+)?)px\]$/.exec(value)
  if (width) {
    return kind === 'outline' && onFocus && Number(width[1] ?? width[2]) < 2
  }
  if (kind === 'ring' && !onFocus) {
    return false // anel decorativo fora do foco (borda de erro, seleção)
  }
  const [token, opacity] = value.split('/')
  return opacity !== undefined || !FOCUS_COLORS.has(token ?? '')
}

export function weakFocusClasses(source: string): string[] {
  return source
    .split(/[\s"'`{},;]+/)
    .filter((token) => /(?:outline|ring)/.test(token) && weakens(token))
}

/** Exceções com motivo, pela linha inteira. Nada interativo entra aqui. */
const EXCEPTIONS: ReadonlySet<string> = new Set([
  // `<main id="conteudo">` de StoreChrome: alvo do link "Ir para o conteúdo", não é controle
  "className={cn('flex-1 focus:outline-none', checkout && CHECKOUT_BACKGROUND)}",
])

/** `outline: none|0`, `outline-style: none`, `outline-width: 0`, `outline-color: transparent` (CSS ou estilo inline). */
const OUTLINE_OFF =
  /\boutline(?:-?(?:[Ss]tyle|[Ww]idth))?\s*:\s*['"]?(?:none|0)\b|\boutline-?[Cc]olor\s*:\s*['"]?transparent\b/

export function weakFocusLines(file: string, source: string): string[] {
  return source.split('\n').flatMap((line, i) => {
    if (EXCEPTIONS.has(line.trim())) {
      return []
    }
    const found = weakFocusClasses(line)
    if (OUTLINE_OFF.test(line)) {
      found.push('outline apagado')
    }
    return found.map((c) => `${file}:${String(i + 1)}: ${c}`)
  })
}

/** Componentes e também o CSS próprio do app (o anel pode ser apagado por regra CSS). */
export const DEFAULT_PATTERNS = ['src/**/*.tsx', 'src/**/*.css', 'src/**/*.scss']

export function readRepoWeakFocus(patterns: string[] = DEFAULT_PATTERNS): string[] {
  return globSync(patterns).flatMap((file) => weakFocusLines(file, readFileSync(file, 'utf8')))
}
