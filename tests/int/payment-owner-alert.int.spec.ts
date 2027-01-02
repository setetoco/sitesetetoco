// @vitest-environment node
import { createLocalReq, getPayload, type Payload } from 'payload'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest'

import {
  CUSTOMER_WITHDRAWAL_TASK,
  OTHER_PIX_TASK,
  OWNER_ALERT_TASK,
  PAYMENT_QUEUE,
} from '@/payments/jobs/names'
import { CHECKED_MONEY_ADVICE, HELD_MONEY_ADVICE, WITHDRAWAL_ADVICE } from '@/lib/orderIssue'
import { OWNER_ALERTS, queueOwnerAlert, sendOwnerAlert } from '@/payments/jobs/ownerAlert'
import config from '@/payload.config'

import { deleteDocsCreatedSince } from '../helpers/cleanup'
import { clearPaymentJobs, queuedOwnerAlerts } from '../helpers/paymentQueue'

/**
 * Parte 2.5 do checkout: o aviso ao dono por e-mail (tarefa `avisoAoDono` da fila do
 * pagamento). Só ids e links do painel, nunca dado do cliente.
 */
let payload: Payload
let realFind: Payload['find']
const startedAt = new Date()
const stamp = startedAt.getTime()
const ADMIN_EMAIL = `dono-aviso-${stamp}@exemplo.com.br`
/** A tarefa da fila que manda o aviso: entra na chave que evita o e-mail em dobro. */
const JOB = 77
type Sent = { to: string; subject: string; text: string; headers?: Record<string, string> }

beforeAll(async () => {
  payload = await getPayload({ config })
  realFind = payload.find.bind(payload)
  await payload.create({
    collection: 'users',
    data: { email: ADMIN_EMAIL, password: 'senha-longa-do-dono-de-teste', roles: ['admin'] },
  })
})

afterAll(async () => {
  await deleteDocsCreatedSince(startedAt)
})

beforeEach(() => clearPaymentJobs(payload))
// O aviso vai a todo admin do banco. Aqui, só às contas deste arquivo: o admin que sobrou de uma
// rodada interrompida não entra na conta.
beforeEach(() => {
  const ours = { email: { like: `-aviso-${stamp}@` } }
  vi.spyOn(payload, 'find').mockImplementation(((args: Parameters<Payload['find']>[0]) =>
    realFind(
      args.collection === 'users' ? { ...args, where: { and: [args.where ?? {}, ours] } } : args,
    )) as Payload['find'])
})
afterEach(() => vi.restoreAllMocks())

/** O e-mail que o aviso mandou (o adaptador dos testes não envia nada). */
function captureEmail() {
  return vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined as never)
}

describe('o e-mail do aviso', () => {
  test('pedido pago sem estoque: vai ao admin, com o que fazer e os links do painel, sem dado do cliente', async () => {
    const send = captureEmail()
    await sendOwnerAlert(
      await createLocalReq({}, payload),
      {
        kind: 'sem-estoque',
        order: 41,
        transaction: 52,
        payment: 'ORD123',
      },
      JOB,
    )
    expect(send).toHaveBeenCalledTimes(1)
    const message = send.mock.calls[0]![0] as Sent
    expect(message.to).toBe(ADMIN_EMAIL)
    expect(message.subject).toBe(`Loja 7 Toco: ${OWNER_ALERTS['sem-estoque'].subject}`)
    expect(message.text).toContain(OWNER_ALERTS['sem-estoque'].body)
    // O texto do dono, inteiro: o mesmo que o alerta do pedido diz no painel.
    expect(OWNER_ALERTS['sem-estoque'].body).toBe(
      'Um pagamento foi aprovado, mas faltou estoque de algum item. O pedido foi criado com a marca "sem estoque — reembolsar", e nenhum item dele foi baixado do estoque. Confira o pedido. Se não tiver como enviar, reembolse no painel do Mercado Pago. Se for enviar, tire do estoque as unidades de cada item, em "Ajustar estoque". No item que faltou, some antes as unidades que você achou.',
    )
    expect(message.text).toMatch(/Pedido nº 41: http\S+\/admin\/collections\/orders\/41/)
    expect(message.text).toMatch(/Tentativa nº 52: http\S+\/admin\/collections\/transactions\/52/)
    expect(message.text).toContain('Pagamento no Mercado Pago: ORD123')
    expect(message.text).not.toMatch(/@/)
  })

  test('total pago diferente: o e-mail traz o valor da compra e o total pago, em reais', async () => {
    const send = captureEmail()
    await sendOwnerAlert(
      await createLocalReq({}, payload),
      {
        kind: 'total-pago-diferente',
        order: 41,
        amount: 5780,
        paid: 5781,
      },
      JOB,
    )
    const { text } = send.mock.calls[0]![0] as { text: string }
    expect(text).toMatch(/Valor da compra: R\$\s57,80\n/u)
    expect(text).toMatch(/Total pago no Mercado Pago: R\$\s57,81\n/u)
  })

  test('aviso sem número: o texto e a assinatura, sem linhas em branco sobrando', async () => {
    const send = captureEmail()
    await sendOwnerAlert(await createLocalReq({}, payload), { kind: 'sem-ip' }, JOB)
    const { text } = send.mock.calls[0]![0] as { text: string }
    expect(text).toBe(`${OWNER_ALERTS['sem-ip'].body}\n\nAviso automático da Loja 7 Toco.`)
  })

  // Os alarmes saem no máximo 1 vez por hora (`alarmOwner`): o texto diz isso (D-0058).
  test.each(['sem-ip', 'mp-conta', 'recusas-loja', 'senhas-erradas'] as const)(
    'o alarme %s diz que volta no máximo 1 vez por hora',
    (kind) => {
      expect(OWNER_ALERTS[kind].body).toMatch(/Este aviso volta no máximo 1 vez por hora\.$/)
    },
  )

  // O final é o texto do dono, igual ao do alerta do painel: o do valor diferente reembolsa só
  // depois de conferir (31/12/2026), o do aprovado sem pedido como sempre (26/12/2026).
  test.each([
    ['aprovado-sem-pedido', HELD_MONEY_ADVICE],
    ['valor-diferente', CHECKED_MONEY_ADVICE],
  ] as const)(
    'dinheiro sem pedido (%s): manda conferir no Mercado Pago e termina com o texto do dono',
    (kind, advice) => {
      const { body } = OWNER_ALERTS[kind]
      expect(body).toContain('Confira no painel do Mercado Pago')
      expect(body.endsWith(`. ${advice}`)).toBe(true)
      expect(HELD_MONEY_ADVICE).toBe(
        'A conta da cliente pode estar sem conseguir comprar. Reembolse o valor inteiro no Mercado Pago, e a loja libera sozinha.',
      )
    },
  )

  // Textos escolhidos pelo Claude a pedido do dono (30/12/2026).
  test.each([
    [
      'cartao-em-analise',
      'cartão em análise há mais de 48 h',
      'Um pagamento com cartão está em análise no Mercado Pago há mais de 48 h, e o Mercado Pago não deixou a loja cancelar. A cliente já pode pagar de novo. Se os dois forem aprovados, devolva um pelo painel do Mercado Pago.',
    ],
    [
      'cartao-parado',
      'cartão parado no Mercado Pago',
      'Um pagamento com cartão está parado no Mercado Pago há mais de 1 hora, e a loja não conseguiu cancelar. Enquanto isso, a cliente não consegue comprar. Confira no painel do Mercado Pago.',
    ],
    [
      'cartao-sem-conferencia',
      'pagamento com cartão que a loja não consegue conferir',
      'Um pagamento com cartão está numa situação que a loja não reconhece há mais de 1 hora. Enquanto isso, a cliente não consegue comprar. Confira no painel do Mercado Pago.',
    ],
  ] as const)('cartão aberto (%s): assunto e texto', (kind, subject, body) => {
    expect(OWNER_ALERTS[kind]).toEqual({ subject, body })
  })

  // O valor que a loja não leu pode ser de uma venda certa: nunca o texto que manda reembolsar.
  test('valor que a loja não conseguiu ler: manda conferir antes de reembolsar, sem o texto do dinheiro sem pedido', () => {
    const { subject, body } = OWNER_ALERTS['valor-ilegivel']
    expect(subject).toBe('pagamento com valor que a loja não conseguiu ler')
    expect(body).toContain('não reembolse antes de conferir')
    expect(body).not.toContain(HELD_MONEY_ADVICE)
  })

  // Texto do dono (29/12/2026). O assunto não é o do "aprovado sem pedido", que manda reembolsar.
  test('pedido não criado: manda esperar e conferir, com a tentativa e o pagamento, sem dado da cliente', async () => {
    const send = captureEmail()
    await sendOwnerAlert(
      await createLocalReq({}, payload),
      {
        kind: 'pedido-nao-criado',
        transaction: 52,
        payment: 'ORD123',
      },
      JOB,
    )
    const message = send.mock.calls[0]![0] as Sent
    expect(message.to).toBe(ADMIN_EMAIL)
    expect(message.subject).toBe(
      'Loja 7 Toco: a loja não conseguiu criar o pedido de um pagamento aprovado',
    )
    expect(message.subject).not.toBe(`Loja 7 Toco: ${OWNER_ALERTS['aprovado-sem-pedido'].subject}`)
    expect(message.text.split('\n')).toEqual([
      'O Mercado Pago aprovou um pagamento há mais de 30 minutos, mas a loja não conseguiu criar o pedido, e a cliente ainda não vê a compra confirmada. A loja continua tentando sozinha. Veja se o pedido já apareceu no painel. Se não, confira o pagamento no painel do Mercado Pago e avise quem mantém o código da loja: a falha está no registro do servidor. Não reembolse antes de conferir.',
      '',
      expect.stringMatching(/^Tentativa nº 52: http\S+\/admin\/collections\/transactions\/52$/),
      'Pagamento no Mercado Pago: ORD123',
      '',
      'Aviso automático da Loja 7 Toco.',
    ])
    expect(message.text).not.toMatch(/@/)
  })

  // Texto do dono (24/12/2026; D-0117).
  test('estorno ou contestação sem pedido: diz quando a cliente está sem comprar e o que fazer', () => {
    expect(OWNER_ALERTS['estorno-sem-pedido'].body).toBe(
      'Um pagamento que não tem pedido na loja foi devolvido, inteiro ou em parte, ou foi contestado no Mercado Pago. Confira a tentativa e o pagamento no painel do Mercado Pago. Se só uma parte foi devolvida, a conta da cliente pode estar sem conseguir comprar: devolva o resto no Mercado Pago, e a loja libera sozinha. Se foi contestado, a cliente pode comprar normalmente; se o pagamento voltar a aprovado, a loja avisa você de novo.',
    )
  })

  // O que decide cobrança não se preenche à mão (D-0100): nenhum aviso de dinheiro manda fazer
  // isso. Os do frete mandam: o CEP de origem e as medidas do produto são do dono.
  const OWNER_FILLS = ['frete-sem-origem', 'produto-sem-medidas', 'variacao-sem-medidas']
  test('nenhum aviso de dinheiro manda preencher campo', () => {
    for (const [kind, { body }] of Object.entries(OWNER_ALERTS)) {
      if (!OWNER_FILLS.includes(kind)) expect(body).not.toMatch(/preench/i)
    }
  })

  // Textos do dono (29/12/2026). 1 vez por dia, e não por hora: o Resend manda 100 e-mails por dia.
  test('frete parado: os textos do dono, cada um com "1 vez por dia"', () => {
    const DAILY = 'Este aviso volta no máximo 1 vez por dia.'
    expect(OWNER_ALERTS['frete-token']).toEqual({
      subject: 'o frete da loja parou',
      body: `O Melhor Envio recusou a chave de acesso da loja (o token), vencida ou trocada. Enquanto isso durar, nenhuma cliente consegue calcular o frete nem comprar. Gere um token novo no painel do Melhor Envio e atualize na hospedagem. ${DAILY}`,
    })
    expect(OWNER_ALERTS['frete-sem-origem']).toEqual({
      subject: 'o frete da loja parou',
      body: `O CEP de origem não está preenchido no painel, em Frete. Enquanto isso durar, nenhuma cliente consegue calcular o frete nem comprar. ${DAILY}`,
    })
    expect(OWNER_ALERTS['frete-limite']).toEqual({
      subject: 'o frete da loja parou',
      body: `O Melhor Envio está recusando as cotações da loja. Enquanto durar, o frete não é calculado. Confira o painel do Melhor Envio. ${DAILY}`,
    })
    expect(OWNER_ALERTS['produto-sem-medidas']).toEqual({
      subject: 'produto sem peso ou medidas',
      body: `O produto nº {numero} está publicado sem peso ou medidas. Quem o coloca no carrinho não consegue calcular o frete. Preencha o grupo Envio no painel. ${DAILY}`,
    })
    expect(OWNER_ALERTS['variacao-sem-medidas']).toEqual({
      subject: 'produto sem peso ou medidas',
      body: `A variação nº {numero} está publicada sem peso ou medidas. Quem a coloca no carrinho não consegue calcular o frete. Preencha o grupo Envio no painel. ${DAILY}`,
    })
  })

  test('produto sem medidas: o e-mail diz o número do produto e leva ao painel dele', async () => {
    const send = captureEmail()
    await sendOwnerAlert(
      await createLocalReq({}, payload),
      {
        kind: 'produto-sem-medidas',
        product: 12,
      },
      JOB,
    )
    const { subject, text } = send.mock.calls[0]![0] as { subject: string; text: string }
    expect(subject).toBe('Loja 7 Toco: produto sem peso ou medidas')
    expect(text).toMatch(/^O produto nº 12 está publicado sem peso ou medidas\. /)
    expect(text).toMatch(/\nProduto nº 12: http\S+\/admin\/collections\/products\/12\n/)
    expect(text).not.toContain('{')
  })

  test('variação sem medidas: o número da variação no texto, e os links dela e do produto', async () => {
    const send = captureEmail()
    await sendOwnerAlert(
      await createLocalReq({}, payload),
      {
        kind: 'variacao-sem-medidas',
        product: 12,
        variant: 34,
      },
      JOB,
    )
    const { text } = send.mock.calls[0]![0] as { text: string }
    expect(text).toMatch(/^A variação nº 34 está publicada sem peso ou medidas\. /)
    expect(text).toMatch(/\nProduto nº 12: http\S+\/admin\/collections\/products\/12\n/)
    expect(text).toMatch(/\nVariação nº 34: http\S+\/admin\/collections\/variants\/34\n/)
    expect(text).not.toContain('{')
  })

  test('nenhum outro aviso tem marca de número para trocar', () => {
    for (const [kind, { body }] of Object.entries(OWNER_ALERTS)) {
      const marked = kind === 'produto-sem-medidas' || kind === 'variacao-sem-medidas'
      expect(body.includes('{numero}')).toBe(marked)
    }
  })

  // Texto do dono (item 7): não enviar o pedido que ainda não saiu.
  test('desistência: diz para não enviar, e o que fazer se já enviou', () => {
    expect(WITHDRAWAL_ADVICE).toBe(
      'Se ainda não enviou o pedido, não envie: reembolse o valor inteiro no painel do Mercado Pago. Se já enviou, confira se está dentro dos 7 dias a partir do recebimento, combine a devolução com ela (o frete da volta é da loja) e reembolse no painel do Mercado Pago. O estoque não volta sozinho: ajuste quando o produto voltar.',
    )
    expect(OWNER_ALERTS.desistencia.body).toBe(
      `Uma cliente pediu, pela loja, a desistência de um pedido (direito de arrependimento). A loja manda a ela a confirmação por e-mail. ${WITHDRAWAL_ADVICE}`,
    )
  })

  test.each(Object.keys(OWNER_ALERTS))('cada aviso tem assunto e texto (%s)', (kind) => {
    const alert = OWNER_ALERTS[kind as keyof typeof OWNER_ALERTS]
    expect(alert.subject.length).toBeGreaterThan(5)
    expect(alert.body.length).toBeGreaterThan(20)
  })

  test('sem conta de admin: falha (a fila tenta de novo), nada enviado', async () => {
    const send = captureEmail()
    vi.spyOn(payload, 'find').mockImplementation(((args: Parameters<Payload['find']>[0]) =>
      args.collection === 'users'
        ? Promise.resolve({ docs: [], totalDocs: 0 } as never)
        : realFind(args)) as Payload['find'])
    await expect(
      sendOwnerAlert(await createLocalReq({}, payload), { kind: 'contestado', order: 1 }, JOB),
    ).rejects.toThrow('Aviso ao dono: nenhuma conta de admin')
    expect(send).not.toHaveBeenCalled()
  })
})

// B2 (P-2473): um endereço recusado não derruba o aviso das outras contas.
describe('um e-mail por conta de admin', () => {
  const SECOND = `dono2-aviso-${stamp}@exemplo.com.br`
  let second: number
  beforeAll(async () => {
    second = (
      await payload.create({
        collection: 'users',
        data: { email: SECOND, password: 'senha-longa-do-dono-de-teste', roles: ['admin'] },
      })
    ).id
  })
  afterAll(async () => {
    await payload.delete({ collection: 'users', id: second })
  })
  const alert = async (job = JOB) =>
    sendOwnerAlert(await createLocalReq({}, payload), { kind: 'contestado', order: 1 }, job)
  const sentTo = (send: ReturnType<typeof captureEmail>) =>
    send.mock.calls.map(([message]) => (message as Sent).to)

  test('cada conta de admin recebe a sua mensagem, nunca a lista das outras; a cliente, nenhuma', async () => {
    const customer = await payload.create({
      collection: 'users',
      data: {
        email: `cliente-aviso-${stamp}@exemplo.com.br`,
        password: 'senha-longa-da-cliente-de-teste',
        roles: ['customer'],
      },
    })
    onTestFinished(async () => {
      await payload.delete({ collection: 'users', id: customer.id })
    })
    const send = captureEmail()
    await alert()
    expect(sentTo(send).sort()).toEqual([ADMIN_EMAIL, SECOND].sort())
  })

  test.each([ADMIN_EMAIL, SECOND])(
    'uma recusada (%s): a outra recebe, a tarefa termina, e o log diz só o número da conta',
    async (refused) => {
      const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
      const send = vi
        .spyOn(payload, 'sendEmail')
        .mockImplementation((message) =>
          (message as Sent).to === refused
            ? Promise.reject(Object.assign(new Error(`recusado ${refused}`), { code: 'http_422' }))
            : Promise.resolve(undefined as never),
        )
      await expect(alert()).resolves.toBeUndefined()
      expect(sentTo(send)).toHaveLength(2)
      const logged = JSON.stringify(error.mock.calls)
      expect(error).toHaveBeenCalledTimes(1)
      expect(error.mock.calls[0]![0]).toMatchObject({
        msg: 'Aviso ao dono: o e-mail a uma conta de admin falhou',
        kind: 'contestado',
        userID: expect.any(Number),
        code: 'http_422',
      })
      expect(logged).not.toContain('@')
    },
  )

  // A falha que passa não pode custar o aviso a uma conta: a chave evita o e-mail em dobro na outra.
  test.each(['http_429', 'http_503', 'sem_resposta', undefined])(
    'uma falhou por causa que passa (%s): a outra recebe, e a fila tenta de novo',
    async (code) => {
      vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
      const send = vi
        .spyOn(payload, 'sendEmail')
        .mockImplementation((message) =>
          (message as Sent).to === ADMIN_EMAIL
            ? Promise.reject(Object.assign(new Error('falhou'), { code }))
            : Promise.resolve(undefined as never),
        )
      await expect(alert()).rejects.toThrow('Aviso ao dono: um e-mail não saiu')
      expect(sentTo(send).sort()).toEqual([ADMIN_EMAIL, SECOND].sort())
    },
  )

  test('todas recusadas: falha, e a fila tenta de novo', async () => {
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const send = vi.spyOn(payload, 'sendEmail').mockRejectedValue(new Error('Resend fora'))
    await expect(alert()).rejects.toThrow('Aviso ao dono: nenhum e-mail saiu')
    expect(send).toHaveBeenCalledTimes(2)
  })

  // B1: a nova tentativa da fila leva a mesma chave, e o Resend não entrega de novo.
  test('a chave anti-repetição: a mesma na nova tentativa, outra por conta e por tarefa', async () => {
    const send = captureEmail()
    await alert(77)
    await alert(77)
    await alert(78)
    const keys = send.mock.calls.map(([message]) => {
      const { to, headers } = message as Sent
      return { to, key: headers?.['Idempotency-Key'] }
    })
    // O Resend aceita até 256, e o adaptador ainda junta a barra e o resumo (65).
    expect(keys.every(({ key }) => !!key && key.length <= 191 && !key.includes('@'))).toBe(true)
    const of = (to: string) => keys.filter((sent) => sent.to === to).map(({ key }) => key)
    for (const to of [ADMIN_EMAIL, SECOND]) {
      const [first, retry, other] = of(to)
      expect(retry).toBe(first)
      expect(other).not.toBe(first)
    }
    expect(of(ADMIN_EMAIL)[0]).not.toBe(of(SECOND)[0])
  })
})

// B3 (texto 2 do item 7): o dono e a cliente chamam o pedido pelo mesmo nome.
describe('o nome do pedido no aviso', () => {
  const orderLine = (send: ReturnType<typeof captureEmail>) =>
    (send.mock.calls[0]![0] as Sent).text.split('\n').find((line) => line.startsWith('Pedido '))

  test('com o código do pedido, o mesmo da cliente, e o número', async () => {
    const order = await payload.create({
      collection: 'orders',
      data: { items: [], amount: 1000, currency: 'BRL', status: 'processing' } as never,
      context: { disableRevalidate: true },
    })
    const send = captureEmail()
    await sendOwnerAlert(
      await createLocalReq({}, payload),
      { kind: 'contestado', order: order.id },
      JOB,
    )
    expect(order.code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{4}$/)
    expect(orderLine(send)).toMatch(
      new RegExp(
        `^Pedido ${order.code} \\(nº ${order.id}\\): http\\S+/admin/collections/orders/${order.id}$`,
      ),
    )
  })

  test('sem conseguir ler o código: o e-mail sai como antes, só com o número', async () => {
    vi.spyOn(payload.logger, 'error').mockImplementation(() => undefined)
    const findOne = payload.db.findOne.bind(payload.db)
    vi.spyOn(payload.db, 'findOne').mockImplementation(((args: Parameters<typeof findOne>[0]) =>
      args.collection === 'orders'
        ? Promise.reject(new Error('banco fora'))
        : findOne(args)) as typeof findOne)
    const send = captureEmail()
    await sendOwnerAlert(await createLocalReq({}, payload), { kind: 'contestado', order: 41 }, JOB)
    expect(orderLine(send)).toMatch(/^Pedido nº 41: http/)
  })
})

describe('a tarefa na fila', () => {
  test('enfileirada e rodada: manda o e-mail e sai da fila', async () => {
    const send = captureEmail()
    const req = await createLocalReq({}, payload)
    await queueOwnerAlert(req, { kind: 'contestado', order: 7, transaction: 8 })
    expect(await queuedOwnerAlerts(payload)).toEqual([
      { kind: 'contestado', order: 7, transaction: 8 },
    ])
    await payload.jobs.run({ queue: PAYMENT_QUEUE })
    expect(send).toHaveBeenCalledTimes(1)
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('falha ao enfileirar fora de uma transação: só o erro no log, nada sobe', async () => {
    vi.spyOn(payload.jobs, 'queue').mockRejectedValue(new Error('banco fora'))
    const error = vi.spyOn(payload.logger, 'error')
    await expect(
      queueOwnerAlert(await createLocalReq({}, payload), {
        kind: 'aprovado-sem-pedido',
        payment: 'ORD9',
      }),
    ).resolves.toBeUndefined()
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Aviso ao dono: falha ao enfileirar',
        kind: 'aprovado-sem-pedido',
      }),
    )
  })

  test('com 5 tentativas e espera crescente', () => {
    const task = payload.config.jobs.tasks?.find((t) => t.slug === OWNER_ALERT_TASK)
    expect(task?.retries).toEqual({ attempts: 5, backoff: { type: 'exponential', delay: 60_000 } })
  })
})

describe('a fila desiste de cancelar os outros Pix (P-1157)', () => {
  const onFail = () => {
    const task = payload.config.jobs.tasks?.find((t) => t.slug === OTHER_PIX_TASK)
    return task!.onFail!
  }

  test('na última tentativa: o aviso ao dono entra na fila', async () => {
    const req = await createLocalReq({}, payload)
    await onFail()({
      input: { cart: 3, paid: 4 },
      job: {} as never,
      req,
      taskStatus: { totalTried: 5 } as never,
    })
    // Só o carrinho: o `paid` pode ser o próprio Pix aberto (`cancelPurchasedPix`).
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'pix-aberto', cart: 3 }])
  })

  // A tarefa do Pix antigo de um checkout mudado (`only`, do `pix-aberto`): o carrinho NÃO foi
  // pago; o aviso é outro, com o texto do dono (17/12/2026).
  test('Pix antigo de um checkout mudado (`only`): o aviso do Pix antigo, nunca o de "carrinho já pago"', async () => {
    const req = await createLocalReq({}, payload)
    await onFail()({
      input: { cart: 3, paid: 4, only: 4 },
      job: {} as never,
      req,
      taskStatus: { totalTried: 5 } as never,
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'pix-antigo-aberto', cart: 3 }])
    expect(OWNER_ALERTS['pix-antigo-aberto']).toEqual({
      subject: 'Pix antigo de um carrinho ficou aberto',
      body: 'O checkout de um carrinho mudou (entrega, itens ou preço) depois de gerar um Pix, e a loja não conseguiu cancelar o Pix antigo no Mercado Pago. Confira no painel.',
    })
  })

  test('nas tentativas do meio: nada (a fila ainda tenta de novo)', async () => {
    const req = await createLocalReq({}, payload)
    await onFail()({
      input: { cart: 3, paid: 4 },
      job: {} as never,
      req,
      taskStatus: { totalTried: 2 } as never,
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })
})

describe('a fila desiste de confirmar a desistência à cliente (Decreto 7.962, art. 5º, § 4º)', () => {
  const onFail = () => {
    const task = payload.config.jobs.tasks?.find((t) => t.slug === CUSTOMER_WITHDRAWAL_TASK)
    return task!.onFail!
  }

  test('na última tentativa: o aviso ao dono entra na fila, só com o número do pedido', async () => {
    const req = await createLocalReq({}, payload)
    await onFail()({
      input: { order: 41 },
      job: {} as never,
      req,
      taskStatus: { totalTried: 5 } as never,
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([{ kind: 'desistencia-sem-email', order: 41 }])
  })

  test('nas tentativas do meio: nada (a fila ainda tenta de novo)', async () => {
    const req = await createLocalReq({}, payload)
    await onFail()({
      input: { order: 41 },
      job: {} as never,
      req,
      taskStatus: { totalTried: 2 } as never,
    })
    expect(await queuedOwnerAlerts(payload)).toEqual([])
  })

  test('o aviso diz o que fazer: confirmar à cliente por fora', () => {
    const { subject, body } = OWNER_ALERTS['desistencia-sem-email']
    expect(subject).toBe('confirmação da desistência não chegou à cliente')
    expect(body).toBe(
      'A loja não conseguiu enviar à cliente, depois de várias tentativas, o e-mail que confirma a desistência dela (a lei pede a confirmação na hora). Abra o pedido e, no campo Cliente, abra a conta dela para ver o e-mail (o celular está em Contato, no pedido) e confirme a ela, por e-mail, que a desistência foi recebida, com a data e a hora do alerta no topo do pedido.',
    )
  })
})
