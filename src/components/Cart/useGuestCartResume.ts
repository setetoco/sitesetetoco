'use client'

import { useEcommerce } from '@payloadcms/plugin-ecommerce/client/react'
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'

import type { User } from '@/payload-types'

import { sayJoinFailedOnce } from './CartJoinWatch'
import {
  forgetGuestCartNote,
  notedGuestCart,
  rawGuestCartNote,
  reloadTo,
  rememberJoinNotice,
  type ResumeResult,
  resumeGuestJoin,
} from './useJoinGuestCart'

/**
 * Uma etapa do checkout já abriu nesta carga da página: daí em diante nada é retomado (juntar
 * mudaria o que está sendo comprado). Vale para a carga inteira, não para uma tela: a Entrega e
 * o Pagamento montam cada um a sua guarda, e a anotação pode nascer depois, noutra aba.
 */
let stepOpened = false

/** Só para os testes: cada um é uma carga nova da página. */
export function resetGuestCartResume(): void {
  stepOpened = false
}

// A anotação só muda por quem junta (`useJoinGuestCart`), e a tela a lê a cada desenho.
const subscribeNothing = () => () => {}
const noteToResume = () => (stepOpened ? null : rawGuestCartNote())

/**
 * O checkout aberto já com a conta e um carrinho de convidado anotado antes do login
 * (`noteGuestCart`): a página recarregou ou fechou entre o login e a junção. Sem juntar, a conta
 * sem carrinho ficaria com o de convidado, que o pagamento recusa, e a que já tem carrinho
 * perderia os itens escolhidos antes de entrar.
 *
 * - `joining`: a etapa espera (também com a sessão ainda conferida). Concluída a junção, o
 *   provider esquece o carrinho do aparelho e a mesma página abre de novo, inteira, com o aviso
 *   da junção (`CartJoinWatch`), como depois de um login. Só antes de a 1ª etapa da carga abrir.
 * - `failed`: não deu para juntar, e a conta não tem itens seus no aparelho para comprar (o
 *   aparelho segue no carrinho de convidado, que o pagamento recusaria, ou sem carrinho); a tela
 *   diz e oferece `retry` (`retrying` enquanto ele corre, com a tela no lugar). A anotação fica.
 * - `none`: nada a retomar. Sem conta, quem junta é a entrada (`useFinishSignIn`); também quando a
 *   conta entrou nesta carga (`signedInHere`): as duas junções ao mesmo tempo se atrapalhariam.
 *   E quando não deu para juntar mas o aparelho mostra o carrinho da conta, com itens: a compra
 *   dele não depende da junção, e a rota fora do ar não trava o checkout. A tela avisa, a
 *   anotação fica, e a próxima carga tenta de novo (aqui, ou o `CartJoinWatch`).
 */
export function useGuestCartResume(
  account: Pick<User, 'id' | 'roles'> | null | undefined,
  signedInHere: boolean,
): { state: 'none' | 'joining' | 'failed'; retrying: boolean; retry: () => void } {
  // No servidor e na hidratação, nada: o `localStorage` só existe no navegador.
  const raw = useSyncExternalStore(subscribeNothing, noteToResume, () => null)
  const noted = useMemo(() => notedGuestCart(raw), [raw])
  const { cart, clearSession } = useEcommerce()
  const [outcome, setOutcome] = useState<'failed' | 'leaving' | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [attempt, retryNow] = useReducer((count: number) => count + 1, 0)
  const accountID = account?.id
  // O admin não compra (`buyerOf`): nada a juntar.
  const admin = Boolean(account?.roles?.includes('admin'))
  const due = noted !== null && !signedInHere && account !== null && !admin
  const cartID = noted?.cartID
  const secret = noted?.secret

  useEffect(() => {
    if (cartID && admin) forgetGuestCartNote()
  }, [cartID, admin])

  /** A junção já tratada: o StrictMode roda o efeito duas vezes, com a mesma. */
  const handled = useRef<Promise<ResumeResult> | null>(null)
  useEffect(() => {
    // Depois da falha, só o "Tentar de novo" pergunta outra vez.
    if ((outcome !== null && !retrying) || !due) return
    if (accountID === undefined || !cartID || !secret) return
    const run = resumeGuestJoin(accountID, { cartID, secret })
    if (handled.current === run) return
    handled.current = run
    // Sem cancelar na limpeza do efeito: a junção feita pede a página nova de qualquer jeito (a
    // anotação sai quando ela conclui, e a tela que desenha nesse meio-tempo desmontaria o efeito).
    void run.then((result) => {
      setRetrying(false)
      if (result.status === 'failed') return setOutcome('failed')
      setOutcome('leaving')
      clearSession()
      rememberJoinNotice(result.notice)
      reloadTo(window.location.pathname + window.location.search)
    })
  }, [outcome, retrying, due, accountID, cartID, secret, attempt, clearSession])

  // O carrinho que o provider mostra é o da conta (não o anotado) e tem o que comprar. Olhado a
  // cada desenho: o provider pode trocar o carrinho do aparelho pelo da conta depois da falha.
  const ownItems =
    cart != null && String(cart.id) !== cartID && Array.isArray(cart.items) && cart.items.length > 0
  let state: 'none' | 'joining' | 'failed' = 'joining'
  if (outcome === 'leaving') state = 'joining'
  else if (!due) state = 'none'
  // Com o "Tentar de novo" correndo, a tela da falha fica: a junção que conclui pede a página
  // nova, e a etapa não abre no meio dela.
  else if (outcome === 'failed') state = ownItems && !retrying ? 'none' : 'failed'

  const skipped = due && outcome === 'failed' && ownItems && !retrying
  // A etapa vai abrir: com a conta conhecida, nada mais é retomado nesta carga.
  const opening = state === 'none' && account !== undefined
  useEffect(() => {
    if (skipped) sayJoinFailedOnce()
    if (opening) stepOpened = true
  }, [skipped, opening])

  const retry = () => {
    setRetrying(true)
    retryNow()
  }
  return { state, retrying, retry }
}
