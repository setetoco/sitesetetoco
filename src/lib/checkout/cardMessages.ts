/**
 * Cartão recusado → categoria (`refusalKindOf`, no servidor) → mensagem para o cliente
 * (`refusalMessage`, na tela), pelo `status_detail` da API de Orders do Mercado Pago, guardado
 * como veio (`transactions.payments[].status_detail`; lista oficial "Por que
 * um pagamento é recusado", conferida e medida no sandbox com os titulares de teste em
 * 05/12/2026; tabela aprovada pelo dono). O que houve + o que fazer (conferir os dados,
 * outro cartão ou Pix), sem culpar o cliente. Só texto, sem nada de servidor: a tela do
 * cartão usa direto. Cai no texto genérico todo código desconhecido. A Confirmação
 * (`ConfirmationView.tsx`, `refusal`) usa este mapa só para a tentativa de cartão (a `forma`
 * que o servidor manda): um Pix recusado nunca recebe texto de cartão. Lá, as categorias de
 * `PANEL_ONLY` (parcelas, pagamento duplicado) ficam com o texto geral: o texto delas é do
 * painel do Cartão.
 */

const OTHER_CARD = 'Use outro cartão ou pague com Pix.'
const NOT_APPROVED = `Não foi possível aprovar o pagamento com este cartão. ${OTHER_CARD}`
const GENERIC = `Não foi possível aprovar o pagamento. ${OTHER_CARD}`

const NO_LIMIT = `O cartão não tem limite disponível para esta compra. ${OTHER_CARD}`
const BANK_REFUSED = `O banco recusou o pagamento. ${OTHER_CARD}`
const CHECK_DATA = 'Confira os dados do cartão e tente de novo.'

/**
 * A categoria da recusa: o que vai ao navegador no lugar do `status_detail` cru (P-1132), uma por
 * texto. O motivo exato (o de risco, os códigos novos) fica no banco, no painel e no histórico.
 */
export const REFUSAL_KINDS = [
  'dados',
  'conferir',
  'limite',
  'autorizar',
  'bloqueado',
  'tentativas',
  'parcelas',
  'banco',
  'nao_aprovado',
  'valor',
  'duplicado',
  'autenticacao',
  'geral',
] as const
export type RefusalKind = (typeof REFUSAL_KINDS)[number]

export const isRefusalKind = (value: unknown): value is RefusalKind =>
  typeof value === 'string' && (REFUSAL_KINDS as readonly string[]).includes(value)

const KIND_OF: Record<string, RefusalKind> = {
  // Número, validade ou código de segurança: a Orders junta os três num código só.
  bad_filled_card_data: 'dados',
  // Costuma ser o token vencido ou já usado: o Brick gera outro a cada envio.
  invalid_card_token: 'dados',
  // Erro técnico, e também o que o sandbox devolve ao pagamento duplicado: a compra pode já
  // ter sido aprovada, então nunca "tente de novo" sem conferir (dono, 05/12/2026).
  processing_error: 'conferir',
  insufficient_amount: 'limite',
  card_insufficient_amount: 'limite',
  required_call_for_authorize: 'autorizar',
  card_disabled: 'bloqueado',
  max_attempts_exceeded: 'tentativas',
  invalid_installments: 'parcelas',
  rejected_by_issuer: 'banco',
  cc_rejected_other_reason: 'banco',
  high_risk: 'nao_aprovado',
  // Valor acima do teto do meio de pagamento.
  amount_limit_exceeded: 'valor',
  cc_rejected_duplicated_payment: 'duplicado',
  // O desafio do 3DS (D-0039): a cliente não passou na confirmação do banco, ou não a concluiu
  // nos 40 min (página "Status da transação" da API de Orders).
  cc_rejected_3ds_challenge: 'autenticacao',
  '3ds_challenge_expired': 'autenticacao',
  // O cartão encerrado por tempo (`fromOrder`): só o desafio do 3DS deixa a order do cartão à
  // espera da cliente; o texto serve à recusa e ao tempo esgotado (D-0054).
  expired: 'autenticacao',
}

/** A categoria do `status_detail` (no servidor); desconhecido ou vazio → `geral`. */
export const refusalKindOf = (statusDetail: string | null | undefined): RefusalKind =>
  statusDetail && Object.hasOwn(KIND_OF, statusDetail) ? KIND_OF[statusDetail]! : 'geral'

const MESSAGES: Record<RefusalKind, string> = {
  dados: CHECK_DATA,
  conferir:
    'Não conseguimos confirmar este pagamento. Antes de tentar de novo, confira no app do seu cartão se a compra foi aprovada.',
  limite: NO_LIMIT,
  autorizar:
    'O banco do cartão pede que você autorize este pagamento. Fale com o banco e tente de novo, ou pague com Pix.',
  bloqueado:
    'O cartão não está liberado para compras online. Fale com o banco, use outro cartão ou pague com Pix.',
  tentativas: `Você chegou ao limite de tentativas com este cartão. ${OTHER_CARD}`,
  parcelas:
    'Este cartão não aceita pagar nesse número de parcelas. Escolha outra opção, use outro cartão ou pague com Pix.',
  banco: BANK_REFUSED,
  nao_aprovado: NOT_APPROVED,
  valor: `O valor passa do limite permitido para este cartão. ${OTHER_CARD}`,
  duplicado:
    'Um pagamento igual a este acabou de ser feito. Confira no app do seu cartão se ele foi aprovado antes de tentar de novo. Se quiser pagar de novo, use outro cartão ou pague com Pix.',
  // Lote da parte 4 (D-0054): o banco recusou ou o tempo acabou; nada foi cobrado, "tente de novo" vale.
  autenticacao:
    'A confirmação no seu banco não foi concluída. Tente de novo, use outro cartão ou pague com Pix.',
  geral: GENERIC,
}

/** O texto da recusa do cartão pela categoria; sem ela, o genérico. */
export const refusalMessage = (kind: RefusalKind | undefined): string => MESSAGES[kind ?? 'geral']

/**
 * Quanto o cartão fica pausado pelo teto de recusas, contado da recusa que atingiu o teto
 * (`src/lib/rateLimit/cardRefusals.ts`). Aqui, sem nada de servidor, porque a tela do Cartão
 * também o usa: passada a hora inteira, oferece "Tentar o cartão de novo" (P-1190).
 */
export const CARD_PAUSE_SECONDS = 60 * 60

/**
 * O cartão pausado pelo teto de recusas (D-0057, decisão 4 da parte 6, no lugar dos números da
 * D-0044: 3 recusas numa hora na conta, 10 no IP; src/lib/rateLimit/cardRefusals.ts): a resposta
 * da recusa que atingiu o teto e a do "Pagar" com cartão durante a pausa. Texto do dono (lote da
 * parte 4, D-0054). Sem o prazo: a pausa pode ter menos de 1 h restante, e o número ajudaria o
 * robô.
 */
export const CARD_PAUSED =
  'Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Pague com Pix ou tente o cartão mais tarde.'

/**
 * O mesmo, quando a recusa que pausou pode ter cobrado (`conferir`: erro técnico; `duplicado`:
 * um pagamento igual acabou de ser feito): antes de pagar com Pix, conferir no app do cartão.
 * Texto do dono (lote da parte 4, D-0054).
 */
export const CARD_PAUSED_CHECK =
  'Antes de pagar de novo, confira no app do seu cartão se a compra foi aprovada. Por segurança, pausamos o pagamento com cartão depois de algumas tentativas recusadas. Se precisar, pague com Pix.'

/** O texto da recusa que pausou o cartão, pela categoria dela. */
export const pausedMessage = (kind: RefusalKind | undefined): string =>
  kind === 'conferir' || kind === 'duplicado' ? CARD_PAUSED_CHECK : CARD_PAUSED
