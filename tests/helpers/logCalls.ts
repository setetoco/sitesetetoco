/**
 * Cada chamada de log (`console.*(…)`, `logger.*(…)`, inclusive `payload.logger.*`) de um
 * código-fonte, inteira, mesmo quebrada em várias linhas pelo Prettier: do nome até o
 * parêntese que fecha. Parênteses dentro de texto ('…', "…", `…`) não contam. Base das travas
 * de "segredo em log" (P-1703).
 */
export function logCalls(source: string): string[] {
  const calls: string[] = []
  const start = /(?:console|logger)\.\w+\(/g
  for (let match = start.exec(source); match; match = start.exec(source)) {
    let depth = 1
    let i = match.index + match[0].length
    let quote: string | null = null
    for (; i < source.length && depth > 0; i++) {
      const char = source[i]
      if (quote) {
        if (char === '\\') i++
        else if (char === quote) quote = null
      } else if (char === "'" || char === '"' || char === '`') quote = char
      else if (char === '(') depth++
      else if (char === ')') depth--
    }
    calls.push(source.slice(match.index, i))
    start.lastIndex = i
  }
  return calls
}
