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

/**
 * Sem limite de palavra e sem diferenciar maiúsculas: pega o camelCase
 * (`payerEmail`, `holderCpf`) e o objeto inteiro que carrega o dado (`payer`,
 * `req.data`, `parsed.data`).
 */
const PERSONAL = /cpf|email|phone|contact|delivery|payer|(?:req|parsed)\??\.data/i
/** O segredo e os objetos que o carregam (`deps`, `checkoutDeps`). */
const SECRET_IN_LOG = /TURNSTILE_SECRET_KEY|secretKey|turnstileSecret|deps/i

/** Chamadas de log do fonte cujos argumentos batem no padrão. */
const flagged = (source: string, pattern: RegExp) =>
  logArguments(source).filter((args) => pattern.test(args))

const offendersIn = (files: string[], pattern: RegExp) =>
  files.flatMap((f) =>
    flagged(read(f), pattern).map((args) => `${f}: ${args.replace(/\s+/g, ' ').trim()}`),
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
  })

  test.each([
    'console.log(payerEmail)',
    'console.log(cpfDigits)',
    'payload.logger.info({ msg: "x", phoneNumber })',
    'console.warn(deliveryAddress)',
    'console.log(data.holderCpf)',
    'logger.info({ payer })',
    'console.log(req.data)',
    'console.log(req?.data)',
    'console.error(parsed.data)',
    'console.error("Falha", input.contact)',
    // CPF do comprador gravado na transação e no pedido (`contact.cpf`).
    'payload.logger.warn({ msg: "x", cpf: transaction.contact?.cpf })',
    'console.log(order.contact)',
  ])('a trava reprova dado pessoal em camelCase e o objeto inteiro: %s', (source) => {
    expect(flagged(source, PERSONAL)).toHaveLength(1)
  })

  test.each([
    'console.error(deps)',
    'console.error("x", checkoutDeps)',
    'console.log(deps.turnstileSecret)',
    'payload.logger.error({ secretKey })',
    'console.log(process.env.TURNSTILE_SECRET_KEY)',
  ])('a trava reprova o segredo e o objeto que o carrega: %s', (source) => {
    expect(flagged(source, SECRET_IN_LOG)).toHaveLength(1)
  })

  test.each([
    "payload.logger.error({ msg: 'Falha ao criar pagamento', transactionID, errorName })",
    "payload.logger.warn({ msg: 'Webhook para pagamento sem transação', paymentId })",
    'console.error(`Turnstile: siteverify respondeu HTTP ${res.status}`)',
    "console.error('Turnstile: recusado', codes)",
  ])('a trava deixa passar log sem dado pessoal nem segredo: %s', (source) => {
    expect(flagged(source, PERSONAL)).toEqual([])
    expect(flagged(source, SECRET_IN_LOG)).toEqual([])
  })
})

/**
 * "Acompanhar pedido": o link `/orders/<id>?email=…&accessToken=…` abre o
 * pedido sem senha. Nenhum log leva o e-mail, o token ou o link, nem o erro
 * inteiro: o erro do banco (`DrizzleQueryError`) repete na mensagem os
 * parâmetros da consulta, e a consulta filtra por e-mail e token.
 */
const ORDER_DIRS = ['src/components/forms/FindOrderForm', 'src/app/(app)/(account)/orders']
const orderFiles = ORDER_DIRS.flatMap(filesUnder).filter((f) => /\.[cm]?[jt]sx?$/.test(f))
/** O token, o link e o corpo do e-mail que o traz. */
const ACCESS_LINK = /token|url|emailBody/i
/** O erro inteiro; só o nome passa (`(error as Error)?.name`). */
const RAW_ERROR = /\b(?:err|error)\b(?!(?:\s+as\s+Error\))?\s*\??\.\s*name\b)/

describe('link de acesso ao pedido fora dos logs', () => {
  test('as pastas vigiadas têm código (a trava não vigia caminho errado)', () => {
    for (const dir of ORDER_DIRS) {
      expect(orderFiles.some((f) => f.startsWith(path.join(dir)))).toBe(true)
    }
  })

  test('nenhum console.* ou logger.* recebe e-mail, token, link ou o erro inteiro', () => {
    expect([
      ...offendersIn(orderFiles, PERSONAL),
      ...offendersIn(orderFiles, ACCESS_LINK),
      ...offendersIn(orderFiles, RAW_ERROR),
    ]).toEqual([])
  })

  test.each([
    "console.log('[sendOrderAccessEmail] Email body:', emailBody)",
    'console.log(orderURL)',
    'console.log({ accessToken })',
    'console.error(error)',
    "payload.logger.error({ msg: 'x', err })",
    'console.error((error as Error).message)',
  ])('a trava reprova o link, o token e o erro inteiro: %s', (source) => {
    const hits = [PERSONAL, ACCESS_LINK, RAW_ERROR].flatMap((p) => flagged(source, p))
    expect(hits.length).toBeGreaterThan(0)
  })

  test.each([
    "payload.logger.error({ msg: 'Falha ao buscar o pedido', orderID: id, errorName: (error as Error)?.name })",
    "payload.logger.error({ msg: 'x', errorName: (err as Error)?.name })",
  ])('a trava deixa passar log só com o nome do erro: %s', (source) => {
    for (const p of [PERSONAL, ACCESS_LINK, RAW_ERROR]) expect(flagged(source, p)).toEqual([])
  })
})
