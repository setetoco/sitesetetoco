import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react'

import type { ShippingQuoteView } from '@/components/Shipping/useShippingQuoteFor'
import { cepSchema } from '@/lib/brFields'
import { useFocusLeave } from '@/components/store/useFocusLeave'
import { unavailableOf } from '@/components/Shipping/messages'
import { NO_DELIVERY } from '@/lib/shipping/messages'
import type { ShippingServiceKey } from '@/lib/shipping/services'

import type { useCheckoutState } from '../CheckoutState'
import { checkedOption, type Form } from './deliveryFields'

/**
 * A Forma de envio do formulário da Entrega: a opção marcada, o aviso sem cotação, "Tentar de
 * novo" e o foco dele, o erro da escolha, a recusa do Pagamento e os avisos a quem monta a
 * tela (`onShippingChange`, `onRestored`, `onQuotingChange`). A ordem dos efeitos do
 * formulário depende do lugar desta chamada nele: não mover.
 */
export function useShippingChoice({
  view,
  servico,
  retry,
  canQuote,
  cep,
  serverError,
  uid,
  hydrated,
  startedRef,
  openingCepRef,
  checkout,
  getValues,
  onShippingChange,
  onRestored,
  onQuotingChange,
}: {
  view: ShippingQuoteView
  servico: ShippingServiceKey | null
  retry: () => void
  canQuote: boolean
  cep: string | null
  serverError: string | undefined
  uid: string
  hydrated: boolean
  startedRef: RefObject<boolean>
  openingCepRef: RefObject<string>
  checkout: ReturnType<typeof useCheckoutState>
  getValues: Form['getValues']
  onShippingChange?: (shipping: { name: string; cents: number } | null) => void
  onRestored?: () => void
  onQuotingChange?: (quoting: boolean) => void
}) {
  /** A opção marcada na tela (a da última cotação). */
  const chosen =
    view.status === 'ready'
      ? view.body.opcoes.find((option) => option.servico === servico)
      : undefined
  /**
   * Sem cotação para escolher: o aviso do cartão, que também trava o "Continuar". "Agora não"
   * com a frase do carrinho (`unavailableOf`: a do limite quando a rota respondeu 429), a
   * mesma que a região viva das opções diz.
   */
  const noQuote =
    view.status === 'error' && view.erro === 'indisponivel'
      ? unavailableOf(view)
      : view.status === 'ready' && view.body.opcoes.length === 0
        ? NO_DELIVERY
        : null
  /**
   * O último envio foi feito com um CEP válido, que a rota não recusou, e sem opção marcada
   * (consultando, não: o envio espera a cotação em vez de acusar). O envio com escolha, sem CEP ou com o CEP recusado não cobra a
   * escolha depois: trocar o CEP não traz o erro de volta, e o CEP digitado depois do envio
   * espera o próximo.
   */
  const [choiceAsked, setChoiceAsked] = useState(false)
  if (choiceAsked && chosen) setChoiceAsked(false)
  /**
   * O erro da escolha: desde esse envio até haver escolha, com um CEP válido que a rota não
   * recusou. Sem cotação, quem fala é o aviso do cartão.
   */
  const shippingMissing = choiceAsked && !chosen && cep !== null && !noQuote && !serverError
  /** Há rádios na tela (a cotação respondeu com opções). */
  const hasOptions = view.status === 'ready' && view.body.opcoes.length > 0
  const shippingIds = useMemo(
    () => ({
      firstOption: `${uid}shipping`,
      error: `${uid}shippingError`,
      noQuote: `${uid}shippingNoQuote`,
      retry: `${uid}shippingRetry`,
      refusal: `${uid}shippingRefusal`,
    }),
    [uid],
  )

  /**
   * A forma de envio que o Pagamento recusou (sumiu, ou não foi confirmada): a mensagem do
   * servidor, no cartão, desde o 1º desenho (lida sem consumir o pedido de foco: quem o consome
   * e traz o foco é o formulário). Uma mensagem por vez: sai quando ela escolhe, quando outro
   * CEP é cotado, quando o envio cobra a escolha, e quando a cotação do CEP dela não traz o
   * que escolher (o aviso do cartão ou o erro do CEP tomam o lugar).
   */
  const [refusal, setRefusal] = useState(() => {
    const request = checkout.peekFocusRequest()
    return request !== null && request !== 'cpf' && request.field === 'shipping'
      ? request.message
      : null
  })
  const otherCep = view.status !== 'idle' && view.cep !== checkout.delivery?.postalCode
  if (refusal !== null && (chosen || choiceAsked || noQuote || serverError || otherCep)) {
    setRefusal(null)
  }
  /**
   * A opção que ela marcou saiu numa recotação do mesmo CEP que ainda traz opções (os itens
   * mudaram, "Tentar de novo"): o aviso de escolher de novo, até ela escolher. `cep`: o CEP em
   * que havia opção marcada nesta tela. Outro CEP não avisa (a escolha era do anterior), nem a
   * opção guardada que não veio na 1ª cotação (ela não a viu marcada aqui).
   */
  const [marked, setMarked] = useState<{ cep: string; dropped: boolean } | null>(null)
  const markedNow =
    view.status === 'idle'
      ? null
      : chosen
        ? marked?.cep === view.cep && !marked.dropped
          ? marked
          : { cep: view.cep, dropped: false }
        : marked?.cep !== view.cep
          ? null
          : hasOptions && !marked.dropped
            ? { cep: marked.cep, dropped: true }
            : marked
  if (markedNow !== marked) setMarked(markedNow)
  /** Uma mensagem por vez: o erro da escolha (o envio) e a recusa do Pagamento falam antes. */
  const choiceDropped = (marked?.dropped ?? false) && hasOptions && !choiceAsked && refusal === null

  // A mensagem saiu com o foco nela, sem ação do cliente no foco (a resposta chegou, ou o
  // ponteiro marcou a opção sem levar o foco): vai ao que a substituiu, nunca ao `body`.
  const refusalRef = useRef<HTMLParagraphElement>(null)
  const refusalFocus = useFocusLeave(refusalRef, refusal !== null, () => {
    const target = serverError
      ? document.getElementById(`${uid}postalCode`)
      : (document.getElementById(shippingIds.noQuote) ??
        checkedOption(shippingIds.firstOption) ??
        document.getElementById(shippingIds.firstOption))
    target?.focus()
  })

  /**
   * "Tentar de novo" em andamento (o CEP dele e a frase que estava na tela): até a resposta, o
   * aviso e o botão ficam, e o foco fica no botão. O botão não gira: quem diz a espera é o
   * esqueleto das opções (um indicador por bloco). Outro CEP no meio encerra.
   */
  const [retrying, setRetrying] = useState<{ cep: string; notice: string } | null>(null)
  const retryPending = retrying !== null && view.status === 'loading' && view.cep === retrying.cep
  if (retrying !== null && !retryPending) setRetrying(null)
  /** O aviso do cartão: sem cotação, ou tentando de novo. */
  const shippingNotice = noQuote ?? (retryPending ? retrying.notice : null)
  /** O foco no rádio marcado ou no 1º; sem opções, no que sobrou: o botão, o aviso ou o CEP. */
  const focusWhatIsLeft = useCallback(() => {
    const target =
      checkedOption(shippingIds.firstOption) ??
      document.getElementById(shippingIds.firstOption) ??
      document.getElementById(shippingIds.retry) ??
      document.getElementById(shippingIds.noQuote) ??
      document.getElementById(`${uid}postalCode`)
    target?.focus()
  }, [shippingIds, uid])
  /** O pedido de foco do "Tentar de novo": vale só para a resposta dele. */
  const retryFocus = useRef(false)
  const retryQuote = () => {
    // Consultando, o botão segue na tela: outro clique não cota de novo. Vale para "agora não"
    // e para "não entregamos" (o Melhor Envio pode ter recusado os serviços só por um momento).
    if (noQuote === null || view.status === 'idle' || view.status === 'loading') return
    retryFocus.current = true
    setRetrying({ cep: view.cep, notice: noQuote })
    retry()
  }
  // A resposta do "Tentar de novo" pode tirar da tela o botão em foco. Antes da pintura: o
  // foco nunca cai no `body`.
  useLayoutEffect(() => {
    if (!retryFocus.current || retryPending) return
    retryFocus.current = false
    // O foco tem dono: o botão que ficou (a rota fora de novo) ou o controle aonde o cliente
    // foi enquanto consultava (WCAG 3.2.2).
    const active = document.activeElement
    if (active && active !== document.body) return
    focusWhatIsLeft()
  }, [retryPending, focusWhatIsLeft])

  // O rádio em foco saiu numa recotação que ela não pediu (os itens mudaram), ou saíram todos:
  // o foco vai ao que ficou, nunca ao `body`. `visible` falso: quem decide é sempre o `onLeave`.
  const optionsRef = useRef<HTMLDivElement>(null)
  const optionsFocus = useFocusLeave(optionsRef, false, focusWhatIsLeft)

  // O resumo do pedido acompanha a opção marcada: nome e preço (a recotação pode mudar o
  // preço) ou `null`. Só quando muda: o `ref` guarda o último enviado.
  const chosenName = chosen ? `${chosen.transportadora} ${chosen.nome}` : null
  const chosenCents = chosen?.precoCentavos ?? 0
  const reported = useRef<string | null>(null)
  useEffect(() => {
    if (!onShippingChange) return
    const key = chosenName === null ? null : `${chosenName}|${chosenCents}`
    if (reported.current === key) return
    reported.current = key
    onShippingChange(chosenName === null ? null : { name: chosenName, cents: chosenCents })
  }, [chosenName, chosenCents, onShippingChange])

  // Depois do efeito acima: o frete restaurado e este aviso saem na mesma rodada. Espera os
  // valores iniciais e, com o CEP da abertura ainda no campo e válido (lido dele: o `cep`
  // deste desenho ainda pode ser o de antes deles), a 1ª resposta da cotação. Outro CEP no
  // campo antes dela: o que estava salvo não volta mais, e a espera já é ação do cliente.
  const restoredSent = useRef(false)
  useEffect(() => {
    if (!onRestored || restoredSent.current || !startedRef.current) return
    const typed = getValues('postalCode')
    const quoting =
      canQuote && typed === openingCepRef.current && cepSchema.safeParse(typed).success
    if (quoting && (view.status === 'idle' || view.status === 'loading')) return
    restoredSent.current = true
    onRestored()
  }, [hydrated, view, canQuote, getValues, onRestored, startedRef, openingCepRef])

  // A cotação rodando, para o resumo. Na mesma rodada do `onShippingChange`: o frete que sai
  // da tela com o CEP novo e este aviso chegam juntos (o Total sem frete não é anunciado).
  const quoteRunning = view.status === 'loading'
  useEffect(() => {
    onQuotingChange?.(quoteRunning)
  }, [quoteRunning, onQuotingChange])

  return {
    chosen,
    noQuote,
    setChoiceAsked,
    shippingMissing,
    hasOptions,
    shippingIds,
    shippingNotice,
    retryQuote,
    refusal,
    choiceDropped,
    refusalRef,
    refusalFocus,
    optionsRef,
    optionsFocus,
  }
}
