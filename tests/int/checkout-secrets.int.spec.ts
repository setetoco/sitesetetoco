import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

import { filesUnder } from '../helpers/guarded'
import { clientComponents, reachable } from '../helpers/imports'

/**
 * Checkout (docs/historico/superpowers/specs/2026-11-16-checkout-design.md): o segredo do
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
 * O fonte lido pelo próprio TypeScript: comentário, texto entre aspas, regex e JSX
 * ficam cada um no seu lugar (um leitor feito à mão confunde `/"/`, `Don't` e `//`).
 * O tipo vem da extensão do arquivo: um `.ts` lido como TSX transforma o genérico
 * `<T>(x: T) => x` em JSX e esconde o resto do arquivo. Os trechos dos testes são `.tsx`.
 */
const parse = (source: string, file = 'trecho.tsx') =>
  ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)

/** Todos os nós de uma árvore, em ordem. */
function nodesOf(root: ts.Node): ts.Node[] {
  const all: ts.Node[] = []
  const visit = (node: ts.Node) => {
    all.push(node)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return all
}

/** O objeto de log: `console`, `logger`, `<algo>.logger` (`payload.logger`) ou `<algo>.console`. */
function isLogObject(node: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === 'logger' || node.name.text === 'console'
  }
  return (
    ts.isIdentifier(node) &&
    (node.text === 'console' || node.text === 'logger') &&
    !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
  )
}

/** As chamadas de log do fonte (`console.x(…)`, `logger.x(…)`); o log num comentário não conta. */
function logCalls(source: string, file?: string): ts.CallExpression[] {
  return nodesOf(parse(source, file)).filter(
    (node): node is ts.CallExpression =>
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      isLogObject(node.expression.expression),
  )
}

/** O texto dos argumentos de cada chamada de log, para as travas por palavra. */
function logArguments(source: string, file?: string): string[] {
  return logCalls(source, file).map((call) => call.arguments.map((arg) => arg.getText()).join(', '))
}

/**
 * Funções de log e o próprio objeto de log passados adiante sem chamada
 * (`.catch(console.error)`, `const log = payload.logger`): recebem o erro inteiro.
 */
function logsPassedAround(source: string, file?: string): string[] {
  return nodesOf(parse(source, file))
    .filter((node) =>
      ts.isPropertyAccessExpression(node) && isLogObject(node.expression)
        ? !(ts.isCallExpression(node.parent) && node.parent.expression === node)
        : isLogObject(node) &&
          !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node),
    )
    .map((node) => node.getText())
}

/**
 * Sem limite de palavra e sem diferenciar maiúsculas: pega o camelCase
 * (`payerEmail`, `holderCpf`) e o objeto inteiro que carrega o dado (`payer`,
 * `req.data`, `parsed.data`).
 */
const PERSONAL = /cpf|email|phone|contact|delivery|payer|(?:req|parsed)\??\.data/i
/**
 * A referência da tentativa (`mercadopago.reference`, a `external_reference` do MP, o
 * `ref` da rota do estado): o endereço de `/checkout/estado?ref=` e de
 * `/checkout/confirmacao/<ref>`, que mostram à dona primeiro nome, cidade/UF, itens e total.
 * Nos logs, a tentativa é o `transactionID` e o pagamento é o `paymentId`.
 */
const ACCESS_KEY = /reference|\bref\b/i
/** O segredo e os objetos que o carregam (`deps`, `checkoutDeps`). */
const SECRET_IN_LOG = /TURNSTILE_SECRET_KEY|secretKey|turnstileSecret|deps/i

/** Chamadas de log do fonte cujos argumentos batem no padrão. */
const flagged = (source: string, pattern: RegExp, file?: string) =>
  logArguments(source, file).filter((args) => pattern.test(args))

const offendersIn = (files: string[], pattern: RegExp) =>
  files.flatMap((f) =>
    flagged(read(f), pattern, f).map((args) => `${f}: ${args.replace(/\s+/g, ' ').trim()}`),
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

/** Pastas do frete: quem cota lida com o CEP da cliente e com a chave do Melhor Envio. */
const SHIPPING_DIRS = ['src/lib/shipping', 'src/app/(app)/carrinho/frete']
const shippingFiles = SHIPPING_DIRS.flatMap(filesUnder).filter((f) => /\.[cm]?[jt]sx?$/.test(f))
/** O CEP, o endereço e a chave. */
const SHIPPING_PRIVATE =
  /\bcep|postal|logradouro|bairro|localidade|street|district|\bcity|cidade|token|authorization|headers/i
/** O CEP no meio de um nome (`toCep`, `originCep`): com a caixa, para não casar com "exception". */
const CEP_IN_NAME = /[a-z]Cep(?![a-z])/
/** Sem os textos fixos entre aspas: "CEP" e "token" no texto do aviso não são o valor deles. */
const withoutFixedText = (args: string) => args.replace(/'[^'\n]*'|"[^"\n]*"/g, "''")
const privateInShippingLog = (source: string, file?: string) =>
  logArguments(source, file).filter((args) => {
    const code = withoutFixedText(args)
    return SHIPPING_PRIVATE.test(code) || CEP_IN_NAME.test(code)
  })

describe('CEP, endereço e chave fora dos logs do frete', () => {
  test('as pastas vigiadas têm código (a trava não vigia caminho errado)', () => {
    for (const dir of SHIPPING_DIRS) {
      expect(shippingFiles.some((f) => f.startsWith(path.join(dir)))).toBe(true)
    }
  })

  test('nenhum console.* ou logger.* recebe o CEP, o endereço ou a chave do Melhor Envio', () => {
    expect(
      shippingFiles.flatMap((f) => privateInShippingLog(read(f), f).map((args) => `${f}: ${args}`)),
    ).toEqual([])
    expect(offendersIn(shippingFiles, PERSONAL)).toEqual([])
  })

  test.each([
    "payload.logger.error({ msg: 'Frete: falhou', cep })",
    "payload.logger.warn({ msg: 'x', postalCode: input.cep })",
    "console.error('ViaCEP', body.logradouro)",
    "payload.logger.error({ msg: 'x', token: config.token })",
    "payload.logger.error({ msg: 'x', headers })",
    'payload.logger.error(`Frete: falhou para ${cep}`)',
    "console.error('Frete: falhou', input.toCep)",
    "payload.logger.error({ msg: 'x', destino: local.city })",
    "payload.logger.error({ msg: 'x', rua: address.street })",
  ])('a trava reprova: %s', (source) => {
    expect(privateInShippingLog(source)).toHaveLength(1)
  })

  test('a trava deixa passar o texto do aviso que fala do CEP e os campos sem dado da cliente', () => {
    const source =
      "payload.logger.error({ msg: 'Frete: CEP de origem vazio no painel', status, code })"
    expect(privateInShippingLog(source)).toEqual([])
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
 * As telas do pedido (Meus pedidos e o pedido; o acesso por link com e-mail e chave saiu na
 * parte 5, passo 8). Hoje elas não logam: o erro do banco sobe limpo (`cleanError` em
 * `src/lib/order/read.ts`). A trava fica para o log que entrar: nada do pedido, do usuário, do
 * link nem o número cru; o erro só por `safeErrorFields` (`src/lib/safeErrorFields.ts`), porque
 * o erro do banco (`DrizzleQueryError`) repete na mensagem os parâmetros da consulta.
 */
const ORDER_DIRS = [
  'src/app/(app)/(account)/orders',
  'src/app/(app)/conta/desistencia',
  'src/lib/order',
  'src/components/Orders',
]
const orderFiles = ORDER_DIRS.flatMap(filesUnder).filter((f) => /\.[cm]?[jt]sx?$/.test(f))
/**
 * `fn(x)`, com um nome só como argumento: a forma aceita de `safeErrorFields` e de `failedFields`
 * (do mesmo arquivo: só os nomes do que o erro recusou).
 */
const isSafeCall = (node: ts.Node, fn: string) =>
  ts.isCallExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === fn &&
  node.arguments.length === 1 &&
  ts.isIdentifier(node.arguments[0]!)

/** Texto fixo: `'…'`, `"…"` ou `` `…` `` sem `${…}`. */
const isFixedText = (node: ts.Node) =>
  ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)

/**
 * O que um log das telas do pedido pode levar, e só isso: texto fixo, `safeErrorFields(x)` e um
 * objeto com `msg: <texto fixo>`, `step` (ou `step: <texto fixo>`) e `...safeErrorFields(x)`. O pedido,
 * o usuário, os cabeçalhos, os cookies, o link, o e-mail, o token e o número do pedido
 * (`orderID`, `orderId`, `id`) ficam de fora.
 */
function allowedInOrderLog(arg: ts.Expression): boolean {
  if (isFixedText(arg) || isSafeCall(arg, 'safeErrorFields')) return true
  if (!ts.isObjectLiteralExpression(arg)) return false
  return arg.properties.every((property) => {
    if (ts.isShorthandPropertyAssignment(property)) return property.name.text === 'step'
    if (ts.isSpreadAssignment(property)) return isSafeCall(property.expression, 'safeErrorFields')
    if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) return false
    const value = property.initializer
    switch (property.name.text) {
      case 'msg':
      case 'step':
        return isFixedText(value)
      default:
        return false
    }
  })
}

/** Nomes que guardam um erro no fonte: `err`, `error` e o que cada `catch` recebe. */
function errorNames(tree: ts.Node): Set<string> {
  const names = new Set(['err', 'error'])
  const bind = (name: ts.BindingName) =>
    nodesOf(name).forEach((node) => ts.isIdentifier(node) && names.add(node.text))
  for (const node of nodesOf(tree)) {
    if (ts.isCatchClause(node) && node.variableDeclaration) bind(node.variableDeclaration.name)
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'catch'
    ) {
      for (const arg of node.arguments) {
        if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
          arg.parameters.forEach((param) => bind(param.name))
        }
      }
    }
  }
  return names
}

/**
 * Os nomes que o código de um argumento lê: o texto entre aspas não conta (a palavra
 * "error" num aviso não é o erro), nem o nome de um campo (`{ errorName: … }`, `x.name`),
 * nem o que entra por `safeErrorFields(x)` ou `failedFields(x)`. O que está em `${…}` é código e
 * conta.
 */
function namesRead(arg: ts.Node): string[] {
  if (isSafeCall(arg, 'safeErrorFields') || isSafeCall(arg, 'failedFields')) return []
  if (ts.isIdentifier(arg)) {
    const parent = arg.parent
    const isFieldName =
      (ts.isPropertyAccessExpression(parent) && parent.name === arg) ||
      (ts.isPropertyAssignment(parent) && parent.name === arg)
    return isFieldName ? [] : [arg.text]
  }
  const names: string[] = []
  ts.forEachChild(arg, (child) => {
    names.push(...namesRead(child))
  })
  return names
}

/** Logs que leem um erro fora de `safeErrorFields` e de `failedFields`. */
function readsRawError(source: string, file?: string): ts.CallExpression[] {
  const names = errorNames(parse(source, file))
  return logCalls(source, file).filter((call) =>
    call.arguments.some((arg) => namesRead(arg).some((name) => names.has(name))),
  )
}

const callText = (call: ts.CallExpression) => call.getText()

/**
 * Logs do fonte que levam qualquer coisa fora da lista do que pode
 * (`allowedInOrderLog`), mais o log passado adiante sem chamada.
 */
function orderLogOffenders(source: string, file?: string): string[] {
  return [
    ...logCalls(source, file)
      .filter((call) => !call.arguments.every(allowedInOrderLog))
      .map(callText),
    ...logsPassedAround(source, file),
  ]
}

/**
 * Logs do fonte que leem um erro fora de `safeErrorFields` e de `failedFields`, mais o log passado adiante
 * sem chamada. Só a regra do erro: os ids da transação e do pagamento (`tx.id`,
 * `paymentId`) são nossos ou do Mercado Pago e entram como estão.
 */
function errorLogOffenders(source: string, file?: string): string[] {
  return [...readsRawError(source, file).map(callText), ...logsPassedAround(source, file)]
}

describe('a trava lê o fonte como o TypeScript (regex, JSX e URL não escondem um log)', () => {
  test.each([
    'if (/^https?:\\/\\//.test(u)) console.error(order)',
    'const g = /[/*]/\nconsole.log(order)',
    'const s = /"/\nconsole.log(order)',
    "const t = <p>Don't</p>\nconsole.log(order)",
    "const u = 'https://loja.com.br' // fim\nconsole.log(order)",
  ])('%s', (source) => {
    expect(orderLogOffenders(source)).toHaveLength(1)
    expect(flagged(source.replace('order', 'payer.cpf'), PERSONAL)).toHaveLength(1)
  })

  test('um .ts é lido como TS: o genérico `<T>(x: T) => x` não vira JSX e não esconde o log', () => {
    const source = 'const id = <T>(x: T) => x\nconsole.log(order)'
    expect(orderLogOffenders(source, 'trecho.ts')).toHaveLength(1)
    expect(flagged(source.replace('order', 'payer.cpf'), PERSONAL, 'trecho.ts')).toHaveLength(1)
  })

  test('todo arquivo do src é lido sem erro de sintaxe (um erro de leitura esconderia logs)', () => {
    const unreadable = src.filter(
      (f) =>
        (ts.transpileModule(read(f), { fileName: f, reportDiagnostics: true }).diagnostics ?? [])
          .length > 0,
    )
    expect(unreadable).toEqual([])
  })
})

describe('link de acesso ao pedido fora dos logs', () => {
  test('as pastas vigiadas têm código (a trava não vigia caminho errado)', () => {
    for (const dir of ORDER_DIRS) {
      expect(orderFiles.some((f) => f.startsWith(path.join(dir)))).toBe(true)
    }
  })

  test('nenhum log recebe e-mail, token, link, o pedido inteiro, nem o erro ou o número do pedido fora da função segura', () => {
    const offenders = orderFiles.flatMap((f) =>
      orderLogOffenders(read(f), f).map((hit) => `${f}: ${hit.replace(/\s+/g, ' ').trim()}`),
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

  test.each([
    'run().catch(console.error)',
    'const log = payload.logger.error',
    'const log = payload.logger\nlog.error(order)',
  ])('a trava reprova a função de log passada adiante sem chamada: %s', (source) => {
    expect(orderLogOffenders(source)).toHaveLength(1)
  })

  test.each([
    // O pedido inteiro traz `customerEmail`.
    'console.log(order)',
    'console.log(orders[0])',
    "payload.logger.info({ msg: 'x', orderResult })",
    // Os parâmetros da URL e o filtro da consulta podem trazer o e-mail.
    'console.log(await searchParams)',
    'logger.error({ where })',
    // Lista do que pode (não do que não pode): todo o resto é reprovado.
    'console.log(user)',
    "payload.logger.error({ msg: 'x', headers: req.headers })",
    "logger.warn({ msg: 'x', cookies })",
    'console.log(docs[0])',
    'globalThis.console.error(order)',
    // `msg` e `step` só valem como o texto do aviso e o passo, nunca montados de outra coisa.
    'try { run() } catch (e) { const msg = e instanceof Error ? e.message : String(e); console.error(msg) }',
    'payload.logger.error({ msg: `Falha: ${error.message}`, step })',
    "payload.logger.error({ msg: 'x', step: orderURL })",
    // `${…}` é código mesmo entre aspas dentro do template.
    'console.warn(`Pedido "${orderID}" não encontrado`)',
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
    // Nenhum número do pedido entra no log das telas da cliente, nem por uma função (parte 5,
    // passo 8: a tela não loga; o endereço é o código, que a cliente digita ou recebe).
    "payload.logger.error({ msg: 'x', orderID: refOf(orderID), id })",
    "payload.logger.error({ msg: 'x', orderID: refOf(orderID), raw: orderID })",
    "payload.logger.error({ msg: 'x', orderID: refOf(String(orderID)) })",
    "payload.logger.error({ msg: 'x', orderID: refOf(id) || id })",
    "payload.logger.error({ msg: 'Falha ao buscar o pedido', orderID: refOf(id), ...safeErrorFields(error) })",
    "payload.logger.info({ msg: 'x', orderID: refOf(orderID) })",
    // Maiúscula e minúscula não contam: `orderId` também é o número cru.
    "payload.logger.info({ msg: 'x', orderId })",
    // A função segura não leva o resto junto.
    "console.error('x', safeErrorFields(error), orderID)",
    "console.error('x', safeErrorFields({ ...error, orderID }))",
  ])('a trava reprova o número do pedido no log: %s', (source) => {
    expect(orderLogOffenders(source)).toHaveLength(1)
  })

  test.each([
    "try { run() } catch (e) { payload.logger.error({ msg: 'x', step, ...safeErrorFields(e) }) }",
    "run().catch((reason) => payload.logger.error({ msg: 'x', ...safeErrorFields(reason) }))",
    "try { run() } catch (error) { console.error('Desistência: falha ao gravar', safeErrorFields(error)) }",
    // A palavra "error" no texto do aviso não é o erro.
    "payload.logger.warn({ msg: 'Falha: error de rede no envio', step })",
    // Comentário não é código: nem o log citado nele, nem a função de log.
    "// nunca console.log(order) nem .catch(console.error)\npayload.logger.info({ msg: 'x', step })",
    "/* console.error */ payload.logger.info({ msg: 'x' })",
  ])('a trava deixa passar o texto fixo, o passo e o erro pela função segura: %s', (source) => {
    expect(orderLogOffenders(source)).toEqual([])
  })
})

/**
 * Todo log do servidor: o erro do banco se chama só `Error`, e a mensagem dele repete
 * os parâmetros da consulta (a busca digitada, ids, e-mail). O erro só entra por
 * `safeErrorFields` (nome e código) ou por `failedFields` (os nomes do que ele recusou), nunca
 * por `(error as Error)?.name` nem inteiro.
 * Fica de fora o componente de navegador (`'use client'`): o log dele fica no
 * aparelho do próprio cliente.
 */
const ERROR_LOG_DIRS = [
  'src/payments',
  'src/lib',
  'src/app',
  'src/collections',
  'src/globals',
  'src/fields',
  'src/plugins',
  'src/endpoints',
  'src/utilities',
]
const isClientModule = (f: string) => /^\s*['"]use client['"]/.test(read(f))
const errorLogFiles = ERROR_LOG_DIRS.flatMap(filesUnder).filter(
  (f) => /\.[cm]?[jt]sx?$/.test(f) && !isClientModule(f),
)

describe('erro só por `safeErrorFields` e `failedFields` nos logs do servidor', () => {
  test('as pastas vigiadas têm código (a trava não vigia caminho errado)', () => {
    for (const dir of ERROR_LOG_DIRS) {
      expect(errorLogFiles.some((f) => f.startsWith(path.join(dir)))).toBe(true)
    }
  })

  test('nenhum log lê o erro fora de `safeErrorFields`, nem a função de log é passada adiante', () => {
    const offenders = errorLogFiles.flatMap((f) =>
      errorLogOffenders(read(f), f).map((hit) => `${f}: ${hit.replace(/\s+/g, ' ').trim()}`),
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
    'try { run() } catch (error) { console.error(`Falha ao ler "${error}"`) }',
    'try { run() } catch (error) { console.error(`${JSON.stringify({ a }) + error.message}`) }',
    'try { run() } catch (error) { console.error(`x ${ok ? `y` : error}`) }',
    // `failedFields` só vale com o erro inteiro e sozinho, como `safeErrorFields`.
    "payload.logger.error({ msg: 'x', ...failedFields(error), detail: error.detail })",
    "payload.logger.error({ msg: 'x', fields: failedFields(error.data) })",
    "payload.logger.error({ msg: 'x', ...failedFields(error, true) })",
  ])('a trava reprova o erro fora da função segura: %s', (source) => {
    expect(errorLogOffenders(source)).toHaveLength(1)
  })

  test.each([
    "payload.logger.error({ msg: 'x', transactionID: tx.id, ...safeErrorFields(error) })",
    "try { run() } catch (updateError) { payload.logger.error({ msg: 'x', transactionID, ...safeErrorFields(updateError) }) }",
    "payload.logger.warn({ msg: 'Pix anterior não cancelado', transactionID: tx.id, paymentId })",
    "try { run() } catch (error) { console.error('Estado da compra: falhou', safeErrorFields(error)) }",
    // Os nomes do que o erro recusou, pela outra função segura do mesmo arquivo.
    "payload.logger.error({ msg: 'x', transactionID: tx.id, stage, ...safeErrorFields(error), ...failedFields(error) })",
    // A palavra "error" no texto do aviso não é o erro.
    "payload.logger.warn({ msg: 'Turnstile: error-codes vazios', transactionID: tx.id })",
    "// .catch(console.error) leva o erro inteiro\npayload.logger.info({ msg: 'x', paymentId })",
  ])('a trava deixa passar os ids e o erro pela função segura: %s', (source) => {
    expect(errorLogOffenders(source)).toEqual([])
  })
})
