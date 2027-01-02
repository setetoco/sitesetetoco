import { createHmac } from 'node:crypto'

import { type PostgresAdapter, sql } from '@payloadcms/db-postgres'
import { APIError, createLocalReq, type Payload, type PayloadRequest } from 'payload'
import { RateLimiterMemory, RateLimiterPostgres, RateLimiterRes } from 'rate-limiter-flexible'

import type { Env } from '@/lib/envKey'
import { safeErrorFields } from '@/lib/safeErrorFields'
import { isStoreLive } from '@/lib/startup/readyToServe'
import {
  type OwnerAlertInput,
  type OwnerAlertKind,
  queueOwnerAlert,
} from '@/payments/jobs/ownerAlert'

import { clientIp } from './clientIp'
import { RATE_LIMIT_TABLE } from './table'

import { NO_CLIENT_IP, TOO_MANY_REQUESTS } from './messages'

export { NO_CLIENT_IP, TOO_MANY_REQUESTS }

const MINUTE = 60

/**
 * Pedidos por IP em cada janela (segundos). Os números são ponto de partida: mudam aqui, num
 * lugar só. Leitura que a tela repete sozinha (estado da compra a cada 5 s, "Conferir" a
 * cada 2 s) tem folga para várias abas e para muitos clientes atrás do mesmo IP da operadora.
 *
 * Cadastro, "esqueci a senha", reenvio, código, troca do e-mail, pagamento, desistência, junção do
 * carrinho e as rotas do checkout (D-0098, P-2078): o limite da cliente conta só depois do login ou
 * do anti-robô. O pedido que chega sem conta, de outro site ou sem passar no anti-robô gasta outro
 * contador do mesmo limite (`OUTSIDE`, com o maior número da rota), e nunca a vez da cliente no
 * mesmo IP.
 */
export const LIMITS = {
  login: { points: 10, duration: 15 * MINUTE },
  loginEmail: { points: 5, duration: 15 * MINUTE },
  signup: { points: 60, duration: 60 * MINUTE },
  signupDay: { points: 120, duration: 24 * 60 * MINUTE },
  forgotPassword: { points: 20, duration: 60 * MINUTE },
  // A conta: cada reenvio custa um envio (um e-mail por endereço por minuto, em
  // src/lib/auth/account.ts); o código tem 1 milhão de valores, e cada conta aceita 5 tentativas
  // por código (src/lib/auth/emailCode.ts). O código certo do cadastro devolve o que gastou.
  accountResend: { points: 30, duration: 60 * MINUTE },
  accountCode: { points: 20, duration: 15 * MINUTE },
  // Troca do e-mail: cada pedido confere a senha atual e pode mandar um e-mail. Por IP, por conta
  // e por endereço que recebe (a caixa de outra pessoa não enche de códigos).
  emailChange: { points: 20, duration: 60 * MINUTE },
  emailChangeAccount: { points: 5, duration: 60 * MINUTE },
  emailChangeTarget: { points: 5, duration: 24 * 60 * MINUTE },
  // O código da troca de e-mail, só com login: os números do `accountCode`, num contador próprio,
  // para o código do cadastro (sem conta) no mesmo IP não gastar a vez da cliente (P-2078).
  emailChangeCode: { points: 20, duration: 15 * MINUTE },
  contact: { points: 5, duration: 10 * MINUTE },
  shipping: { points: 30, duration: MINUTE },
  search: { points: 60, duration: MINUTE },
  // A busca da página `/shop?q=` (até 2 consultas ao índice por pedido; P-1702). Cada filtro,
  // ordem e página de uma busca conta: a mesma folga das sugestões.
  catalogSearch: { points: 60, duration: MINUTE },
  stock: { points: 60, duration: MINUTE },
  // O pagamento, por IP, separado pelo meio depois de ler o pedido: o cartão aprovado também gasta
  // (um teste de cartão roubado não ganha a vez de volta). O pedido sem conta gasta o `OUTSIDE`
  // do `paymentPix`, o maior dos dois: a rota ainda não sabe o meio.
  paymentPix: { points: 60, duration: 10 * MINUTE },
  paymentCard: { points: 20, duration: 10 * MINUTE },
  pixOpen: { points: 120, duration: 10 * MINUTE },
  pixOpenAccount: { points: 20, duration: 10 * MINUTE },
  checkoutStatus: { points: 600, duration: MINUTE },
  checkoutAttempt: { points: 600, duration: MINUTE },
  // O pagamento anterior (`POST /checkout/anterior`, P-1112): a tela consulta a cada 5 s por até
  // 2 min 30 s, depois só pelo "Conferir". A mesma folga das outras leituras que a tela repete.
  checkoutPrevious: { points: 600, duration: MINUTE },
  // As 2 leituras que podem ir ao Mercado Pago, também por conta: a tela de uma aba pergunta 12
  // vezes por minuto; 60 cabem em 5 abas. Muitos carrinhos de uma conta não multiplicam as
  // leituras no MP.
  checkoutStatusAccount: { points: 60, duration: MINUTE },
  checkoutPreviousAccount: { points: 60, duration: MINUTE },
  cart: { points: 120, duration: MINUTE },
  // A junção do carrinho no login (`POST /conta/carrinho`): uma por entrada na conta. Separada
  // do `cart`: as edições de carrinho de outras pessoas no mesmo IP não a barram.
  cartJoin: { points: 30, duration: MINUTE },
  // A desistência da compra (`POST /conta/desistencia`): cada uma grava e manda 2 e-mails; repetir
  // a mesma não manda de novo. Folga para quem tenta de novo depois de uma falha.
  withdrawal: { points: 10, duration: 10 * MINUTE },
  api: { points: 300, duration: MINUTE },
  // As leituras da `/api` (GET, HEAD, OPTIONS e o `POST` que vira `GET`): a loja lê a conta e o
  // carrinho a cada tela, e o painel faz várias leituras por tela (P-1137).
  apiRead: { points: 600, duration: MINUTE },
  // O pagamento também por conta (decisão 4 da parte 6): muitas contas atrás do mesmo IP da
  // operadora dividem o `paymentPix` e o `paymentCard`; um robô com muitos IPs e uma conta só, não.
  paymentAccount: { points: 10, duration: 10 * MINUTE },
  // Não são limites de pedidos: o teto de recusas do cartão (decisão 4 da parte 6, substitui os
  // números da D-0044; cardRefusals.ts). Contadores separados: a conta pausa na 3ª recusa numa
  // hora; o IP, que muitas clientes dividem no celular, na 10ª; a loja inteira, passada a 15ª, só
  // avisa o dono. A pausa (`cardPause`) é outra chave. Os pagamentos com cartão em curso
  // (`cardInFlight`, só contados, sem teto próprio) têm janela curta: quem morre no meio não
  // prende a conta por 1 h.
  cardRefusalsAccount: { points: 3, duration: 60 * MINUTE },
  cardRefusalsIp: { points: 10, duration: 60 * MINUTE },
  cardRefusalsStore: { points: 15, duration: 60 * MINUTE },
  cardPause: { points: 1, duration: 60 * MINUTE },
  cardInFlight: { points: 1_000, duration: 10 * MINUTE },
  // Não é limite de pedidos: as senhas erradas numa conta, de todos os IPs juntos (decisão 8 da
  // parte 6; wrongPasswords.ts). Passou do teto numa hora, só avisa o dono: travar deixaria
  // qualquer um travar a conta de outra pessoa errando a senha dela.
  wrongPasswords: { points: 30, duration: 60 * MINUTE },
  // Não é limite de pedidos: cada alarme ao dono (`alarmOwner`) sai no máximo 1 vez por hora para
  // todos os servidores juntos (uma chave por tipo de aviso; P-1136).
  ownerAlarm: { points: 1, duration: 60 * MINUTE },
  // Não é limite de pedidos: a leitura no Mercado Pago da rota do pagamento anterior
  // (`/checkout/anterior`, P-1112) sai no máximo 1 vez a cada 10 s por carrinho (a chave é o id
  // do carrinho), para todos os servidores e abas juntos (`firstInSeconds`).
  previousRead: { points: 1, duration: 10 },
  // Não é limite de pedidos: o cancelamento do Pix antigo sendo gerado de um checkout mudado entra
  // na fila uma vez por descarte, com uma só tarefa viva por Pix (`markFirstInWindow` na transação
  // da fila; a chave é o id da tentativa; `queueDiscardedPix`). Duas abas recarregando juntas não
  // põem 2 tarefas nem 2 avisos. A janela passa do
  // fim do Pix sendo gerado (1 h 2 min) e das novas tentativas da fila.
  otherPixQueued: { points: 1, duration: 3 * 60 * MINUTE },
  // Não é limite de pedidos: o aviso ao dono de um pagamento sem tentativa na loja (P-1159) e o
  // de um pagamento aprovado cujo pedido a loja não consegue criar saem uma vez por pagamento
  // (`firstInWindow`; a chave é o tipo do aviso e o id do pagamento no MP). Também os avisos
  // opcionais do MP: o alerta de fraude e a reclamação, um por aviso. Janela longa: o mesmo
  // aviso do MP reenviado dias depois não avisa de novo; depois dela, a linha sai na limpeza.
  paymentAlert: { points: 1, duration: 30 * 24 * 60 * MINUTE },
  // Não é limite de pedidos: a contestação em aberto volta à fila uma vez por dia (D-0118), para o
  // resultado chegar mesmo se um aviso do Mercado Pago se perder (a chave é o número da order).
  chargebackReread: { points: 1, duration: 24 * 60 * MINUTE },
  // Não é limite de pedidos: a assinatura de cada aviso do Mercado Pago já recebido (o `v1`; a
  // chave), para a mesma entrega repetida passar uma vez só (`firstInWindow`, no webhook). Duas
  // vezes a janela de 5 min do `ts`, que vale para trás e para a frente.
  webhookSeen: { points: 1, duration: 10 * MINUTE },
  // Não são limites de pedidos (`src/lib/emailHealth.ts`). `emailsDay`: os e-mails que a loja
  // mandou em cada dia do Resend (a chave é o dia; a linha dura 2 dias e sai na limpeza).
  // `emailDayAlert`: o aviso ao dono de que o dia está perto do teto sai 1 vez por dia (a chave é o
  // dia). `emailFailure`: a marca de que um envio falhou, que o painel mostra até o envio seguinte
  // dar certo; a cada falha a janela recomeça.
  emailsDay: { points: 100, duration: 2 * 24 * 60 * MINUTE },
  emailDayAlert: { points: 1, duration: 2 * 24 * 60 * MINUTE },
  emailFailure: { points: 1, duration: 30 * 24 * 60 * MINUTE },
  // Não é limite de pedidos: cada aviso ao dono de que o frete parou (`alarmShipping`) sai no
  // máximo 1 vez por dia (a chave é a causa e, no item sem medidas, o produto ou a variação).
  // Por dia, e não por hora: o plano do Resend manda 100 e-mails por dia.
  shippingAlarm: { points: 1, duration: 24 * 60 * MINUTE },
  // Não é limite de pedidos: o "Já resolvi" do dono num aviso por e-mail que não saiu
  // (`src/payments/jobs/failedAlerts.ts`; a chave é o pedido da desistência ou a tarefa da fila).
  // 10 anos: a falha fica no banco, e o aviso resolvido não pode voltar ao painel.
  alertResolved: { points: 1, duration: 10 * 365 * 24 * 60 * MINUTE },
} as const satisfies Record<string, { points: number; duration: number }>

export type LimitName = keyof typeof LIMITS

/**
 * O `extra` do contador de fora de um limite (P-2078): o pedido sem conta, de outro site ou que
 * não passou no anti-robô conta aqui, com os mesmos números, e não gasta a vez da cliente.
 */
export const OUTSIDE = 'fora'

/**
 * O resumo de cada chave (decisão 5 da parte 6, LGPD): a tabela guarda o nome do limite e um
 * HMAC da chave (o IP, o e-mail, a conta), com um segredo derivado do segredo da loja
 * (`PAYLOAD_SECRET`). Sem o segredo, quem lê o banco não refaz o IP nem o e-mail testando os
 * possíveis. Trocar o segredo zera os contadores, e os avisos já
 * resolvidos voltam ao painel (`alertResolved`); nada mais.
 */
const keySecrets = new Map<string, Buffer>()
function keySecret(payload: Payload): Buffer {
  let secret = keySecrets.get(payload.secret)
  if (!secret) {
    secret = createHmac('sha256', payload.secret).update(RATE_LIMIT_TABLE).digest()
    keySecrets.set(payload.secret, secret)
  }
  return secret
}
// O nome do limite entra no resumo: o mesmo IP ou a mesma conta dá um resumo diferente em cada
// limite, e quem lê o banco não liga as linhas de uma pessoa entre os limites.
const protect = (payload: Payload, name: LimitName, key: string): string =>
  createHmac('sha256', keySecret(payload)).update(`${name}:${key}`).digest('base64url')

/** A chave como fica na tabela (`<limite>:<resumo>`): para achar uma linha, nunca o contrário. */
export function storedKey(payload: Payload, name: LimitName, key: string): string {
  return `${name}:${protect(payload, name, key)}`
}

/**
 * O contador de um limite, com a chave sempre resumida antes de entrar na biblioteca: o banco e o
 * contador em memória (quando o banco cai) veem só o resumo.
 */
class Limiter {
  constructor(
    private readonly store: RateLimiterPostgres,
    private readonly payload: Payload,
    private readonly name: LimitName,
  ) {}
  private key = (key: string) => protect(this.payload, this.name, key)
  consume = (key: string, points?: number) => this.store.consume(this.key(key), points)
  penalty = (key: string, points?: number) => this.store.penalty(this.key(key), points)
  reward = (key: string, points?: number) => this.store.reward(this.key(key), points)
  get = (key: string) => this.store.get(this.key(key))
  block = (key: string, seconds: number) => this.store.block(this.key(key), seconds)
  delete = (key: string) => this.store.delete(this.key(key))
}

/**
 * Limites que barram na memória depois de gastos (`inMemoryBlockOnConsumed`). A devolução
 * (`spendLimit`) não solta uma chave já barrada: não devolver pedidos destes limites. Os alarmes
 * (`ownerAlarm`, `shippingAlarm`) também: numa falha da hospedagem ou do frete, cada pedido iria
 * ao banco só para saber que o alarme já saiu.
 */
const MEMORY_BLOCK = new Set<LimitName>(['api', 'apiRead', 'cart', 'ownerAlarm', 'shippingAlarm'])
/**
 * Contadores que só valem no banco, sem o reserva em memória: a contagem dos e-mails do dia e a
 * marca de envio que falhou são lidas por outro servidor (o painel). Banco fora: o erro sobe, e
 * quem chamou registra (`src/lib/emailHealth.ts`).
 */
const STORE_ONLY = new Set<LimitName>(['emailsDay', 'emailFailure'])
type PgPool = PostgresAdapter['pool']

/**
 * O que foi contado na memória, com o banco fora ou ocupado: a devolução é no banco e tiraria o gasto de
 * outro pedido. Esses ficam gastos até a janela da memória virar.
 */
const countedInMemory = new WeakSet<RateLimiterRes>()
/**
 * O contador em memória de um limite, que só conta quando o banco falhou ou demorou: a cada uso,
 * `onUse` (o alarme ao dono, `memoryInUse`).
 */
class MemoryLimiter extends RateLimiterMemory {
  constructor(
    options: ConstructorParameters<typeof RateLimiterMemory>[0],
    private readonly onUse: () => void,
  ) {
    super(options)
  }
  override async consume(key: string | number, points?: number) {
    this.onUse()
    try {
      const counted = await super.consume(key, points)
      countedInMemory.add(counted)
      return counted
    } catch (rejection) {
      if (rejection instanceof RateLimiterRes) countedInMemory.add(rejection)
      throw rejection
    }
  }
}

const limiters = new Map<LimitName, Limiter>()
let ownPool: PgPool | undefined

const MEMORY_ALARM =
  'Limite de pedidos: o banco não respondeu, e os limites passaram para a memória de cada servidor'
/** De quanto em quanto tempo, no máximo, este servidor tenta o alarme da memória. */
const MEMORY_ALARM_EVERY_MS = 60_000
let memoryAlarmAt = 0

/**
 * Um limite contou na memória do servidor, porque o banco falhou ou demorou (P-2079): os limites
 * valem por servidor, e não para a loja inteira, até o banco voltar. O alarme ao dono (`alarmOwner`,
 * no máximo 1 vez por hora para todos os servidores), tentado no máximo 1 vez por minuto por
 * servidor: com o banco fora, o e-mail não entra na fila, e fica só o log. O próprio alarme conta no
 * `ownerAlarm`: avisar dele daria uma volta sem fim.
 */
function memoryInUse(payload: Payload, name: LimitName): void {
  if (name === 'ownerAlarm') return
  const now = Date.now()
  if (now - memoryAlarmAt < MEMORY_ALARM_EVERY_MS) return
  memoryAlarmAt = now
  // O `alarmOwner` não lança; se lançar, o log diz, e o limite segue.
  void alarmOwner(payload, 'limites-na-memoria', MEMORY_ALARM).catch((error: unknown) =>
    console.error('Limite de pedidos: falha no alarme da memória', safeErrorFields(error)),
  )
}

/**
 * Conexões só do limite, com o mesmo endereço do banco da loja. O limite conta dentro de
 * operações do Payload que já seguram uma conexão (a transação do carrinho, do cadastro): no
 * pool da loja, ele esperaria uma conexão presa por quem aguarda a trava do carrinho, e a loja
 * parava. Poucas conexões e prazo curto (meio segundo): sob enxurrada, o contador em memória
 * assume logo, sem segurar o pedido do cliente.
 */
function limiterPool(payload: Payload): PgPool {
  if (!ownPool) {
    const storePool = (payload.db as unknown as PostgresAdapter).pool
    // O construtor do próprio pool da loja: o mesmo `pg`, sem pacote novo no projeto.
    const Pool = storePool.constructor as new (config: PgPool['options']) => PgPool
    ownPool = new Pool({ ...storePool.options, max: 3, connectionTimeoutMillis: 500 })
    // Conexão parada que cai (banco reiniciou) não derruba o servidor.
    ownPool.on('error', (error) =>
      console.error('Limite de pedidos: conexão perdida', safeErrorFields(error)),
    )
  }
  return ownPool
}

/**
 * O contador de cada limite, na tabela `rate_limits` do Postgres da loja (vale para todos os
 * servidores). Banco fora do ar: o contador em memória do servidor assume (`insuranceLimiter`),
 * e o pedido não fica sem limite nem é recusado por isso. Os de `STORE_ONLY` não têm esse reserva.
 */
export function limiterFor(payload: Payload, name: LimitName): Limiter {
  let limiter = limiters.get(name)
  if (!limiter) {
    const { points, duration } = LIMITS[name]
    const store = new RateLimiterPostgres({
      storeClient: limiterPool(payload),
      storeType: 'pool',
      tableName: RATE_LIMIT_TABLE,
      tableCreated: true,
      // A limpeza principal é a da fila (`clearExpiredLimits`, a cada hora); o timer da biblioteca
      // ajuda no servidor que fica de pé. Uma basta para a tabela inteira: só o 1º contador a agenda.
      clearExpiredByTimeout: limiters.size === 0,
      keyPrefix: name,
      points,
      duration,
      ...(STORE_ONLY.has(name)
        ? {}
        : {
            insuranceLimiter: new MemoryLimiter({ keyPrefix: name, points, duration }, () =>
              memoryInUse(payload, name),
            ),
          }),
      // Os limites gerais da `/api`: quem passou fica barrado na memória do servidor até a janela
      // virar, sem uma ida ao banco por pedido de uma enxurrada.
      ...(MEMORY_BLOCK.has(name) ? { inMemoryBlockOnConsumed: points } : {}),
    })
    limiter = new Limiter(store, payload, name)
    limiters.set(name, limiter)
  }
  return limiter
}

/**
 * Apaga as linhas vencidas da tabela dos limites (a tarefa `limparLimites` da fila, a cada hora).
 * Linha vencida é janela que já virou: apagá-la é o mesmo que a biblioteca faria ao contar de
 * novo. Devolve quantas saíram.
 */
export async function clearExpiredLimits(payload: Payload): Promise<number> {
  const result = await limiterPool(payload).query(
    `DELETE FROM ${RATE_LIMIT_TABLE} WHERE expire < $1`,
    [Date.now()],
  )
  return result.rowCount ?? 0
}

/** Para os testes: esquece os contadores e fecha as conexões deles (o banco muda entre arquivos). */
export function resetRateLimiters(): void {
  limiters.clear()
  warnedNoIp.clear()
  memoryAlarmAt = 0
  void ownPool?.end().catch(() => undefined)
  ownPool = undefined
}

/**
 * `RATE_LIMITS_OFF=1` desliga os limites nos testes (Vitest e o servidor do e2e fazem muitos
 * pedidos do mesmo IP). Em produção a variável não vale: o limite nunca sai sem querer.
 */
export function rateLimitsOff(env: Env = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.RATE_LIMITS_OFF === '1'
}

/**
 * `noIp`: o pedido chegou sem o IP do cliente na loja no ar e foi recusado sem contar (P-1136).
 * Quem responde usa 503 e `NO_CLIENT_IP`, não o 429 do limite.
 */
export type LimitResult = { ok: true } | { ok: false; retryAfter: number; noIp?: true }

/** Quanto pedir para esperar quando o pedido vem sem IP: a correção é da hospedagem. */
export const NO_IP_RETRY_SECONDS = 60

/** Limites que já avisaram de pedido sem IP: um aviso por limite e por servidor basta. */
const warnedNoIp = new Set<LimitName>()

/**
 * O IP do pedido. Sem ele (fora da loja no ar: dev, testes, perf), uma chave só para todos e um
 * aviso: é configuração da hospedagem.
 */
function ipKey(name: LimitName, ip: string | null): string {
  if (ip) return ip
  if (!warnedNoIp.has(name)) {
    warnedNoIp.add(name)
    console.warn('Limite de pedidos: pedido sem IP (confira o TRUSTED_IP_HEADER)', { limit: name })
  }
  return 'sem-ip'
}

/**
 * Um alarme ao dono: o erro `msg` no log e o aviso `kind` por e-mail, no máximo 1 vez por hora
 * para todos os servidores (o tipo é a chave no limite `ownerAlarm`). O aviso vai num
 * pedido próprio, fora da transação de quem chamou. Falha ao contar ou ao avisar: só o log (o
 * alarme nunca derruba quem chamou).
 *
 * `once`: outra janela para o mesmo alarme (o dos e-mails do dia sai 1 vez por dia do Resend).
 * `about`: os números da loja que o e-mail aponta (o produto sem medidas).
 */
export async function alarmOwner(
  payload: Payload,
  kind: OwnerAlertKind,
  msg: string,
  once: { limit: LimitName; key: string } = { limit: 'ownerAlarm', key: kind },
  about: Pick<OwnerAlertInput, 'product' | 'variant'> = {},
): Promise<void> {
  try {
    await limiterFor(payload, once.limit).consume(once.key)
  } catch (rejection) {
    // Já saiu nesta janela: nada a fazer. Banco e memória falharam juntos: o log diz.
    if (rejection instanceof RateLimiterRes) return
    payload.logger.error({ msg, alarme: kind, ...safeErrorFields(rejection) })
    return
  }
  payload.logger.error({ msg, ...about })
  try {
    await queueOwnerAlert(await createLocalReq({}, payload), { kind, ...about })
  } catch (error) {
    payload.logger.error({
      msg: 'Alarme ao dono: falha ao avisar',
      alarme: kind,
      ...safeErrorFields(error),
    })
  }
}

/**
 * A vez de `key` na janela curta do limite `name` (a leitura no MP do pagamento anterior, 1 a
 * cada 10 s por carrinho): `true` se ainda cabe, e gasta. Fora da transação de quem chama (o
 * contador do limite, `limiterFor`, com o banco ou, fora dele, a memória). Não é limite de
 * pedidos: vale com os limites desligados. Falha ao contar: `true` e o registro (só o nome do
 * limite, nunca a chave).
 */
export async function firstInSeconds(
  payload: Payload,
  name: LimitName,
  key: string,
): Promise<boolean> {
  try {
    await limiterFor(payload, name).consume(key)
    return true
  } catch (rejection) {
    if (rejection instanceof RateLimiterRes) return false
    console.error('Limite de pedidos: falha ao contar', {
      limit: name,
      ...safeErrorFields(rejection),
    })
    return true
  }
}

/**
 * A 1ª vez de `key` na janela do limite `name`, gravada na transação do banco do `req` (o aviso
 * ao dono uma vez por pagamento, P-1159): a linha do contador vai junto com o que ela guarda (o
 * aviso na fila); desfeita a transação, ela some, e o reenvio do MP conta de novo. Duas
 * transações com a mesma chave ao mesmo tempo: a chave é única, a 2ª espera a 1ª e só passa se
 * ela for desfeita. A linha de uma janela vencida (que a limpeza ainda não apagou) vale como
 * nova. Não é limite de pedidos: vale com os limites desligados. Sem transação, erro: nunca uma
 * contagem fora dela.
 */
export async function firstInWindow(
  req: PayloadRequest,
  name: LimitName,
  key: string,
): Promise<boolean> {
  return (await markFirstInWindow(req, name, key)) !== null
}

/**
 * Como `firstInWindow`, devolvendo o fim da janela gravado (o `expire` da linha), que serve de
 * senha da marca (`markState`): `null` quando a marca já estava na janela.
 */
export async function markFirstInWindow(
  req: PayloadRequest,
  name: LimitName,
  key: string,
): Promise<number | null> {
  const adapter = req.payload.db as unknown as PostgresAdapter
  const session = req.transactionID ? adapter.sessions?.[await req.transactionID] : undefined
  if (!session) throw new Error('Contagem única sem transação do banco')
  const now = Date.now()
  const expire = now + LIMITS[name].duration * 1000
  const table = sql.identifier(RATE_LIMIT_TABLE)
  const { rows } = await session.db.execute(
    sql`insert into ${table} (key, points, expire)
      values (${storedKey(req.payload, name, key)}, 1, ${expire})
      on conflict (key) do update set points = 1, expire = excluded.expire
      where ${table}.expire < ${now}
      returning key`,
  )
  return rows.length > 0 ? expire : null
}

/**
 * A marca gravada por `markFirstInWindow`, pela senha (o fim da janela que ela devolveu): `same`,
 * a mesma marca (mesmo depois da janela, enquanto a limpeza não a apaga); `other`, a marca foi
 * gravada de novo depois; `none`, apagada (`forgetMark` ou a limpeza das vencidas). Lida na
 * transação do `req`, se houver.
 */
export async function markState(
  req: PayloadRequest,
  name: LimitName,
  key: string,
  expire: number,
): Promise<'same' | 'other' | 'none'> {
  const adapter = req.payload.db as unknown as PostgresAdapter
  const session = req.transactionID ? adapter.sessions?.[await req.transactionID] : undefined
  const db = session?.db ?? adapter.drizzle
  const table = sql.identifier(RATE_LIMIT_TABLE)
  const { rows } = await db.execute(
    sql`select expire from ${table} where key = ${storedKey(req.payload, name, key)}`,
  )
  const row = rows[0] as { expire: number | string } | undefined
  if (!row) return 'none'
  return Number(row.expire) === expire ? 'same' : 'other'
}

/** Quais das `keys` têm a marca de `firstInWindow` na janela do limite `name`. */
export async function markedKeys(
  payload: Payload,
  name: LimitName,
  keys: string[],
): Promise<Set<string>> {
  const byStored = new Map(keys.map((key) => [storedKey(payload, name, key), key]))
  if (byStored.size === 0) return new Set()
  const adapter = payload.db as unknown as PostgresAdapter
  const table = sql.identifier(RATE_LIMIT_TABLE)
  const list = sql.join(
    [...byStored.keys()].map((key) => sql`${key}`),
    sql`, `,
  )
  const { rows } = await adapter.drizzle.execute(
    sql`select key from ${table} where key in (${list}) and expire >= ${Date.now()}`,
  )
  return new Set(rows.flatMap((row) => byStored.get((row as { key: string }).key) ?? []))
}

/** Apaga a marca de `firstInWindow`: a próxima vez de `key` conta como a 1ª. */
export async function forgetMark(payload: Payload, name: LimitName, key: string): Promise<void> {
  const adapter = payload.db as unknown as PostgresAdapter
  const table = sql.identifier(RATE_LIMIT_TABLE)
  await adapter.drizzle.execute(
    sql`delete from ${table} where key = ${storedKey(payload, name, key)}`,
  )
}

const NO_IP_ALARM =
  'Pedidos sem o IP do cliente na loja no ar: recusados (confira o TRUSTED_IP_HEADER e o proxy)'

/** A chave de um limite: o IP, mais `extra` (o e-mail). No banco, só o resumo (`Limiter`). */
function limitKey(name: LimitName, headers: Headers, extra?: string): string {
  const ip = ipKey(name, clientIp(headers))
  return extra ? `${ip}|${extra}` : ip
}

/** Um pedido gasto: o resultado e como devolvê-lo (`spendLimit`). */
export type SpentLimit = { result: LimitResult; refund: () => Promise<void> }

const nothingSpent = async () => undefined

/**
 * Gasta 1 pedido do limite `name` para esta chave (o IP, mais `extra`; no banco, o resumo). Passou
 * do limite: `{ ok: false, retryAfter }` em segundos, para o `Retry-After`. Na loja no ar, o
 * pedido sem IP é recusado sem contar (`noIp`, decisão 3 da parte 6): numa chave só, a loja inteira dividiria
 * cada limite.
 *
 * `refund` devolve este pedido, quando ele se mostrou legítimo (a senha certa) ou não testou nada (o
 * recusado também conta). Gasta antes e devolve depois, e não confere antes para gastar só no erro:
 * pedidos ao mesmo tempo não passam do limite.
 */
export async function spendLimit(
  payload: Payload,
  name: LimitName,
  headers: Headers,
  extra?: string,
): Promise<SpentLimit> {
  if (rateLimitsOff()) return { result: { ok: true }, refund: nothingSpent }
  if (!clientIp(headers) && isStoreLive(process.env)) {
    await alarmOwner(payload, 'sem-ip', NO_IP_ALARM)
    const result = { ok: false, retryAfter: NO_IP_RETRY_SECONDS, noIp: true } as const
    return { result, refund: nothingSpent }
  }
  const key = limitKey(name, headers, extra)
  const refundOf = (counted: RateLimiterRes) => {
    const windowEnd = Date.now() + counted.msBeforeNext
    return countedInMemory.has(counted)
      ? nothingSpent
      : () => refundSpent(payload, name, key, windowEnd)
  }
  try {
    const counted = await limiterFor(payload, name).consume(key)
    return { result: { ok: true }, refund: refundOf(counted) }
  } catch (rejection) {
    if (rejection instanceof RateLimiterRes) {
      const retryAfter = Math.max(1, Math.ceil(rejection.msBeforeNext / 1000))
      return { result: { ok: false, retryAfter }, refund: refundOf(rejection) }
    }
    // Erro do banco e da memória juntos: deixa passar e registra (nunca a chave, que tem o IP).
    console.error('Limite de pedidos: falha ao contar', {
      limit: name,
      ...safeErrorFields(rejection),
    })
    return { result: { ok: true }, refund: nothingSpent }
  }
}

/** Quanto o fim da janela, calculado pelo relógio do servidor, pode diferir do gravado. */
const WINDOW_SLACK_MS = 1_000

/**
 * Tira 1 do gasto, nunca abaixo de zero, e só da janela em que ele entrou (a que acaba em
 * `windowEnd`): a seguinte ganharia pedidos a mais (P-1184). Um comando só do banco, para devoluções
 * juntas não passarem do gasto. Falha: só o registro (o pedido fica gasto).
 */
async function refundSpent(
  payload: Payload,
  name: LimitName,
  key: string,
  windowEnd: number,
): Promise<void> {
  try {
    await limiterPool(payload).query(
      `UPDATE ${RATE_LIMIT_TABLE} SET points = points - 1
       WHERE key = $1 AND points > 0 AND expire > $2 AND expire BETWEEN $3 AND $4`,
      [
        storedKey(payload, name, key),
        Date.now(),
        windowEnd - WINDOW_SLACK_MS,
        windowEnd + WINDOW_SLACK_MS,
      ],
    )
  } catch (error) {
    console.error('Limite de pedidos: falha ao devolver', {
      limit: name,
      ...safeErrorFields(error),
    })
  }
}

/** Gasta 1 pedido, sem devolução: só o resultado do `spendLimit`. */
export async function consumeLimit(
  payload: Payload,
  name: LimitName,
  headers: Headers,
  extra?: string,
): Promise<LimitResult> {
  return (await spendLimit(payload, name, headers, extra)).result
}

/**
 * Gasta 1 pedido do limite `name` pela conta (não pelo IP): o pagamento, o Pix aberto, o estado da
 * compra, o pagamento anterior e a troca do e-mail por conta. Passou: `{ ok: false, retryAfter }`.
 */
export function consumeAccountLimit(
  payload: Payload,
  name: LimitName,
  accountId: number,
): Promise<LimitResult> {
  return consumeKeyLimit(payload, name, `conta:${accountId}`)
}

/**
 * Gasta 1 pedido do limite `name` por uma chave que não é o IP (a conta, o endereço que recebe o
 * e-mail; no banco, só o resumo). Passou: `{ ok: false, retryAfter }`. Falha ao contar: deixa
 * passar e registra (nunca a chave).
 */
export async function consumeKeyLimit(
  payload: Payload,
  name: LimitName,
  key: string,
): Promise<LimitResult> {
  if (rateLimitsOff()) return { ok: true }
  try {
    await limiterFor(payload, name).consume(key)
    return { ok: true }
  } catch (rejection) {
    if (rejection instanceof RateLimiterRes) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil(rejection.msBeforeNext / 1000)) }
    }
    console.error('Limite de pedidos: falha ao contar', {
      limit: name,
      ...safeErrorFields(rejection),
    })
    return { ok: true }
  }
}

/** Resposta 429 das rotas da loja, no formato `{ error }` delas, com `Retry-After`. */
function tooManyResponse(retryAfter: number): Response {
  return Response.json(
    { error: TOO_MANY_REQUESTS },
    {
      status: 429,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': String(retryAfter) },
    },
  )
}

/** A recusa de um limite, no formato `{ error }` das rotas: 429, ou 503 no pedido sem IP. */
export function limitedResponse(result: Extract<LimitResult, { ok: false }>): Response {
  if (!result.noIp) return tooManyResponse(result.retryAfter)
  return Response.json(
    { error: NO_CLIENT_IP },
    {
      status: 503,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': String(result.retryAfter) },
    },
  )
}

/**
 * O limite dentro do Payload (hooks e endpoints): passou dele, erro 429 público com a frase e o
 * `Retry-After`. A Local API (servidor, seed, testes) não conta: não vem de fora. Devolve o `refund` do
 * pedido gasto. `refundRefused`: o que passou do limite também volta (o login, D-0097).
 */
export async function limitPayloadRequest(
  req: PayloadRequest,
  name: LimitName,
  extra?: string,
  { refundRefused = false }: { refundRefused?: boolean } = {},
): Promise<SpentLimit['refund']> {
  if (req.payloadAPI === 'local' || !req.headers) return nothingSpent
  const { result, refund } = await spendLimit(req.payload, name, req.headers, extra)
  if (result.ok) return refund
  if (refundRefused) await refund()
  req.responseHeaders ??= new Headers()
  req.responseHeaders.set('Retry-After', String(result.retryAfter))
  req.responseHeaders.set('Cache-Control', 'no-store')
  if (result.noIp) throw new APIError(NO_CLIENT_IP, 503, null, true)
  throw new APIError(TOO_MANY_REQUESTS, 429, null, true)
}
