'use client'

import { useEffect, useRef, useState } from 'react'

import { lastSignOut } from '@/components/Account/signOutRequest'
import {
  useShippingQuoteFor,
  type ShippingQuoteView,
} from '@/components/Shipping/useShippingQuoteFor'
import type { CartLineData } from '@/lib/cart/lines'
import type { ShippingServiceKey } from '@/lib/shipping/services'
import { useAuth } from '@/providers/Auth'

/**
 * O que o aparelho guarda (dado funcional, só no navegador do cliente): o CEP e o serviço, nunca o
 * preço, e a conta de quem é o CEP. Sem conta, é o que um visitante digitou: vira da conta que
 * entrar (`claimSavedShipping`).
 */
const STORAGE_KEY = 'frete'

type Saved = { cep: string; servico?: ShippingServiceKey; account?: number }

/** O CEP e o serviço guardados saem do aparelho (a conta saiu: `useSignOut`). */
export function forgetSavedShipping() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // bloqueado: não há o que apagar
  }
}

/**
 * A linha "Entrega" do resumo: sem cotação, com opções e nenhuma escolhida, ou a
 * escolhida. `restoring`: a 1ª cotação do CEP guardado no aparelho ainda não voltou (ou nem se
 * sabe a conta, para lê-lo);
 * o que ela trouxer (a escolha guardada inclusive) não é ação do cliente.
 */
export type CartShipping = { name: string; cents: number } | 'none' | 'choose' | 'restoring'

export type ShippingQuote = {
  view: ShippingQuoteView
  /** O último CEP pedido (ou o guardado), só números: o campo volta com ele. */
  cep: string
  /** O serviço escolhido, se ainda está na cotação. */
  servico: ShippingServiceKey | null
  shipping: CartShipping
  /** Há linha vendável para cotar (sem ela, a rota não é chamada). */
  canQuote: boolean
  calculate: (cep: string) => void
  /**
   * O cliente mudou o CEP do campo: o guardado que ainda não chegou à tela não vem mais, e a cotação
   * que está sendo calculada, ou que espera um item à venda, cai (a resposta trocaria o campo pelas
   * opções no meio da digitação).
   */
  typed: (cep: string) => void
  choose: (servico: ShippingServiceKey) => void
  /** "Alterar": volta ao campo (o CEP fica preenchido). */
  edit: () => void
}

/**
 * O CEP e o serviço que o aparelho guardou. Com a conta `account`, o de outra conta → `null`; com
 * `null`, o de qualquer conta (quem chama decide). Inválido ou bloqueado → `null`. A Entrega também lê.
 */
export function readSaved(account: number | null): Saved | null {
  try {
    if (typeof window === 'undefined') return null
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (typeof value !== 'object' || value === null) return null
    const { cep, servico, account: owner } = value as Record<string, unknown>
    if (typeof cep !== 'string' || !/^\d{8}$/.test(cep)) return null
    if (owner !== undefined && typeof owner !== 'number') return null
    if (account !== null && owner !== undefined && owner !== account) return null
    return {
      cep,
      ...(typeof servico === 'string' ? { servico: servico as ShippingServiceKey } : {}),
      ...(owner === undefined ? {} : { account: owner }),
    }
  } catch {
    return null
  }
}

function writeSaved(saved: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  } catch {
    // Sem armazenamento (modo privado, bloqueado): funciona, só não lembra na volta.
  }
}

/**
 * A Entrega enviou a forma de envio do CEP `cep`: com esse mesmo CEP guardado, o serviço guardado
 * passa a ser o dela (vale a última escolha, no carrinho e na Entrega). Outro CEP guardado, o de
 * outra conta ou nenhuma conta: o que está guardado fica.
 */
export function keepChosenService(
  account: number | null,
  cep: string,
  servico: ShippingServiceKey,
): void {
  if (account === null) return
  const saved = readSaved(account)
  if (saved?.cep !== cep) return
  writeSaved({
    cep: saved.cep,
    servico,
    ...(saved.account === undefined ? {} : { account: saved.account }),
  })
}

/**
 * A conta `account` entrou neste aparelho: o CEP sem dona passa a ser dela, e o de outra conta (que
 * não passou pelo "Sair") sai.
 */
export function claimSavedShipping(account: number): void {
  const saved = readSaved(account)
  if (!saved) forgetSavedShipping()
  else if (saved.account === undefined) writeSaved({ ...saved, account })
}

/**
 * Cotação do frete do carrinho: a casca do `useShippingQuoteFor` (a cotação, a
 * recotação pelos itens e a resposta velha que nunca vence) que liga o CEP ao
 * campo e ao aparelho. Guarda o CEP e o serviço escolhido no
 * `localStorage['frete']` (leitura e escrita em `try/catch`) a cada resposta e a
 * cada escolha, e recota o CEP guardado na volta ao carrinho. "Calcular" sempre
 * cota de novo; outro CEP não herda a escolha do anterior.
 *
 * O CEP guardado é da conta que o digitou, também quando a cotação dele se repete sem conta (a
 * sessão venceu); só um CEP novo troca a dona. Enquanto não se sabe a conta, ele não aparece nem é
 * cotado. Entrou outra conta: o campo volta vazio, e o CEP sai do aparelho.
 */
export function useShippingQuote(
  lines: CartLineData[],
  { onStaleItems }: { onStaleItems?: () => Promise<void> } = {},
): ShippingQuote {
  const user = useAuth().user
  const account = user?.id ?? null
  const known = user !== undefined
  const [saved] = useState(() => (known ? readSaved(account) : null))
  /** O CEP guardado já foi lido: só quando se sabe a conta. */
  const [opened, setOpened] = useState(known)
  /** A conta de quem é o CEP da tela; `null` = digitado sem conta. */
  const [owner, setOwner] = useState(saved?.account ?? null)
  /** O CEP em cotação; `null` = o campo. */
  const [target, setTarget] = useState<string | null>(saved?.cep ?? null)
  const [cep, setCep] = useState(saved?.cep ?? '')
  /**
   * O cliente já mexeu no campo antes da conta, ou pediu uma cotação ("Calcular"): a seguinte não é
   * mais a do CEP guardado.
   */
  const [asked, setAsked] = useState(false)
  /**
   * O campo mostra outro CEP que não o da resposta na tela, e ela ainda não pediu "Calcular"
   * (P-2007): a recotação pelos itens espera, para o resultado do CEP antigo não cair no novo.
   */
  const [away, setAway] = useState(false)
  /** O CEP do último "Calcular", até ser guardado, e a última saída de conta até ali. */
  const calculated = useRef<{ cep: string; lastSignOut: string } | null>(null)
  const quote = useShippingQuoteFor(target, lines, {
    initialService: saved?.servico ?? null,
    onStaleItems,
    holdRequote: away,
  })
  const { view, servico } = quote
  // Ajuste no desenho (padrão do React para estado que segue outro valor).
  if (account !== null && owner !== null && owner !== account) {
    setOwner(null)
    setTarget(null)
    setCep('')
  }

  // A conta chegou depois da tela: o CEP guardado, se é dela e o cliente ainda não pediu outro.
  if (!opened && known) {
    setOpened(true)
    const late = asked ? null : readSaved(account)
    if (late) {
      setOwner(late.account ?? null)
      setCep(late.cep)
      setTarget(late.cep)
      quote.choose(late.servico ?? null)
    }
  }

  useEffect(() => {
    if (account !== null) claimSavedShipping(account)
  }, [account])
  // Cada resposta com opções e cada escolha: o aparelho guarda o CEP e a escolha que vale.
  useEffect(() => {
    if (view.status !== 'ready') return
    // O "Calcular" grava o CEP novo para a conta de agora. A recotação e a escolha só atualizam o
    // que está guardado, sem mudar a dona, ou trocam outro CEP da mesma dona. Sem dona, não trocam:
    // noutra aba, a conta pode ter saído (o CEP também), e quem está lá pode ser outra pessoa.
    const kept = readSaved(null)
    const asking = calculated.current?.cep === view.cep
    // A conta saiu, noutra aba, com esta cotação no ar: o "Sair" já tirou o CEP do aparelho.
    if (asking && calculated.current?.lastSignOut !== lastSignOut()) return
    const same = kept?.cep === view.cep
    const mine = owner ?? account
    const own = mine !== null && kept?.account === mine
    if (!asking && !same && !own) return
    calculated.current = null
    const savedFor = !asking && same ? kept.account : mine
    writeSaved({
      cep: view.cep,
      ...(servico ? { servico } : {}),
      ...(typeof savedFor === 'number' ? { account: savedFor } : {}),
    })
  }, [view, servico, owner, account])

  const options = view.status === 'ready' ? view.body.opcoes : []
  const chosen = options.find((option) => option.servico === servico)
  const restoring = (view.status === 'loading' || !opened) && !asked
  const shipping: CartShipping = chosen
    ? { name: `${chosen.transportadora} ${chosen.nome}`, cents: chosen.precoCentavos }
    : options.length > 0
      ? 'choose'
      : restoring
        ? 'restoring'
        : 'none'

  return {
    view,
    cep,
    servico,
    shipping,
    canQuote: quote.canQuote,
    calculate: (next) => {
      // Outro CEP não herda a escolha do anterior.
      if (next !== cep) {
        quote.choose(null)
        setOwner(account)
      }
      calculated.current = { cep: next, lastSignOut: lastSignOut() }
      setCep(next)
      setAsked(true)
      setAway(false)
      setTarget(next)
      quote.retry()
    },
    choose: quote.choose,
    typed: (next) => {
      setAway(next !== cep)
      // A tecla que a máscara recusa não muda nada.
      if (next === cep) return
      if (!opened) setAsked(true)
      if (view.status === 'loading' || view.status === 'idle') setTarget(null)
    },
    edit: () => setTarget(null),
  }
}
