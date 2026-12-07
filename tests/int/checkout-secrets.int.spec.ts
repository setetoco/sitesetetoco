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
 * O fonte sem comentários (`//` e `/* … *\/`): um log citado num comentário não é
 * código. O que está entre aspas fica como está (`'https://…'` não é comentário).
 */
function withoutComments(source: string): string {
  let out = ''
  let quote: string | null = null
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (quote) {
      out += c
      if (c === '\\') out += source[++i] ?? ''
      else if (c === quote) quote = null
    } else if (c === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2)
      i = end === -1 ? source.length : end + 1
      out += ' '
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c
      out += c
    }
  }
  return out
}

/**
 * Os argumentos de um log sem o texto entre aspas (`'…'`, `"…"` e o texto de
 * `` `…` ``): a palavra "error" num aviso não é o erro. O que está em `${…}` é
 * código e fica.
 */
function withoutText(args: string): string {
  return args
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, "''")
    .replace(/`(?:\\.|[^`\\])*`/g, (template) =>
      [...template.matchAll(/\$\{([^}]*)\}/g)].map(([, code]) => code).join(' '),
    )
}

/**
 * Argumentos de cada chamada de log (`console.*` e `logger.*`) do fonte, por
 * parênteses equilibrados: pega a chamada que ocupa várias linhas. Parêntese
 * dentro de texto entre aspas não conta, nem o log citado num comentário.
 */
function logArguments(code: string): string[] {
  const source = withoutComments(code)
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
/**
 * A referência da tentativa (`mercadopago.reference`, a `external_reference` do MP, o
 * `ref` da rota do estado): é a chave de `/checkout/estado?ref=` e de
 * `/checkout/confirmacao/<ref>`, que mostram primeiro nome, cidade/UF, itens e total.
 * Nos logs, a tentativa é o `transactionID` e o pagamento é o `paymentId`.
 */
const ACCESS_KEY = /reference|\bref\b/i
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

  test('nenhum console.* ou logger.* recebe a referência da tentativa (chave do estado e da confirmação)', () => {
    expect(offendersIn(checkoutFiles, ACCESS_KEY)).toEqual([])
  })

  test.each([
    "payload.logger.error({ msg: 'x', paymentId, reference: payment.external_reference })",
    "payload.logger.error({ msg: 'x', reference })",
    "payload.logger.warn({ msg: 'x', transactionID: tx.id, ref: tx.mercadopago?.reference })",
    "console.error('x', payment.external_reference)",
    "payload.logger.info({ msg: 'x', externalReference })",
    "console.error('Estado da compra: falhou', ref.data)",
  ])('a trava reprova a referência da tentativa: %s', (source) => {
    expect(flagged(source, ACCESS_KEY)).toHaveLength(1)
  })

  test.each([
    // "referência" no texto do aviso não é o valor dela.
    "payload.logger.error({ msg: 'Estado da compra: falha ao aplicar o pagamento achado pela referência', transactionID: tx.id, paymentId: String(found.id), ...safeErrorFields(error) })",
    "payload.logger.error({ msg: 'Pagamento aprovado sem pedido: conferir e reembolsar', paymentId })",
  ])('a trava deixa passar os ids e o texto "referência": %s', (source) => {
    expect(flagged(source, ACCESS_KEY)).toEqual([])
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
    "payload.logger.warn({ msg: 'Pagamento do Mercado Pago sem tentativa livre: ignorado', paymentId })",
    'console.error(`Turnstile: siteverify respondeu HTTP ${res.status}`)',
    "console.error('Turnstile: recusado', codes)",
  ])('a trava deixa passar log sem dado pessoal nem segredo: %s', (source) => {
    expect(flagged(source, PERSONAL)).toEqual([])
    expect(flagged(source, SECRET_IN_LOG)).toEqual([])
  })
})

/**
 * "Acompanhar pedido": o link `/orders/<id>?email=…&accessToken=…` abre o
 * pedido sem senha. Nenhum log leva o e-mail, o token, o link ou o pedido
 * inteiro, e o erro só entra por `safeErrorFields` (`src/lib/safeErrorFields.ts`):
 * o erro do banco (`DrizzleQueryError`) repete na mensagem os parâmetros da
 * consulta, e a consulta filtra por e-mail e token. O número do pedido vem do
 * visitante (campo do formulário, URL) e só entra por `safeOrderID`, do mesmo
 * arquivo.
 */
const ORDER_DIRS = ['src/components/forms/FindOrderForm', 'src/app/(app)/(account)/orders']
const orderFiles = ORDER_DIRS.flatMap(filesUnder).filter((f) => /\.[cm]?[jt]sx?$/.test(f))
/** A única leitura aceita de um erro: `safeErrorFields(x)` (nome e código, sem a mensagem). */
const SAFE_ERROR = /\bsafeErrorFields\(\s*\w+\s*\)/g
/** A única forma aceita do número do pedido: `orderID: safeOrderID(x)` (só dígitos ou `'invalid'`). */
const SAFE_ORDER_ID = /\borderID:\s*safeOrderID\(\s*\w+\s*\)/g
/**
 * O que um log das telas do pedido pode levar, além das duas formas seguras acima:
 * o texto do aviso (`msg`) e o passo que falhou (`step`). É uma lista do que pode:
 * o pedido, o usuário, os cabeçalhos, os cookies, o link, o e-mail, o token e o
 * número cru do pedido (`orderID`, `orderId`, `id`) ficam todos de fora.
 */
const ORDER_LOG_KEYS = /\b(?:msg|step)\b/g
/** Função de log passada adiante sem chamada (`.catch(console.error)`): recebe o erro inteiro. */
const LOG_AS_VALUE = /\b(?:console|logger)\.\w+\b(?!\s*\()/g
/** O parâmetro de `catch (x)` e de `.catch((x) => …)`, também desestruturado (`{ message }`). */
const CAUGHT = /\bcatch\s*\(\s*(?:async\s*)?(?:function\b\s*\w*\s*)?\(?\s*(\{[^}]*\}|\w+)/g

/** Nomes que guardam um erro no fonte: `err`, `error` e o que cada `catch` recebe. */
function errorNames(source: string): string[] {
  const names = new Set(['err', 'error'])
  for (const [, param] of source.matchAll(CAUGHT)) {
    for (const [name] of param!.matchAll(/\w+/g)) names.add(name)
  }
  return [...names]
}

/** Diz se os argumentos de um log do fonte leem um erro fora de `safeErrorFields`. */
function readsRawError(source: string): (args: string) => boolean {
  const rawError = new RegExp(`\\b(?:${errorNames(withoutComments(source)).join('|')})\\b`)
  return (args) => rawError.test(withoutText(args).replace(SAFE_ERROR, ''))
}

/**
 * Logs do fonte que levam qualquer coisa fora da lista do que pode (texto do aviso,
 * `step`, `safeErrorFields(x)` e `orderID: safeOrderID(x)`), mais as funções de log
 * passadas adiante sem chamada.
 */
function orderLogOffenders(source: string): string[] {
  const outsideList = (args: string) =>
    /[A-Za-z_$]/.test(
      withoutText(args)
        .replace(SAFE_ERROR, '')
        .replace(SAFE_ORDER_ID, '')
        .replace(ORDER_LOG_KEYS, ''),
    )
  return [
    ...logArguments(source).filter(outsideList),
    ...(withoutComments(source).match(LOG_AS_VALUE) ?? []),
  ]
}

/**
 * Logs do fonte que leem um erro fora de `safeErrorFields`, mais as funções de log
 * passadas adiante sem chamada. Só a regra do erro: os ids da transação e do pagamento
 * (`tx.id`, `paymentId`) são nossos ou do Mercado Pago e entram como estão.
 */
function errorLogOffenders(source: string): string[] {
  return [
    ...logArguments(source).filter(readsRawError(source)),
    ...(withoutComments(source).match(LOG_AS_VALUE) ?? []),
  ]
}

describe('link de acesso ao pedido fora dos logs', () => {
  test('as pastas vigiadas têm código (a trava não vigia caminho errado)', () => {
    for (const dir of ORDER_DIRS) {
      expect(orderFiles.some((f) => f.startsWith(path.join(dir)))).toBe(true)
    }
  })

  test('nenhum log recebe e-mail, token, link, o pedido inteiro, nem o erro ou o número do pedido fora da função segura', () => {
    const offenders = orderFiles.flatMap((f) =>
      orderLogOffenders(read(f)).map((hit) => `${f}: ${hit.replace(/\s+/g, ' ').trim()}`),
    )
    expect(offenders).toEqual([])
  })

  test.each([
    "console.log('[sendOrderAccessEmail] Email body:', emailBody)",
    'console.log(orderURL)',
    'console.log({ accessToken })',
    'console.error(error)',
    "payload.logger.error({ msg: 'x', err })",
    'console.error((error as Error).message)',
  ])('a trava reprova o link, o token e o erro inteiro: %s', (source) => {
    expect(orderLogOffenders(source)).toHaveLength(1)
  })

  test.each([
    // O erro com outro nome: vale o parâmetro de cada `catch`.
    'try { run() } catch (e) { console.error(e) }',
    "try { run() } catch (failure) { payload.logger.error({ msg: 'x', failure }) }",
    'try { run() } catch (e: unknown) { console.error((e as Error).message) }',
    'try { run() } catch ({ message }) { console.error(message) }',
    'run().catch((reason) => console.error(reason))',
    'run().catch(async (reason) => console.error(reason))',
    'run().catch(function (reason) { console.error(reason) })',
    // Só a função segura lê o erro: o nome solto e o erro ao lado dela não passam.
    "payload.logger.error({ msg: 'x', errorName: (error as Error)?.name })",
    "payload.logger.error({ msg: 'x', ...safeErrorFields(error), error })",
    'console.error(safeErrorFields(error), error.message)',
    'console.error(safeErrorFields(wrap(error)))',
  ])('a trava reprova o erro fora da função segura: %s', (source) => {
    expect(orderLogOffenders(source)).toHaveLength(1)
  })

  test.each(['run().catch(console.error)', 'const log = payload.logger.error'])(
    'a trava reprova a função de log passada adiante sem chamada: %s',
    (source) => {
      expect(orderLogOffenders(source)).toHaveLength(1)
    },
  )

  test.each([
    // O pedido inteiro traz `customerEmail` e `accessToken`.
    'console.log(order)',
    'console.log(orders[0])',
    "payload.logger.info({ msg: 'x', orderResult })",
    // Os parâmetros da URL e o filtro da consulta trazem o e-mail e o token.
    'console.log(await searchParams)',
    'logger.error({ where })',
    // Lista do que pode (não do que não pode): todo o resto é reprovado.
    'console.log(user)',
    "payload.logger.error({ msg: 'x', headers: req.headers })",
    "logger.warn({ msg: 'x', cookies })",
    'console.log(docs[0])',
  ])('a trava reprova o pedido inteiro, os parâmetros da URL e o filtro: %s', (source) => {
    expect(orderLogOffenders(source)).toHaveLength(1)
  })

  test.each([
    // O número do pedido vem do visitante (campo do formulário, URL): cru, não passa.
    "payload.logger.info({ msg: 'x', orderID })",
    "payload.logger.error({ msg: 'x', orderID: id, ...safeErrorFields(error) })",
    "payload.logger.error({ msg: 'x', id })",
    "console.error('Falha ao buscar o pedido', orderID)",
    'console.error(`Falha ao buscar o pedido ${id}`)',
    // Só a função segura lê o número: o cru ao lado dela e o embrulhado não passam.
    "payload.logger.error({ msg: 'x', orderID: safeOrderID(orderID), id })",
    "payload.logger.error({ msg: 'x', orderID: safeOrderID(orderID), raw: orderID })",
    "payload.logger.error({ msg: 'x', orderID: safeOrderID(String(orderID)) })",
    "payload.logger.error({ msg: 'x', orderID: safeOrderID(id) || id })",
    // Maiúscula e minúscula não contam: `orderId` também é o número cru.
    "payload.logger.info({ msg: 'x', orderId })",
  ])('a trava reprova o número do pedido fora da função segura: %s', (source) => {
    expect(orderLogOffenders(source)).toHaveLength(1)
  })

  test.each([
    "payload.logger.error({ msg: 'Falha ao buscar o pedido', orderID: safeOrderID(id), ...safeErrorFields(error) })",
    "try { run() } catch (e) { payload.logger.error({ msg: 'x', orderID: safeOrderID(orderID), step, ...safeErrorFields(e) }) }",
    "run().catch((reason) => payload.logger.error({ msg: 'x', ...safeErrorFields(reason) }))",
    "payload.logger.info({ msg: 'x', orderID: safeOrderID(orderID) })",
    // A palavra "error" no texto do aviso não é o erro.
    "payload.logger.warn({ msg: 'Falha: error de rede no envio', step })",
    // Comentário não é código: nem o log citado nele, nem a função de log.
    "// nunca console.log(order) nem .catch(console.error)\npayload.logger.info({ msg: 'x', step })",
    "/* console.error */ payload.logger.info({ msg: 'x' })",
  ])('a trava deixa passar o número do pedido e o erro pelas funções seguras: %s', (source) => {
    expect(orderLogOffenders(source)).toEqual([])
  })
})

/**
 * Pagamento e checkout: o erro do banco se chama só `Error`, e a mensagem dele repete
 * os parâmetros da consulta. Nos logs daqui o erro também só entra por
 * `safeErrorFields` (nome e código), nunca por `(error as Error)?.name` nem inteiro.
 */
const ERROR_LOG_DIRS = ['src/payments', 'src/lib/checkout', 'src/app/(app)/checkout']
const errorLogFiles = ERROR_LOG_DIRS.flatMap(filesUnder).filter((f) => /\.[cm]?[jt]sx?$/.test(f))

describe('erro só por `safeErrorFields` nos logs do pagamento e do checkout', () => {
  test('as pastas vigiadas têm código (a trava não vigia caminho errado)', () => {
    for (const dir of ERROR_LOG_DIRS) {
      expect(errorLogFiles.some((f) => f.startsWith(path.join(dir)))).toBe(true)
    }
  })

  test('nenhum log lê o erro fora de `safeErrorFields`, nem a função de log é passada adiante', () => {
    const offenders = errorLogFiles.flatMap((f) =>
      errorLogOffenders(read(f)).map((hit) => `${f}: ${hit.replace(/\s+/g, ' ').trim()}`),
    )
    expect(offenders).toEqual([])
  })

  test.each([
    "payload.logger.error({ msg: 'x', transactionID: tx.id, errorName: (error as Error)?.name })",
    "try { run() } catch (updateError) { payload.logger.error({ msg: 'x', transactionID, errorName: (updateError as Error)?.name }) }",
    "payload.logger.error({ msg: 'x', paymentId: dataId, error })",
    "payload.logger.error({ msg: 'x', transactionID: tx.id, ...safeErrorFields(error), error })",
    'client.getPayment(paymentId).catch(payload.logger.error)',
    "try { run() } catch (error) { console.error('Estado da compra: falhou', (error as Error)?.name) }",
    // Dentro de `${…}` é código, não texto.
    'try { run() } catch (error) { console.error(`Falha: ${error}`) }',
  ])('a trava reprova o erro fora da função segura: %s', (source) => {
    expect(errorLogOffenders(source)).toHaveLength(1)
  })

  test.each([
    "payload.logger.error({ msg: 'x', transactionID: tx.id, ...safeErrorFields(error) })",
    "try { run() } catch (updateError) { payload.logger.error({ msg: 'x', transactionID, ...safeErrorFields(updateError) }) }",
    "payload.logger.warn({ msg: 'Pix anterior não cancelado', transactionID: tx.id, paymentId })",
    "try { run() } catch (error) { console.error('Estado da compra: falhou', safeErrorFields(error)) }",
    // A palavra "error" no texto do aviso não é o erro.
    "payload.logger.warn({ msg: 'Turnstile: error-codes vazios', transactionID: tx.id })",
    "// .catch(console.error) leva o erro inteiro\npayload.logger.info({ msg: 'x', paymentId })",
  ])('a trava deixa passar os ids e o erro pela função segura: %s', (source) => {
    expect(errorLogOffenders(source)).toEqual([])
  })
})
