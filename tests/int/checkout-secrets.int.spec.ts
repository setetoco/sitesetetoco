import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

import { filesUnder } from '../helpers/guarded'
import { clientComponents, reachable } from '../helpers/imports'

/**
 * Checkout (docs/superpowers/specs/2026-11-16-checkout-design.md): o segredo do
 * Turnstile só no servidor e fora de log; nenhum dado pessoal do comprador
 * (CPF, e-mail, telefone, contato, entrega) em log do pagamento ou do checkout.
 */
const src = filesUnder('src').filter((f) => /\.[cm]?[jt]sx?$/.test(f))
const read = (f: string) => readFileSync(f, 'utf8')

const TURNSTILE_MODULE = path.join('src/lib/turnstile.ts')
/** Módulos que leem o segredo: nenhum componente de navegador os alcança. */
const READS_SECRET = src.filter((f) => read(f).includes('TURNSTILE_SECRET_KEY'))

/** Pastas do pagamento e do checkout vigiadas pela trava de dado pessoal. */
const CHECKOUT_DIRS = ['src/payments/mercadopago', 'src/lib/checkout', 'src/app/(app)/checkout']
const checkoutFiles = CHECKOUT_DIRS.flatMap(filesUnder).filter((f) => /\.[cm]?[jt]sx?$/.test(f))

/**
 * Argumentos de cada chamada de log (`console.*` e `logger.*`) do fonte, por
 * parênteses equilibrados: pega a chamada que ocupa várias linhas. Parêntese
 * dentro de texto entre aspas não conta.
 */
function logArguments(source: string): string[] {
  const found: string[] = []
  for (const match of source.matchAll(/\b(?:console|logger)\.\w+\s*\(/g)) {
    const start = match.index + match[0].length
    let depth = 1
    let quote: string | null = null
    let i = start
    for (; i < source.length && depth > 0; i++) {
      const c = source[i]!
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = null
      } else if (c === "'" || c === '"' || c === '`') quote = c
      else if (c === '(') depth++
      else if (c === ')') depth--
    }
    found.push(source.slice(start, i - 1))
  }
  return found
}

const PERSONAL = /\b(?:cpf|email|phone|contact|delivery|holderCpf|customerEmail)\b/i
const SECRET_IN_LOG = /TURNSTILE_SECRET_KEY|secretKey|turnstileSecret/

const offendersIn = (files: string[], pattern: RegExp) =>
  files.flatMap((f) =>
    logArguments(read(f))
      .filter((args) => pattern.test(args))
      .map((args) => `${f}: ${args.replace(/\s+/g, ' ').trim()}`),
  )

describe('segredo do Turnstile', () => {
  test('o módulo do Turnstile existe e lê o segredo (a trava não vigia caminho errado)', () => {
    expect(src).toContain(TURNSTILE_MODULE)
    expect(READS_SECRET).toContain(TURNSTILE_MODULE)
  })

  test('nenhum componente de navegador alcança, nem por import indireto, quem lê o segredo', () => {
    const guarded = [...new Set([TURNSTILE_MODULE, ...READS_SECRET])]
    const offenders = clientComponents(src).flatMap((f) =>
      [...reachable(f)].filter((r) => guarded.includes(r)).map((r) => `${f} → ${r}`),
    )
    expect(offenders).toEqual([])
  })

  test('nenhum log recebe o segredo', () => {
    expect(offendersIn(src, SECRET_IN_LOG)).toEqual([])
  })

  test('.env.example traz os nomes, sem valores', () => {
    const example = read('.env.example')
    for (const name of ['NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY']) {
      expect(example).toMatch(new RegExp(`^${name}=$`, 'm'))
    }
  })
})

describe('dado pessoal fora dos logs do pagamento e do checkout', () => {
  test('as pastas vigiadas têm código (a trava não vigia caminho errado)', () => {
    for (const dir of CHECKOUT_DIRS) {
      expect(checkoutFiles.some((f) => f.startsWith(path.join(dir)))).toBe(true)
    }
  })

  test('nenhum console.* ou logger.* recebe CPF, e-mail, telefone, contato ou entrega', () => {
    expect(offendersIn(checkoutFiles, PERSONAL)).toEqual([])
  })

  test('o parser lê a chamada em várias linhas e ignora parêntese dentro de texto', () => {
    const source = [
      "console.error('Falha :) (rede', {",
      '  transactionID,',
      '  cpf: payer.cpf,',
      '})',
      "payload.logger.warn({ msg: 'ok' })",
      'console.log(data.customerEmail)',
    ].join('\n')
    const args = logArguments(source)
    expect(args).toHaveLength(3)
    expect(args.filter((a) => PERSONAL.test(a))).toHaveLength(2)
    expect(PERSONAL.test(args[1]!)).toBe(false)
    expect(PERSONAL.test("{ msg: 'Falha', transactionID, errorName }")).toBe(false)
    expect(SECRET_IN_LOG.test('deps.secretKey')).toBe(true)
  })
})
