'use client'

import { useEcommerce } from '@payloadcms/plugin-ecommerce/client/react'
import { useCallback } from 'react'

import { lastSignOut } from '@/components/Account/signOutRequest'

/** Onde o provider do plugin guarda o carrinho do aparelho (o padrão dele, `syncLocalStorage`). */
const CART_KEY = 'cart'
const SECRET_KEY = `${CART_KEY}_secret`
/** Os carrinhos de convidado que uma junção não conseguiu juntar (falha da rota ou sem rede). */
export const PENDING_JOIN_KEY = 'cart_join_pending'
/** Por quanto tempo a junção que falhou é tentada de novo, na próxima entrada da mesma conta. */
export const PENDING_JOIN_TTL_MS = 24 * 60 * 60 * 1000
/**
 * O carrinho de convidado do aparelho na hora do último login pedido (`noteGuestCart`): a página
 * pode recarregar ou fechar entre o login e a junção, e o provider do plugin, ao abrir com a
 * conta, troca o carrinho do aparelho pelo dela. Sem esta anotação, não sobraria o que juntar.
 */
export const JOIN_STARTED_KEY = 'cart_join_started'

/**
 * Quanto o login espera cada junção. A rota pode esperar as travas do carrinho e da conta (um
 * pagamento em andamento) ou a rede parar: o servidor desiste antes (`JOIN_SERVER_TIMEOUT_MS`,
 * em src/lib/cart/mergeGuestCart.ts). Passado o prazo, a tela pergunta de novo antes de avisar
 * (P-1176); sem resposta de novo, é falha (o convidado fica guardado), e a página segue.
 */
export const JOIN_TIMEOUT_MS = 10_000

/**
 * O prazo da entrada inteira, com todos os convidados guardados (P-1169): uma junção só começa
 * com o prazo inteiro dela sobrando; as outras ficam guardadas, para a próxima vez. Cabe uma
 * junção sem resposta e a pergunta de novo, com folga: no navegador o relógio anda alguns ms
 * entre um prazo e outro, e sem ela a pergunta de novo nunca sairia (P-1176).
 */
const JOIN_SLACK_MS = 2_000
export const JOIN_TOTAL_TIMEOUT_MS = 2 * JOIN_TIMEOUT_MS + JOIN_SLACK_MS

export type GuestCart = { cartID: string; secret: string }
type PendingJoin = GuestCart & { userID: string; savedAt: number }

export type JoinResult =
  | { status: 'none' }
  | { status: 'joined'; adjusted: boolean }
  | { status: 'refused' }
  | { status: 'failed' }

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // `localStorage` bloqueado: a junção só não é tentada de novo.
  }
}

/** As junções que falharam antes, de qualquer conta, ainda dentro do prazo. */
function pendingJoins(): PendingJoin[] {
  try {
    const saved = JSON.parse(read(PENDING_JOIN_KEY) ?? 'null') as unknown
    if (!Array.isArray(saved)) return []
    return saved.filter(
      (entry: Partial<PendingJoin> | null): entry is PendingJoin =>
        typeof entry?.cartID === 'string' &&
        typeof entry.secret === 'string' &&
        typeof entry.userID === 'string' &&
        typeof entry.savedAt === 'number' &&
        Date.now() - entry.savedAt < PENDING_JOIN_TTL_MS,
    )
  } catch {
    // Marca ilegível: nada a tentar.
    return []
  }
}

/**
 * Sair da conta (`useSignOut`): as junções guardadas saem do aparelho, de qualquer conta. Cada
 * uma leva o id e o segredo de um carrinho de convidado: com eles, quem usar o navegador depois
 * leria esse carrinho ou o levaria para a própria conta.
 */
export function forgetPendingJoins() {
  write(PENDING_JOIN_KEY, null)
  write(JOIN_STARTED_KEY, null)
}

/**
 * Antes de todo pedido que entra na conta (entrar, o login depois do código do cadastro, a senha
 * nova): anota o carrinho de convidado do aparelho, ou apaga a anotação anterior se não há um.
 * A sessão nasce na resposta, e a junção vem depois (`useFinishSignIn`): se a página recarrega ou
 * fecha no meio, a loja que abrir já com a conta retoma a junção por aqui (`useGuestCartResume`,
 * `CartJoinWatch`). Sem conta: ainda não se sabe quem entra. Vale o mesmo que o login faz: o
 * carrinho do aparelho vai para a conta que entrar nele. Sai quando a junção desse carrinho
 * conclui (`joinGuestsNow`), quando quem entra é o admin e no "Sair". A recusa do pedido não a
 * apaga: a resposta de uma entrada anterior pode ter se perdido com a sessão já aberta, e a
 * anotação que sobra é escrita de novo no próximo pedido de entrada.
 */
export function noteGuestCart(): void {
  const cartID = read(CART_KEY)
  const secret = read(SECRET_KEY)
  write(
    JOIN_STARTED_KEY,
    cartID && secret ? JSON.stringify({ cartID, secret, savedAt: Date.now() }) : null,
  )
}

/** Quem entrou não compra (o admin): não há junção a retomar. */
export function forgetGuestCartNote(): void {
  write(JOIN_STARTED_KEY, null)
}

/** A anotação como está guardada (para quem acompanha a mudança dela). */
export const rawGuestCartNote = (): string | null => read(JOIN_STARTED_KEY)

/** O carrinho anotado, se a anotação é legível e tem menos de 24 horas. */
export function notedGuestCart(raw: string | null = rawGuestCartNote()): GuestCart | null {
  try {
    const saved = JSON.parse(raw ?? 'null') as Partial<GuestCart & { savedAt: number }> | null
    if (
      typeof saved?.cartID !== 'string' ||
      typeof saved.secret !== 'string' ||
      typeof saved.savedAt !== 'number' ||
      Date.now() - saved.savedAt >= PENDING_JOIN_TTL_MS
    )
      return null
    return { cartID: saved.cartID, secret: saved.secret }
  } catch {
    // Anotação ilegível: nada a retomar.
    return null
  }
}

/** A junção sem resposta no prazo da tela: a rota pode ter juntado depois (P-1176). */
type TimedOut = { status: 'timeout' }

async function joinOnServer(guest: GuestCart): Promise<JoinResult | TimedOut> {
  // `AbortController` com `setTimeout`, e não `AbortSignal.timeout`: o mesmo jeito do resto da
  // loja para os aparelhos mais velhos.
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), JOIN_TIMEOUT_MS)
  try {
    const res = await fetch('/conta/carrinho', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(guest),
      signal: controller.signal,
    })
    if (res.ok) {
      // A junção já foi gravada: o corpo que não chega inteiro não a transforma em falha.
      const body = (await res.json().catch(() => ({}))) as { adjusted?: unknown }
      return { status: 'joined', adjusted: body.adjusted === true }
    }
    if (res.status === 409) return { status: 'refused' }
    if (res.status === 404) return { status: 'none' }
    return { status: 'failed' }
  } catch {
    return controller.signal.aborted ? { status: 'timeout' } : { status: 'failed' }
  } finally {
    clearTimeout(deadline)
  }
}

/** O resultado que a tela mostra, das junções feitas (a que falhou e a deste aparelho). */
const worst = (results: JoinResult[]): JoinResult =>
  results.find((r) => r.status === 'failed') ??
  results.find((r) => r.status === 'refused') ??
  (results.some((r) => r.status === 'joined')
    ? {
        status: 'joined',
        adjusted: results.some((r) => r.status === 'joined' && r.adjusted),
      }
    : { status: 'none' })

/** A junção em andamento: a próxima espera por ela. */
let joining: Promise<unknown> = Promise.resolve()

/**
 * Junta ao da conta os convidados guardados dela (as junções que falharam antes) e o do aparelho
 * (`device`), um de cada vez, e guarda os que falharam. Os guardados de outra conta ficam. Uma
 * junção por vez na aba: a da entrada e a da loja aberta (`retryPendingJoins`) leriam a mesma
 * lista, e a última a gravar apagaria as falhas da outra.
 */
function joinGuests(owner: string, device: GuestCart | null): Promise<GuestResult[]> {
  const run = joining.then(() => joinGuestsNow(owner, device))
  joining = run.catch(() => undefined)
  return run
}

/** O que houve com cada convidado de uma rodada de junções. */
type GuestResult = { cartID: string; result: JoinResult }
const resultsOf = (each: GuestResult[]): JoinResult[] => each.map(({ result }) => result)

async function joinGuestsNow(owner: string, device: GuestCart | null): Promise<GuestResult[]> {
  const saved = pendingJoins()
  const signOut = lastSignOut()
  const others = saved.filter((entry) => entry.userID !== owner)
  const guests: PendingJoin[] = saved.filter((entry) => entry.userID === owner)
  if (device && !guests.some((guest) => guest.cartID === device.cartID))
    guests.push({ ...device, userID: owner, savedAt: Date.now() })
  if (guests.length === 0) return []
  const until = Date.now() + JOIN_TOTAL_TIMEOUT_MS
  /** Uma junção, só com o prazo inteiro dela sobrando no prazo total; sem ele, falha sem ir à rede. */
  const join = async (guest: GuestCart): Promise<JoinResult | TimedOut> =>
    until - Date.now() >= JOIN_TIMEOUT_MS ? joinOnServer(guest) : { status: 'failed' }
  const results: GuestResult[] = []
  const failed: PendingJoin[] = []
  for (const guest of guests) {
    const sent = { cartID: guest.cartID, secret: guest.secret }
    let result = await join(sent)
    // Sem resposta no prazo, a rota pode ter juntado depois: a mesma junção de novo, antes de
    // avisar (P-1176). Juntada, o convidado já não existe (404, nada a dizer).
    if (result.status === 'timeout') result = await join(sent)
    if (result.status === 'timeout') result = { status: 'failed' }
    results.push({ cartID: guest.cartID, result })
    // O prazo conta da 1ª falha: tentar de novo não o renova.
    if (result.status === 'failed') failed.push(guest)
    // A junção do carrinho anotado antes do login concluiu: não há mais o que retomar.
    else if (notedGuestCart()?.cartID === guest.cartID) forgetGuestCartNote()
  }
  // A conta saiu, noutra aba, com a junção no ar: o "Sair" já tirou tudo (`forgetPendingJoins`).
  const keep = lastSignOut() === signOut ? [...others, ...failed] : []
  write(PENDING_JOIN_KEY, keep.length > 0 ? JSON.stringify(keep) : null)
  return results
}

/**
 * Depois do login: junta o carrinho de convidado deste aparelho ao da conta pela rota da loja
 * (`POST /conta/carrinho`, src/lib/cart/mergeGuestCart.ts) e tira o carrinho do aparelho do
 * provider (`clearSession`). Quem chama recarrega a página (`reloadTo`): o provider monta de
 * novo e lê só o carrinho da conta. O `onLogin` do plugin não é usado: guardado no render, ele
 * ainda veria o segredo do convidado e faria as junções dele (P-1307, P-1145).
 * - `joined`: entrou (`adjusted`: algo não entrou inteiro, estoque ou fora de venda).
 * - `refused`: o convidado tem pagamento registrado e ficou como estava (409).
 * - `none`: não havia carrinho de convidado, ou ele não existe mais (404).
 * - `failed`: a rota falhou ou não houve rede: cada convidado que falhou fica guardado
 *   (`PENDING_JOIN_KEY`, uma lista, cada um com a conta e a data), e a loja tenta de novo, em 24
 *   horas da 1ª falha, ao abrir já com a mesma conta (`retryPendingJoins`) ou na próxima entrada
 *   dela. Os guardados de outra conta ficam como estão.
 */
export function useJoinGuestCart(): (userID: string | number) => Promise<JoinResult> {
  const { clearSession } = useEcommerce()
  return useCallback(
    async (userID) => {
      const cartID = read(CART_KEY)
      const secret = read(SECRET_KEY)
      const each = await joinGuests(String(userID), cartID && secret ? { cartID, secret } : null)
      clearSession()
      return worst(resultsOf(each))
    },
    [clearSession],
  )
}

/**
 * A loja aberta já com a conta: tenta de novo as junções guardadas dela (P-1163), sem tocar no
 * carrinho do aparelho (que já é o da conta). `none` sem nada guardado, sem ir à rede.
 */
export const retryPendingJoins = (userID: string | number): Promise<JoinResult> =>
  joinGuests(String(userID), null).then((each) => worst(resultsOf(each)))

/**
 * A junção retomada:
 * - `settled`: o carrinho anotado concluiu (juntado, recusado ou já sem existir), ou outro
 *   convidado guardado da conta entrou nela. O carrinho da conta pode ter mudado no servidor:
 *   quem chama esquece o do aparelho e abre a página de novo, com `notice` (o que concluiu; os
 *   que falharam seguem guardados, quietos).
 * - `failed`: nada entrou, e o anotado segue por juntar.
 */
export type ResumeResult = { status: 'settled'; notice: JoinResult } | { status: 'failed' }

/** As junções retomadas em andamento, por conta e carrinho. */
const resuming = new Map<string, Promise<ResumeResult>>()

/**
 * A loja aberta já com a conta e um carrinho de convidado anotado antes do login
 * (`notedGuestCart`): a junção que a entrada não chegou a fazer, com as guardadas da conta
 * (`useGuestCartResume` no checkout, `CartJoinWatch` no resto da loja). Uma por vez na aba para a
 * mesma conta e carrinho: a tela que monta duas vezes, ou o vigia e o checkout juntos, esperam a
 * mesma (a 2ª pergunta acharia o convidado já juntado, 404, e apagaria o aviso da 1ª).
 */
export function resumeGuestJoin(userID: string | number, guest: GuestCart): Promise<ResumeResult> {
  const key = `${userID}:${guest.cartID}`
  let run = resuming.get(key)
  if (!run) {
    run = joinGuests(String(userID), guest)
      .then((each): ResumeResult => {
        const concluded = each.filter(({ result }) => result.status !== 'failed')
        const settled =
          concluded.some(({ cartID }) => cartID === guest.cartID) ||
          concluded.some(({ result }) => result.status === 'joined')
        return settled
          ? { status: 'settled', notice: worst(resultsOf(concluded)) }
          : { status: 'failed' }
      })
      .finally(() => resuming.delete(key))
    resuming.set(key, run)
  }
  return run
}

/** O aviso da junção, guardado para a página que abre depois do login (uma vez). */
const NOTICE_KEY = 'cart_join_notice'
type Notice = 'joined' | 'adjusted' | 'refused' | 'failed'

/** O aviso de um resultado; `null` quando não há o que dizer (nada a juntar). */
export const noticeOf = (result: JoinResult): Notice | null =>
  result.status === 'joined'
    ? result.adjusted
      ? 'adjusted'
      : 'joined'
    : result.status === 'none'
      ? null
      : result.status

/** Guarda o aviso para a página seguinte (`sessionStorage`: só esta aba). */
export function rememberJoinNotice(result: JoinResult) {
  const notice = noticeOf(result)
  try {
    if (notice) sessionStorage.setItem(NOTICE_KEY, notice)
    else sessionStorage.removeItem(NOTICE_KEY)
  } catch {
    // `sessionStorage` bloqueado: só não há aviso.
  }
}

/** O aviso guardado, uma vez (a leitura o apaga). */
export function takeJoinNotice(): Notice | null {
  try {
    const notice = sessionStorage.getItem(NOTICE_KEY)
    sessionStorage.removeItem(NOTICE_KEY)
    return notice === 'joined' ||
      notice === 'adjusted' ||
      notice === 'refused' ||
      notice === 'failed'
      ? notice
      : null
  } catch {
    return null
  }
}

/** Navegação inteira (não a do Next): o provider do carrinho monta de novo, já com a conta. */
export function reloadTo(url: string) {
  window.location.assign(url)
}
