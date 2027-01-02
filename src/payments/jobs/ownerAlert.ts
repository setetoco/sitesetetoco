import type { Payload, PayloadRequest, TaskConfig } from 'payload'

import { brand } from '@/lib/brand'
import { marksEmailFailure } from '@/lib/emailFailure'
import { sendOnceHeaders } from '@/lib/emailOnce'
import type { AlertLink } from '@/lib/failedAlert'
import { numericDateTime } from '@/lib/dateTimeText'
import { formatBRL } from '@/lib/locale'
import {
  CHARGEBACK_EVIDENCE_ADVICE,
  CHECKED_MONEY_ADVICE,
  HELD_MONEY_ADVICE,
  WITHDRAWAL_ADVICE,
} from '@/lib/orderIssue'
import { safeErrorFields } from '@/lib/safeErrorFields'
import type { Order } from '@/payload-types'

import { OWNER_ALERT_TASK, PAYMENT_QUEUE } from './names'
import { markPaymentWork } from './queued'

/**
 * O aviso ao dono por e-mail (D-0045, P-1129, P-1139): o alerta que não pode ficar só no log, de
 * dinheiro ou do frete parado (`alarmShipping`). Vai pela fila do pagamento, gravado na mesma transação do que o causou (pedido sem
 * estoque, pagamento em dobro, total pago diferente, estorno, contestação, aprovado sem pedido),
 * ou numa transação própria, quando o que o causou foi desfeito (pedido não criado).
 * O texto diz o que houve e o que fazer; o e-mail leva só números e links do painel (e, no total
 * pago diferente, os 2 valores), nunca dado do cliente.
 */
/** O fim dos avisos que saem no máximo 1 vez por hora (`alarmOwner`). */
const HOURLY = 'Este aviso volta no máximo 1 vez por hora.'
/** O fim dos avisos do frete parado, que saem no máximo 1 vez por dia (`alarmShipping`). */
const DAILY = 'Este aviso volta no máximo 1 vez por dia.'
/** No texto do aviso, o lugar do número do produto ou da variação (`alertText`). */
const NUMBER = '{numero}'

export const OWNER_ALERTS = {
  'sem-estoque': {
    subject: 'pedido pago sem estoque',
    // Texto do dono; o alerta do pedido no painel (`StockIssueAlert`) diz o mesmo.
    body: 'Um pagamento foi aprovado, mas faltou estoque de algum item. O pedido foi criado com a marca "sem estoque — reembolsar", e nenhum item dele foi baixado do estoque. Confira o pedido. Se não tiver como enviar, reembolse no painel do Mercado Pago. Se for enviar, tire do estoque as unidades de cada item, em "Ajustar estoque". No item que faltou, some antes as unidades que você achou.',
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
    body: 'O pagamento de um pedido foi contestado no Mercado Pago. Não envie o pedido até conferir a contestação no painel do Mercado Pago. Outro e-mail traz os detalhes (o prazo das provas ou o resultado), ou avisa se a loja não conseguir lê-los.',
  },
  // Texto do dono (24/12/2026; D-0117).
  'estorno-sem-pedido': {
    subject: 'estorno ou contestação sem pedido',
    body: 'Um pagamento que não tem pedido na loja foi devolvido, inteiro ou em parte, ou foi contestado no Mercado Pago. Confira a tentativa e o pagamento no painel do Mercado Pago. Se só uma parte foi devolvida, a conta da cliente pode estar sem conseguir comprar: devolva o resto no Mercado Pago, e a loja libera sozinha. Se foi contestado, a cliente pode comprar normalmente; se o pagamento voltar a aprovado, a loja avisa você de novo.',
  },
  'aprovado-sem-pedido': {
    subject: 'pagamento aprovado sem pedido',
    body: `O Mercado Pago aprovou um pagamento, mas a loja não criou pedido: a tentativa já estava encerrada, ou o pagamento não tem tentativa na loja. Confira no painel do Mercado Pago. ${HELD_MONEY_ADVICE}`,
  },
  // Texto do dono (29/12/2026). Manda esperar e conferir: o assunto não é o do "aprovado sem
  // pedido", que manda reembolsar. O prazo é o de `ORDER_ALERT_AFTER_MS` (settle.ts): mudou lá,
  // mudar aqui, com o OK dele.
  'pedido-nao-criado': {
    subject: 'a loja não conseguiu criar o pedido de um pagamento aprovado',
    body: 'O Mercado Pago aprovou um pagamento há mais de 30 minutos, mas a loja não conseguiu criar o pedido, e a cliente ainda não vê a compra confirmada. A loja continua tentando sozinha. Veja se o pedido já apareceu no painel. Se não, confira o pagamento no painel do Mercado Pago e avise quem mantém o código da loja: a falha está no registro do servidor. Não reembolse antes de conferir.',
  },
  'valor-diferente': {
    subject: 'pagamento com valor diferente',
    // Pode ser uma venda certa: o reembolso, só depois de conferir, como no alerta do painel.
    body: `O Mercado Pago aprovou um pagamento com valor ou moeda diferente da tentativa. A loja não criou pedido. Confira no painel do Mercado Pago. ${CHECKED_MONEY_ADVICE}`,
  },
  // Texto escolhido pelo Claude a pedido do dono e lido por ele (31/12/2026): o valor
  // que a loja não leu pode ser de uma venda certa: o reembolso, só depois de conferir.
  'valor-ilegivel': {
    subject: 'pagamento com valor que a loja não conseguiu ler',
    body: 'O Mercado Pago aprovou um pagamento, mas a loja não conseguiu ler o valor dele e não criou o pedido. Pode ser uma venda certa: não reembolse antes de conferir. Confira o valor no painel do Mercado Pago e avise quem mantém o código da loja.',
  },
  'total-pago-diferente': {
    subject: 'pedido com total pago diferente',
    body: 'Um pedido foi criado de um pagamento cujo total pago no Mercado Pago é diferente do valor da compra na loja (os dois valores estão abaixo). Se o total pago for maior, a cliente pode ter pago juros, mas a loja oferece parcelas sem juros: confira no painel do Mercado Pago e devolva a diferença a ela. Se for menor, confira antes de enviar o pedido. Se o pedido tiver marca no painel (pagamento em dobro ou sem estoque), siga a marca.',
  },
  // Texto escolhido pelo Claude a pedido do dono (30/12/2026):
  // depois das 48 h o cartão não barra mais a compra (D-0107).
  'cartao-em-analise': {
    subject: 'cartão em análise há mais de 48 h',
    body: 'Um pagamento com cartão está em análise no Mercado Pago há mais de 48 h, e o Mercado Pago não deixou a loja cancelar. A cliente já pode pagar de novo. Se os dois forem aprovados, devolva um pelo painel do Mercado Pago.',
  },
  // Textos escolhidos pelo Claude a pedido do dono (30/12/2026). O 1 hora é o
  // `CARD_OPEN_MAX_MS` (paymentCheck.ts): mudou lá, mudar aqui, com o OK dele.
  'cartao-parado': {
    subject: 'cartão parado no Mercado Pago',
    body: 'Um pagamento com cartão está parado no Mercado Pago há mais de 1 hora, e a loja não conseguiu cancelar. Enquanto isso, a cliente não consegue comprar. Confira no painel do Mercado Pago.',
  },
  'cartao-sem-conferencia': {
    subject: 'pagamento com cartão que a loja não consegue conferir',
    body: 'Um pagamento com cartão está numa situação que a loja não reconhece há mais de 1 hora. Enquanto isso, a cliente não consegue comprar. Confira no painel do Mercado Pago.',
  },
  // Texto do dono (item 2.9 da auditoria, 17/12/2026).
  'pix-em-analise': {
    subject: 'Pix em análise há mais de 24 horas',
    body: 'Um Pix está em análise no Mercado Pago há mais de 24 horas. Confira no painel do Mercado Pago.',
  },
  // Textos dos avisos do Mercado Pago, aprovados pelo dono (D-0117).
  // O alerta de fraude com a compra achada: o pedido tem a marca "não envie" no painel, ou nasce
  // com ela, se o pagamento ainda não foi aprovado.
  'alerta-de-fraude': {
    subject: 'alerta de fraude: não envie o pedido',
    body: 'O Mercado Pago mandou um alerta de fraude para o pagamento de uma compra. A loja marcou a compra com "Alerta de fraude: não envie": se já há pedido, ele mostra a marca no painel; se o pagamento for aprovado depois, o pedido já nasce com ela. Não envie o pedido. Confira o pagamento no painel do Mercado Pago. Se for fraude, reembolse lá o valor inteiro. Se a compra for boa, abra o pedido no painel da loja, marque "Conferi a compra: liberar o pedido" e salve.',
  },
  // Outro alerta para um pagamento que já tinha um: a marca e a liberação do dono ficam como estão.
  'alerta-de-fraude-de-novo': {
    subject: 'alerta de fraude: novo alerta para o mesmo pagamento',
    body: 'O Mercado Pago mandou outro alerta de fraude para um pagamento que já tinha um. A marca "Alerta de fraude: não envie" continua. Não envie o pedido. Confira o pagamento no painel do Mercado Pago. Se for fraude, reembolse lá o valor inteiro. Se a compra for boa, abra o pedido no painel da loja, marque "Conferi a compra: liberar o pedido" e salve.',
  },
  // O dono já tinha liberado o pedido: o alerta novo pede outra conferência antes de enviar.
  'alerta-de-fraude-depois-de-liberar': {
    subject: 'alerta de fraude: novo alerta para um pedido que você liberou',
    body: 'O Mercado Pago mandou um novo alerta de fraude para o pagamento de um pedido que você já tinha liberado. O pedido continua liberado no painel da loja: a loja não o marca de novo. Se ainda não enviou, não envie antes de conferir o pagamento outra vez no painel do Mercado Pago. Se for fraude, reembolse lá o valor inteiro. Se já enviou, guarde o código de rastreio: ele é a prova se vier uma contestação.',
  },
  // Sem o pedido achado: o número do pagamento leva ao painel do Mercado Pago.
  'alerta-de-fraude-sem-pedido': {
    subject: 'alerta de fraude: nenhum pedido marcado, confira o pagamento',
    body: 'O Mercado Pago mandou um alerta de fraude, mas a loja não conseguiu ligá-lo a uma compra e não marcou nenhum pedido. Procure o pagamento no painel do Mercado Pago pelos números abaixo e veja de que compra ele é. Se houver um pedido dessa compra no painel da loja, não o envie: ele está sem a marca "não envie". Se for fraude, reembolse lá o valor inteiro.',
  },
  // A contestação que a loja não conseguiu ler de vez (o caso ou a order): o número vai abaixo.
  'contestacao-sem-prazo': {
    subject: 'contestação: confira o prazo das provas no painel',
    body: 'O pagamento de uma compra ficou contestado no Mercado Pago, e a loja não conseguiu ler a contestação nem o prazo das provas. Pode ser uma contestação no cartão ou uma reclamação que foi para a mediação. Se ainda não enviou, não envie. Procure o pagamento no painel do Mercado Pago pelo número abaixo e veja o que é. Se houver prazo para as provas, mande-as até ele. Se um e-mail anterior já trouxe o prazo, vale aquele.',
  },
  // A contestação de outro pagamento da mesma compra, que não é o do pedido (C5): o valor vai abaixo.
  'contestacao-outro-pagamento': {
    subject: 'contestação de outro pagamento da mesma compra',
    body: 'Uma compra teve mais de um pagamento no Mercado Pago, e um deles, que não é o do pedido, foi contestado no cartão. Confira a contestação no painel do Mercado Pago pelo número do pagamento abaixo; o valor desse pagamento também está abaixo. O pedido, se houver, segue valendo pelo outro pagamento.',
  },
  // A contestação de um pedido (C2, C3): no 1º dia, o prazo e o que juntar; a nota fiscal, acima do
  // valor em que a Proteção ao Vendedor a pede. As provas vão pelo painel do Mercado Pago.
  'contestacao-prazo': {
    subject: 'contestação: mande as provas no prazo',
    body: `O pagamento de um pedido foi contestado no cartão. Se ainda não enviou, não envie, e confira a contestação no painel do Mercado Pago. Se já enviou, junte as provas: o código de rastreio que mostra a entrega e uma captura de tela do pedido no painel da loja. ${CHARGEBACK_EVIDENCE_ADVICE}`,
  },
  'contestacao-prazo-nota': {
    subject: 'contestação: mande as provas no prazo',
    body: `O pagamento de um pedido foi contestado no cartão. Se ainda não enviou, não envie, e confira a contestação no painel do Mercado Pago. Se já enviou, junte as provas: o código de rastreio que mostra a entrega, uma captura de tela do pedido no painel da loja e a nota fiscal (a Proteção ao Vendedor do Mercado Pago pede a nota nas compras acima de R$ 450,00). ${CHARGEBACK_EVIDENCE_ADVICE}`,
  },
  // O fim da contestação (C2, P-2080): quem ganhou.
  'contestacao-ganha': {
    subject: 'contestação resolvida a favor da loja',
    body: 'A contestação do pagamento de um pedido terminou a favor da loja. Confira no painel do Mercado Pago se o valor está na conta da loja. Se ainda não enviou o pedido, envie só depois dessa conferência.',
  },
  // O caso que saiu de `in_process` sem resultado que a loja entenda (D-0117): o número vai abaixo.
  'contestacao-sem-resultado': {
    subject: 'contestação: confira a situação no painel',
    body: 'A contestação do pagamento de um pedido mudou no Mercado Pago para uma situação que a loja não reconhece, ou as informações do Mercado Pago não batem entre si. A loja não marcou resultado no pedido. Confira a contestação no painel do Mercado Pago pelo número abaixo. Se ainda estiver em análise, não envie o pedido e mande as provas até o prazo que aparece lá. Se foi a favor da loja, confira se o valor está na conta da loja antes de enviar. Se foi contra, não envie; se o pedido não vai sair, devolva as unidades em "Ajustar estoque".',
  },
  'contestacao-perdida': {
    subject: 'contestação resolvida contra a loja',
    body: 'A contestação do pagamento de um pedido terminou contra a loja: o Mercado Pago desconta o valor da conta da loja. Não envie o pedido. Se já enviou, confira no painel do Mercado Pago o que foi descontado. O estoque não volta sozinho: se o pedido não vai sair, devolva as unidades em "Ajustar estoque".',
  },
  reclamacao: {
    subject: 'reclamação no Mercado Pago: responda em até 3 dias úteis',
    body: 'Uma cliente abriu uma reclamação no Mercado Pago. A loja não sabe de qual pedido ela é: abra a reclamação no painel do Mercado Pago pelo número abaixo e responda lá em até 3 dias úteis. Se a reclamação for para a mediação do Mercado Pago, pode chegar também um e-mail de contestação do mesmo pagamento: confira no painel do Mercado Pago se é a mesma reclamação.',
  },
  desistencia: {
    subject: 'cliente desistiu da compra',
    body: `Uma cliente pediu, pela loja, a desistência de um pedido (direito de arrependimento). A loja manda a ela a confirmação por e-mail. ${WITHDRAWAL_ADVICE}`,
  },
  'desistencia-sem-email': {
    subject: 'confirmação da desistência não chegou à cliente',
    body: 'A loja não conseguiu enviar à cliente, depois de várias tentativas, o e-mail que confirma a desistência dela (a lei pede a confirmação na hora). Abra o pedido e, no campo Cliente, abra a conta dela para ver o e-mail (o celular está em Contato, no pedido) e confirme a ela, por e-mail, que a desistência foi recebida, com a data e a hora do alerta no topo do pedido.',
  },
  // Textos do dono (lote da parte 6, D-0058). Os números (15, 30) são os de `LIMITS`
  // (src/lib/rateLimit/index.ts): mudou lá, mudar aqui. Os 4 saem no máximo 1 vez por hora
  // (`alarmOwner`), e o texto diz isso.
  'sem-ip': {
    subject: 'loja recusando acessos: falta o IP do cliente',
    body: `A loja recebeu acessos sem o IP do cliente e os recusou, porque sem ele a proteção contra robôs não funciona. Enquanto isso, as clientes não conseguem entrar na conta, mexer no carrinho nem comprar, e o login do painel pode falhar. É configuração da hospedagem: o proxy tem de mandar o IP, e o TRUSTED_IP_HEADER tem de ter o nome desse cabeçalho. Se o proxy está certo, alguém está chegando direto ao servidor, e a hospedagem deve fechar esse caminho. ${HOURLY}`,
  },
  // P-2079: o banco dos limites falhou e cada servidor conta sozinho.
  'limites-na-memoria': {
    subject: 'proteção contra robôs enfraquecida: o banco não respondeu',
    body: `O banco da loja não respondeu a tempo para contar os acessos, e cada servidor passou a contar sozinho. Enquanto isso, os limites contra robôs (login, cadastro, pagamento) valem para cada servidor, e não para a loja inteira: com vários servidores, um robô consegue mais tentativas. As clientes não são barradas por isso. Confira se o banco está no ar e se não está sobrecarregado. ${HOURLY}`,
  },
  'mp-conta': {
    subject: 'pagamento parado: conta do Mercado Pago não conferida',
    body: `A loja não conseguiu confirmar que está ligada à conta real do Mercado Pago e recusa pagamentos novos, de Pix e de cartão. A vitrine segue no ar, e o Pix já gerado continua valendo. O motivo está no log, no campo problema: conta-de-teste quer dizer que o MERCADOPAGO_ACCESS_TOKEN da hospedagem é de um usuário de teste do Mercado Pago, mesmo começando com APP_USR- (troque pelo da conta real); resposta-estranha, que a conta não parece ser a da loja no Brasil; sem-resposta, que o Mercado Pago não respondeu ou recusou o token (se não passar em alguns minutos, gere um token novo no painel do Mercado Pago). A loja confere de novo a cada pagamento, depois de 1 minuto. ${HOURLY}`,
  },
  'recusas-loja': {
    subject: 'muitas recusas de cartão na loja',
    body: `A loja passou de 15 recusas de cartão em menos de 1 hora. Pode ser um robô testando cartões roubados. Confira as tentativas recusadas no painel da loja e no do Mercado Pago. Cada conta e cada IP já têm um limite de recusas. Se continuar, peça a quem mantém o código da loja para apertar os limites. ${HOURLY}`,
  },
  'senhas-erradas': {
    subject: 'muitas senhas erradas num mesmo e-mail',
    body: `Um mesmo e-mail recebeu mais de 30 senhas erradas em menos de 1 hora, vindas de vários IPs. Pode ser alguém tentando adivinhar a senha de uma conta (o e-mail pode nem ter conta na loja). Nenhuma conta foi travada, porque travar deixaria qualquer um bloquear a conta de outra pessoa, e cada IP já tem o seu limite. Por garantia, confira se a senha de cada conta do painel é longa e só usada aqui. Outros e-mails atacados na mesma hora não geram outro aviso. ${HOURLY}`,
  },
  // Texto do dono. O 80 é o `EMAIL_ALERT_AT` (src/lib/emailHealth.ts) e o 100, a cota
  // do dia do plano grátis do Resend: mudou lá, mudar aqui, com o OK dele. Sai 1 vez por dia do
  // Resend, e o texto diz isso.
  'emails-perto-do-limite': {
    subject: 'e-mails da loja perto do limite do dia',
    body: 'A loja já mandou 80 e-mails hoje, e o plano do Resend manda 100 por dia. Passando disso, conta nova não recebe o código e não consegue comprar. Confira o painel do Resend. Este aviso sai 1 vez por dia.',
  },
  // Textos do dono (29/12/2026): o frete parado por uma causa que não passa sozinha
  // (`src/lib/shipping/alarm.ts`). Saem no máximo 1 vez por dia cada, e o texto diz isso.
  'frete-token': {
    subject: 'o frete da loja parou',
    body: `O Melhor Envio recusou a chave de acesso da loja (o token), vencida ou trocada. Enquanto isso durar, nenhuma cliente consegue calcular o frete nem comprar. Gere um token novo no painel do Melhor Envio e atualize na hospedagem. ${DAILY}`,
  },
  'frete-sem-origem': {
    subject: 'o frete da loja parou',
    body: `O CEP de origem não está preenchido no painel, em Frete. Enquanto isso durar, nenhuma cliente consegue calcular o frete nem comprar. ${DAILY}`,
  },
  'frete-limite': {
    subject: 'o frete da loja parou',
    body: `O Melhor Envio está recusando as cotações da loja. Enquanto durar, o frete não é calculado. Confira o painel do Melhor Envio. ${DAILY}`,
  },
  // O mesmo texto para o produto e para a variação, só com a concordância de cada um.
  'produto-sem-medidas': {
    subject: 'produto sem peso ou medidas',
    body: `O produto nº ${NUMBER} está publicado sem peso ou medidas. Quem o coloca no carrinho não consegue calcular o frete. Preencha o grupo Envio no painel. ${DAILY}`,
  },
  'variacao-sem-medidas': {
    subject: 'produto sem peso ou medidas',
    body: `A variação nº ${NUMBER} está publicada sem peso ou medidas. Quem a coloca no carrinho não consegue calcular o frete. Preencha o grupo Envio no painel. ${DAILY}`,
  },
  // O Pix antigo de um checkout mudado (a tarefa com `only`, do `pix-aberto`): o carrinho não foi
  // pago. Texto do dono (17/12/2026; trocado em 20/12/2026: também itens ou preço).
  'pix-antigo-aberto': {
    subject: 'Pix antigo de um carrinho ficou aberto',
    body: 'O checkout de um carrinho mudou (entrega, itens ou preço) depois de gerar um Pix, e a loja não conseguiu cancelar o Pix antigo no Mercado Pago. Confira no painel.',
  },
  'pix-aberto': {
    subject: 'Pix de carrinho já pago ficou aberto',
    body: 'Um carrinho já foi pago, mas a loja não conseguiu cancelar outro Pix dele no Mercado Pago, depois de várias tentativas. Se esse Pix for pago, é cobrança dupla: confira no painel do Mercado Pago e reembolse se for o caso.',
  },
} as const

export type OwnerAlertKind = keyof typeof OWNER_ALERTS

/** O que o aviso aponta: só números da loja, o id do pagamento no MP e valores em centavos. */
export type OwnerAlertInput = {
  kind: OwnerAlertKind
  order?: number
  transaction?: number
  cart?: number
  /** O produto (e a variação dele) publicado sem peso ou medidas. */
  product?: number
  variant?: number
  payment?: string
  /** O número do alerta de fraude no Mercado Pago (o id assinado da notificação). */
  notification?: string
  /** O número da reclamação no Mercado Pago. */
  claim?: string
  /** O número do caso de contestação no Mercado Pago. */
  chargebackCase?: string
  /** O prazo das provas da contestação (ISO). */
  deadline?: string
  /** O Mercado Pago não deu o prazo: a loja contou 7 dias corridos da abertura. */
  deadlineCounted?: boolean
  /** O Mercado Pago não deu o prazo nem a abertura: nenhuma data, e o e-mail manda conferir. */
  deadlineUnknown?: boolean
  /** O valor da compra na loja (o da tentativa). */
  amount?: number
  /** O total pago no MP (`total_paid_amount`). */
  paid?: number
}

/**
 * Manda o aviso a cada conta de admin, um e-mail por conta: o endereço que o Resend recusa não
 * derruba o aviso das outras (o log diz só o número da conta). Sem admin, sem nenhum e-mail que
 * saiu, ou com uma falha que não é daquele endereço (sem rede, cota, Resend fora), lança: a fila
 * tenta de novo, com a mesma chave (`job`), e quem já recebeu não recebe outro. Exceção: se o
 * e-mail mudou entre as tentativas (o endereço, o remetente, ou o código do pedido que não deu para
 * ler numa delas), ele sai de novo.
 */
export async function sendOwnerAlert(
  req: PayloadRequest,
  input: OwnerAlertInput,
  job: number | string,
): Promise<void> {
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
  const admins = docs.filter((user) => !!user.email)
  if (admins.length === 0) throw new Error('Aviso ao dono: nenhuma conta de admin')
  const alert = OWNER_ALERTS[input.kind]
  const subject = `${brand.name}: ${alert.subject}`
  const text = alertText(req, alert.body, input, await orderCodeOf(req, input.order))
  let sent = 0
  /** Uma falha que pode não se repetir na próxima tentativa. */
  let transient = false
  // Um por vez: o Resend limita os pedidos por segundo.
  for (const { id, email: to } of admins) {
    try {
      const headers = sendOnceHeaders(`${OWNER_ALERT_TASK}/${job}/${id}`)
      await payload.sendEmail({ to, subject, text, headers })
      sent += 1
    } catch (error) {
      const failure = safeErrorFields(error)
      if (marksEmailFailure(failure.code)) transient = true
      payload.logger.error({
        msg: 'Aviso ao dono: o e-mail a uma conta de admin falhou',
        kind: input.kind,
        userID: id,
        ...failure,
      })
    }
  }
  if (sent === 0) throw new Error('Aviso ao dono: nenhum e-mail saiu')
  if (transient) throw new Error('Aviso ao dono: um e-mail não saiu')
}

/** O código do pedido, o nome dele para a cliente. Sem conseguir ler: o aviso sai só com o número. */
async function orderCodeOf(req: PayloadRequest, id: number | undefined): Promise<string | null> {
  if (id === undefined) return null
  try {
    const order = await req.payload.db.findOne<Pick<Order, 'id' | 'code'>>({
      collection: 'orders',
      where: { id: { equals: id } },
      select: { code: true },
      req,
    })
    return order?.code ?? null
  } catch (error) {
    req.payload.logger.error({
      msg: 'Aviso ao dono: falha ao ler o código do pedido',
      order: id,
      ...safeErrorFields(error),
    })
    return null
  }
}

/** O que o aviso aponta no painel: o e-mail e a lista dos que não saíram (`failedAlerts`). */
export function alertLinks(
  { config }: Payload,
  input: Omit<OwnerAlertInput, 'kind'>,
  orderCode: string | null,
): AlertLink[] {
  const link = (label: string, collection: string, id: number | undefined): AlertLink[] =>
    id === undefined
      ? []
      : [
          {
            label,
            url: `${config.serverURL}${config.routes.admin}/collections/${collection}/${id}`,
          },
        ]
  const order = orderCode ? `Pedido ${orderCode} (nº ${input.order})` : `Pedido nº ${input.order}`
  return [
    ...link(`Produto nº ${input.product}`, 'products', input.product),
    ...link(`Variação nº ${input.variant}`, 'variants', input.variant),
    ...link(order, 'orders', input.order),
    ...link(`Tentativa nº ${input.transaction}`, 'transactions', input.transaction),
    ...link(`Carrinho nº ${input.cart}`, 'carts', input.cart),
  ]
}

/** O id do pagamento no Mercado Pago, no e-mail e na lista do painel. */
const paymentLine = (payment: string): string => `Pagamento no Mercado Pago: ${payment}`

/**
 * Os números no Mercado Pago que o aviso leva (pagamento, alerta, reclamação, caso e prazo), no
 * e-mail e na lista do painel dos avisos que não saíram: sem eles, o dono não acha o caso.
 */
export function alertNumbers(input: Partial<OwnerAlertInput>): string[] {
  return [
    input.payment && paymentLine(input.payment),
    input.notification && `Número do alerta de fraude no Mercado Pago: ${input.notification}`,
    input.claim && `Número da reclamação no Mercado Pago: ${input.claim}`,
    input.chargebackCase && `Número da contestação no Mercado Pago: ${input.chargebackCase}`,
    input.deadline &&
      (input.deadlineCounted
        ? `Prazo das provas: ${numericDateTime(input.deadline)} (horário de Brasília). O Mercado Pago não informou o prazo: a loja contou 7 dias da abertura. Confira o prazo certo no painel do Mercado Pago.`
        : `Prazo das provas: ${numericDateTime(input.deadline)} (horário de Brasília)`),
    input.deadlineUnknown &&
      'Prazo das provas: o Mercado Pago não informou. Confira o prazo no painel do Mercado Pago.',
  ].filter((line): line is string => !!line)
}

/** O texto do e-mail: o que houve, os links do painel e os números no MP. */
function alertText(
  req: PayloadRequest,
  body: string,
  input: OwnerAlertInput,
  orderCode: string | null,
): string {
  // O número que o texto cita: o da variação, se o aviso é dela; senão, o do produto.
  const cited = input.variant ?? input.product
  const lines = [
    ...alertLinks(req.payload, input, orderCode).map(({ label, url }) => `${label}: ${url}`),
    ...alertNumbers(input),
    input.amount !== undefined && `Valor da compra: ${formatBRL(input.amount)}`,
    input.paid !== undefined && `Total pago no Mercado Pago: ${formatBRL(input.paid)}`,
  ].filter((line): line is string => !!line)
  const links = lines.length > 0 ? ['', ...lines] : []
  const text = cited === undefined ? body : body.replace(NUMBER, String(cited))
  return [text, ...links, '', `Aviso automático da ${brand.name}.`].join('\n')
}

/**
 * Põe o aviso na fila. Dentro de uma transação do banco (a liquidação), vai junto com ela: se
 * falha, a transação já está perdida no Postgres e o erro sobe (a liquidação é desfeita e o MP
 * reenvia). Fora dela, a falha só vai ao log, com os ids: o que causou o aviso já foi gravado.
 */
export async function queueOwnerAlert(req: PayloadRequest, input: OwnerAlertInput): Promise<void> {
  // Lido antes: a falha pode encerrar a transação, e ela não pode virar só um log.
  const inTransaction = !!req.transactionID
  try {
    await req.payload.jobs.queue({
      task: OWNER_ALERT_TASK,
      queue: PAYMENT_QUEUE,
      input: withoutUndefined(input),
      req,
    })
    markPaymentWork(req)
  } catch (error) {
    if (inTransaction) throw error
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
    { name: 'product', type: 'number' },
    { name: 'variant', type: 'number' },
    { name: 'payment', type: 'text' },
    { name: 'notification', type: 'text' },
    { name: 'claim', type: 'text' },
    { name: 'chargebackCase', type: 'text' },
    { name: 'deadline', type: 'text' },
    { name: 'deadlineCounted', type: 'checkbox' },
    { name: 'deadlineUnknown', type: 'checkbox' },
    { name: 'amount', type: 'number' },
    { name: 'paid', type: 'number' },
  ],
  // 5 tentativas, de 1 min em diante, dobrando: cobre o Resend fora por uma meia hora.
  retries: { attempts: OWNER_ALERT_ATTEMPTS, backoff: { type: 'exponential', delay: 60_000 } },
  handler: async ({ input, job, req }) => {
    await sendOwnerAlert(req, input as OwnerAlertInput, job.id)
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
