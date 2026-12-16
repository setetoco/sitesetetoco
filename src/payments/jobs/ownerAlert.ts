import type { PayloadRequest, TaskConfig } from 'payload'

import { brand } from '@/lib/brand'
import { safeErrorFields } from '@/lib/safeErrorFields'

import { OWNER_ALERT_TASK, PAYMENT_QUEUE } from './names'
import { markPaymentWork } from './queued'

/**
 * O aviso ao dono por e-mail (D-0045, P-1129, P-1139): o alerta de dinheiro que não pode ficar
 * só no log. Vai pela fila do pagamento, gravado na mesma transação do que o causou (pedido sem
 * estoque, pagamento em dobro, estorno, contestação, aprovado sem pedido). O texto diz o que
 * houve e o que fazer; o e-mail leva só números e links do painel, nunca dado do cliente.
 */
export const OWNER_ALERTS = {
  'sem-estoque': {
    subject: 'pedido pago sem estoque',
    body: 'Um pagamento foi aprovado, mas faltou estoque de algum item. O pedido foi criado com a marca "sem estoque — reembolsar". Confira o pedido e, se não tiver como enviar, reembolse no painel do Mercado Pago.',
  },
  'pagamento-em-dobro': {
    subject: 'carrinho pago duas vezes',
    body: 'O mesmo carrinho foi pago duas vezes. O segundo pedido foi criado com a marca "pagamento em dobro — reembolsar", sem baixar o estoque. Reembolse esse pagamento no painel do Mercado Pago.',
  },
  estornado: {
    subject: 'pagamento estornado',
    body: 'O Mercado Pago estornou o pagamento inteiro de um pedido. Não envie o pedido; se já enviou, confira no painel do Mercado Pago. O estoque não voltou sozinho.',
  },
  'estorno-parcial': {
    subject: 'pagamento com estorno parcial',
    body: 'O Mercado Pago devolveu parte do pagamento de um pedido. Confira no painel do Mercado Pago o que foi devolvido antes de enviar.',
  },
  contestado: {
    subject: 'pagamento contestado',
    body: 'O pagamento de um pedido foi contestado no cartão. Não envie o pedido até conferir a contestação no painel do Mercado Pago.',
  },
  'estorno-sem-pedido': {
    subject: 'estorno ou contestação sem pedido',
    body: 'O Mercado Pago estornou ou contestou um pagamento que não tem pedido na loja. Confira a tentativa e o pagamento no painel do Mercado Pago.',
  },
  'aprovado-sem-pedido': {
    subject: 'pagamento aprovado sem pedido',
    body: 'O Mercado Pago aprovou um pagamento, mas a loja não criou pedido: a tentativa já estava encerrada, ou o pagamento não tem tentativa na loja. Confira no painel do Mercado Pago e reembolse, ou combine o pedido com a cliente.',
  },
  'valor-diferente': {
    subject: 'pagamento com valor diferente',
    body: 'O Mercado Pago aprovou um pagamento com valor ou moeda diferente da tentativa. A loja não criou pedido. Confira no painel do Mercado Pago e reembolse.',
  },
  'cartao-em-analise': {
    subject: 'cartão em análise há mais de 48 h',
    body: 'Um pagamento com cartão está em análise no Mercado Pago há mais de 48 h, e o Mercado Pago não deixou a loja cancelar. Enquanto ele não sair da análise, a cliente não consegue pagar o mesmo carrinho com Pix. Confira no painel do Mercado Pago.',
  },
  desistencia: {
    subject: 'cliente desistiu da compra',
    body: 'Uma cliente pediu, pela loja, a desistência de um pedido (direito de arrependimento). A loja manda a ela a confirmação por e-mail. Confira se está dentro dos 7 dias a partir do recebimento, combine a devolução com ela (o frete da volta é da loja) e reembolse no painel do Mercado Pago. O estoque não volta sozinho: ajuste quando o produto voltar.',
  },
  'desistencia-sem-email': {
    subject: 'confirmação da desistência não chegou à cliente',
    body: 'A loja não conseguiu enviar à cliente, depois de várias tentativas, o e-mail que confirma a desistência dela (a lei pede a confirmação na hora). Abra o pedido, veja a cliente e confirme a ela, por e-mail, que a desistência foi recebida, com a data e a hora do alerta no topo do pedido.',
  },
  // Provisórios até o lote de textos da parte 6 (passo 13): `sem-ip`, `mp-conta`,
  // `recusas-loja` e `senhas-erradas`. Os números (15, 30) são os de `LIMITS`
  // (src/lib/rateLimit/index.ts): mudou lá, mudar aqui.
  'sem-ip': {
    subject: 'a loja está recusando pedidos sem o IP do cliente',
    body: 'A loja recebeu pedidos sem o cabeçalho com o IP do cliente e os recusou: sem ele, os limites contra robôs não funcionam. É configuração da hospedagem: confira se o proxy põe o cabeçalho e se o TRUSTED_IP_HEADER tem o nome dele; se for isso, as clientes não conseguem comprar até a correção. Se o proxy está certo, alguém está chegando direto ao servidor, sem passar por ele: a hospedagem deve fechar esse caminho. Este aviso volta no máximo 1 vez por hora.',
  },
  'mp-conta': {
    subject: 'pagamento indisponível: conta do Mercado Pago não conferida',
    body: 'A loja não conseguiu confirmar que a conta do Mercado Pago é a conta real da loja, e o pagamento ficou indisponível (a vitrine segue no ar). O motivo está no log: conta de teste (confira o MERCADOPAGO_ACCESS_TOKEN na hospedagem: tem de ser o da conta real), resposta estranha ou o Mercado Pago sem responder (aí volta sozinho). A loja confere de novo no primeiro pagamento depois de 1 minuto. Este aviso volta no máximo 1 vez por hora.',
  },
  'recusas-loja': {
    subject: 'muitos cartões recusados na loja',
    body: 'A loja inteira passou de 15 cartões recusados numa hora. Pode ser um robô testando cartões roubados com contas descartáveis. Confira as tentativas recusadas no painel da loja e no do Mercado Pago. Cada conta e cada IP já têm o seu teto; se continuar, avise para fecharmos mais. Este aviso volta no máximo 1 vez por hora.',
  },
  'senhas-erradas': {
    subject: 'muitas senhas erradas numa conta',
    body: 'Um mesmo e-mail recebeu mais de 30 senhas erradas numa hora no login da loja, vindas de vários IPs. Pode ser alguém tentando adivinhar a senha de uma conta (o e-mail pode nem ter conta). Nenhuma conta foi travada (travar deixaria qualquer um bloquear a conta de outra pessoa) e cada IP já tem o seu limite. O log da hora do aviso traz o começo do resumo do e-mail. Se for o e-mail do painel, troque a senha por uma longa. Este aviso volta no máximo 1 vez por hora.',
  },
  'pix-aberto': {
    subject: 'Pix de carrinho já pago ficou aberto',
    body: 'Um carrinho já foi pago, mas a loja não conseguiu cancelar outro Pix dele no Mercado Pago, depois de várias tentativas. Se esse Pix for pago, é cobrança dupla: confira no painel do Mercado Pago e reembolse se for o caso.',
  },
} as const

export type OwnerAlertKind = keyof typeof OWNER_ALERTS

/** O que o aviso aponta: só números da loja e o id do pagamento no MP. */
export type OwnerAlertInput = {
  kind: OwnerAlertKind
  order?: number
  transaction?: number
  cart?: number
  payment?: string
}

/**
 * Manda o e-mail a todas as contas de admin. Sem admin, ou com o envio falhando, lança: a fila
 * tenta de novo.
 */
export async function sendOwnerAlert(req: PayloadRequest, input: OwnerAlertInput): Promise<void> {
  const { payload } = req
  const { docs } = await payload.find({
    collection: 'users',
    where: { roles: { in: ['admin'] } },
    select: { email: true },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    req,
  })
  const to = docs.map((user) => user.email).filter((email): email is string => !!email)
  if (to.length === 0) throw new Error('Aviso ao dono: nenhuma conta de admin')
  const alert = OWNER_ALERTS[input.kind]
  await payload.sendEmail({
    to,
    subject: `${brand.name}: ${alert.subject}`,
    text: alertText(req, alert.body, input),
  })
}

/** O texto do e-mail: o que houve, os links do painel e o id do pagamento no MP. */
function alertText(req: PayloadRequest, body: string, input: OwnerAlertInput): string {
  const { serverURL, routes } = req.payload.config
  const link = (collection: string, id: number) =>
    `${serverURL}${routes.admin}/collections/${collection}/${id}`
  const lines = [
    input.order !== undefined && `Pedido nº ${input.order}: ${link('orders', input.order)}`,
    input.transaction !== undefined &&
      `Tentativa nº ${input.transaction}: ${link('transactions', input.transaction)}`,
    input.cart !== undefined && `Carrinho nº ${input.cart}: ${link('carts', input.cart)}`,
    input.payment && `Pagamento no Mercado Pago: ${input.payment}`,
  ].filter((line): line is string => !!line)
  return [body, '', ...lines, '', `Aviso automático da ${brand.name}.`].join('\n')
}

/**
 * Põe o aviso na fila. Dentro de uma transação do banco (a liquidação), vai junto com ela: se
 * falha, a transação já está perdida no Postgres e o erro sobe (a liquidação é desfeita e o MP
 * reenvia). Fora dela, a falha só vai ao log, com os ids: o que causou o aviso já foi gravado.
 */
export async function queueOwnerAlert(req: PayloadRequest, input: OwnerAlertInput): Promise<void> {
  try {
    await req.payload.jobs.queue({
      task: OWNER_ALERT_TASK,
      queue: PAYMENT_QUEUE,
      input: withoutUndefined(input),
      req,
    })
    markPaymentWork(req)
  } catch (error) {
    if (req.transactionID) throw error
    req.payload.logger.error({
      msg: 'Aviso ao dono: falha ao enfileirar',
      ...input,
      ...safeErrorFields(error),
    })
  }
}

/** A entrada da tarefa sem as chaves vazias (o json gravado fica só com o que existe). */
const withoutUndefined = (input: OwnerAlertInput): OwnerAlertInput =>
  Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as OwnerAlertInput

/** Tentativas da fila depois da 1ª. */
const OWNER_ALERT_ATTEMPTS = 5

export const ownerAlertTask: TaskConfig<typeof OWNER_ALERT_TASK> = {
  slug: OWNER_ALERT_TASK,
  label: 'Avisar o dono por e-mail (alerta de dinheiro)',
  inputSchema: [
    {
      name: 'kind',
      type: 'select',
      required: true,
      options: Object.keys(OWNER_ALERTS),
    },
    { name: 'order', type: 'number' },
    { name: 'transaction', type: 'number' },
    { name: 'cart', type: 'number' },
    { name: 'payment', type: 'text' },
  ],
  // 5 tentativas, de 1 min em diante, dobrando: cobre o Resend fora por uma meia hora.
  retries: { attempts: OWNER_ALERT_ATTEMPTS, backoff: { type: 'exponential', delay: 60_000 } },
  handler: async ({ input, req }) => {
    await sendOwnerAlert(req, input as OwnerAlertInput)
    return { output: {} }
  },
  // A última falha: o aviso não sai. Fica o alerta no log, com os ids (o e-mail não chegou).
  onFail: ({ input, req, taskStatus }) => {
    if ((taskStatus?.totalTried ?? 0) < OWNER_ALERT_ATTEMPTS) return
    req.payload.logger.error({
      msg: 'ALERTA: o aviso ao dono por e-mail falhou de vez: conferir',
      ...(input as OwnerAlertInput),
    })
  },
}
