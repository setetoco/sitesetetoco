'use client'

import { useCart } from '@payloadcms/plugin-ecommerce/client/react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { usePurchasedCartExit } from '@/components/Cart/PurchasedCartWatch'
import { useCartActions } from '@/components/Cart/useCartActions'
import { useGuestCartResume } from '@/components/Cart/useGuestCartResume'
import { cartSummary, toCartLines, type CartLineData } from '@/lib/cart/lines'
import { useAuth } from '@/providers/Auth'
import { contactSchema, deliverySchema } from '@/lib/checkout/contract'
import { emailSchema } from '@/lib/emailRule'
import type { Cart } from '@/payload-types'

import { shippingSchema, useCheckoutState, type CheckoutData } from './CheckoutState'
import { sessionEnded } from './endedSession'

const subscribeNothing = () => () => {}

/**
 * A Entrega está completa? E-mail válido, contato e endereço pelas regras da
 * tela e do servidor (`src/lib/checkout/contract.ts`) e um frete escolhido, no formato do
 * estado (`shippingSchema`).
 */
const hasCompleteDelivery = ({ email, contact, delivery, shipping }: CheckoutData) =>
  emailSchema.safeParse(email).success &&
  contactSchema.safeParse(contact).success &&
  deliverySchema.safeParse(delivery).success &&
  shippingSchema.safeParse(shipping).success

/**
 * Quem pode estar nesta tela do checkout (spec, "Telas" 11 e 14). Nada se decide
 * antes de o carrinho e o estado do checkout serem conhecidos (`checking`): o
 * carrinho salvo carregando ou o `sessionStorage` ainda não lido (um F5 no
 * Pagamento mandaria à Entrega com os dados guardados). O carrinho que não chegou
 * no prazo dá `error` (a tela mostra o `CartLoadError`).
 *
 * Antes de tudo, o carrinho já comprado (`purchasedAt`; de convidado ou da conta) sai do navegador e o
 * `/carrinho` abre numa carga nova, vazio, com o aviso "Este carrinho já foi comprado.".
 * Quem o tira é o vigia único da loja (`PurchasedCartWatch`); aqui, só `checking` enquanto
 * a página sai, sem o roteador (se ela não sair no prazo da saída, 30 s, `error`). Vale também para o carrinho que chega comprado com a tela
 * aberta (o painel o lê de novo no 409 do pagamento; a aba que volta à vista também).
 *
 * `paying`: o Pagamento acompanha um pagamento (o código Pix à vista, uma tentativa
 * sendo conferida ou o "Pagar" do cartão em envio). Com ele, o vigia espera (`usePurchasedCartExit`) e o carrinho comprado
 * não tira ninguém do lugar (nem a regra 1, se a compra levou a última unidade): a tela
 * segue pronta e a espera leva à Confirmação, onde o cliente vê o pedido e o carrinho sai.
 * É o Pix pago no app do banco: ao voltar à aba, o carrinho é lido de novo na mesma hora em
 * que o estado é conferido. Acabada a espera sem confirmação, vale o parágrafo acima.
 * Enquanto a guarda segura o carrinho comprado, as `lines` são as da última vez em que a
 * tela esteve pronta com ele ainda por comprar: o carrinho como o cliente o pagou. O relido
 * já vem com o estoque que a própria compra baixou, e a linha, julgada por ele, sairia do
 * Subtotal (acima do estoque ou indisponível): o resumo e os totais cairiam no meio da espera.
 * Só o comprado fica assim: o que muda sem estar comprado (outra aba) segue o de agora, e é
 * dele o total de uma tentativa nova (a do carrinho comprado o servidor recusa antes do total).
 *
 * Depois, nesta ordem, com `router.replace` (o "voltar" do navegador não prende o
 * cliente; `checking` enquanto isso):
 * 1. carrinho vazio (sem linhas, `canCheckout` falso), com linha que não pode ser paga
 *    (o `/carrinho` mostra o motivo na linha) ou o já comprado que o vigia não tirou (o
 *    navegador não deixou apagar as chaves) → `/carrinho`;
 * 2. no Pagamento, sem login (a sessão ainda conferida: `checking`) ou com a Entrega
 *    incompleta → `/checkout/entrega` (que pede o login no lugar do formulário);
 * 3. no Pagamento, sem o CPF em memória (some no F5), vale o Pix reabrível
 *    (`pixReopen`): `'none'` (o padrão) → `/checkout/entrega`, que foca o CPF
 *    (`takeFocusRequest`); `'checking'` → `checking`, sem redirecionar;
 *    `'available'` → abre (o código volta sem pedir nada); `'limited'` (a rota respondeu
 *    429: não se sabe se há Pix aberto) → abre, e a tela mostra a frase do limite no lugar
 *    das formas, sem mandar à Entrega (P-1716).
 *
 * `pixReopen: 'checking'` só segura a regra 3; as regras 1 e 2 valem com
 * qualquer valor. Por isso chame a rota do Pix sem esperar `ready` (sem o CPF, o
 * `status` fica `checking` até ela responder); erro da rota vira `'none'`.
 *
 * `lines` são as linhas do carrinho (as da `/carrinho`; na espera com o carrinho
 * comprado, as de antes da compra: ver `paying`): o resumo e o pagamento usam estas,
 * sem montar de novo.
 *
 * `signingIn`: a carga começou sem conta e a conta entrou aqui, pelo bloco da conta da
 * Entrega. Até a página abrir de novo (`useFinishSignIn`), nada muda: `ready`, as linhas de
 * antes e nenhum redirecionamento (a junção esvazia o carrinho do provider, e o `/carrinho`
 * correria com a recarga); a Entrega segue com o bloco da conta, nunca o formulário.
 *
 * Antes das regras acima, o carrinho de convidado que a entrada não chegou a juntar à conta (a
 * página recarregou entre o login e a junção; `useGuestCartResume`): `checking` enquanto junta e
 * até a página abrir de novo, já com o carrinho da conta, e `joinFailed` se não deu e a conta
 * não tem itens seus no aparelho para comprar (a tela diz e oferece `retryJoin`, nunca o
 * carrinho vazio). Nada redireciona nesse meio-tempo: o carrinho do aparelho ainda não é o que
 * vai ser comprado. Só antes de a 1ª etapa da carga abrir.
 *
 * E antes de todas: a sessão que acabou sem o "Sair", com o carrinho da conta ainda salvo no
 * aparelho e a página recarregada (`sessionEnded`). O visitante não lê esse carrinho, e a regra 1
 * diria "carrinho vazio" com os itens guardados na conta: a Entrega dá `sessionEnded` (o bloco da
 * conta com o aviso, sem esperar o carrinho que não vem) e o Pagamento vai a ela. Quem entra pelo
 * bloco fica nele até a página abrir de novo.
 */
export function useCheckoutGuard(
  step: 'entrega' | 'pagamento',
  {
    pixReopen = 'none',
    paying = false,
  }: { pixReopen?: 'checking' | 'available' | 'none' | 'limited'; paying?: boolean } = {},
): {
  status: 'checking' | 'ready' | 'error' | 'joinFailed' | 'sessionEnded'
  lines: CartLineData[]
  signingIn: boolean
  /** Lê de novo o carrinho e o estoque (o frete recusou os itens, P-1118; `useCartActions`). */
  reread: () => Promise<void>
  /** Tenta de novo a junção do carrinho de convidado (`joinFailed`). */
  retryJoin: () => void
  /** O "Tentar de novo" da junção está correndo: a tela da falha fica no lugar. */
  joinRetrying: boolean
} {
  const cart = useCart().cart as Cart | undefined
  // Um `useCartActions` por tela: o mesmo estado e estoque da `/carrinho`.
  const { stock, state: cartState, reread } = useCartActions({ holdsPurchased: paying })
  const checkout = useCheckoutState()
  const { requestFocus } = checkout
  const router = useRouter()
  const { user: account, unsure } = useAuth()
  // A carga da Entrega começou sem conta: a conta que aparece depois entrou pelo bloco da conta,
  // e a página vai abrir de novo (`useFinishSignIn`) depois da junção, que esvazia o carrinho do
  // provider. Só na Entrega: no Pagamento não há bloco, e nada pula as conferências.
  const [guestHere, setGuestHere] = useState(false)
  if (account === null && !guestHere) setGuestHere(true)
  const signingIn = step === 'entrega' && guestHere && Boolean(account)
  // A sessão acabou sem o "Sair" (o carrinho da conta ainda salvo no aparelho, sem ninguém para
  // lê-lo). Lido depois da hidratação: só o navegador sabe. Só com o servidor dizendo
  // "visitante": as leituras da conta que falharam todas (`unsure`) não provam que ela acabou.
  const endedHere = useSyncExternalStore(subscribeNothing, sessionEnded, () => false)
  const overNow = account === null && !unsure && endedHere && !cart
  // A Entrega mostrou o aviso: quem entra pelo bloco fica nele até a página abrir de novo.
  const [shownOver, setShownOver] = useState(false)
  if (step === 'entrega' && overNow && !shownOver) setShownOver(true)
  const sessionOver = overNow || (shownOver && signingIn)
  // A conta que entrou nesta carga junta pela entrada; a que já abriu logada retoma aqui.
  const resume = useGuestCartResume(account, guestHere)
  const leaving = usePurchasedCartExit(paying)
  // Também enquanto não se sabe se há Pix aberto (o F5, ou o limite de perguntas): ele pode voltar.
  const pixOpen = paying || pixReopen === 'checking' || pixReopen === 'limited'
  const current = useMemo(() => toCartLines(cart, stock, { pixOpen }), [cart, stock, pixOpen])
  /** O carrinho comprado que a espera do pagamento segura (ver `paying`). */
  const held = paying && Boolean(cart?.purchasedAt)
  /** As linhas da última vez em que a tela esteve pronta sem segurar um carrinho comprado. */
  const [payable, setPayable] = useState<CartLineData[] | null>(null)

  let status: 'checking' | 'ready' | 'error' | 'joinFailed' | 'sessionEnded' = 'ready'
  let redirect: '/carrinho' | '/checkout/entrega' | null = null
  let focusCpf = false
  const payment = step === 'pagamento'

  // O `error` vem antes do `leaving`: a saída do carrinho comprado que não aconteceu no
  // prazo (`useCartState`) mostra o "recarregar", não o esqueleto para sempre.
  if (sessionOver) {
    // Só compra quem tem conta (D-0036): a Entrega pede o login, com o aviso da sessão.
    if (payment) redirect = '/checkout/entrega'
    else status = 'sessionEnded'
  } else if (signingIn) {
    // pronta e parada até a recarga: as linhas de antes, sem redirecionar (o carrinho vazio da
    // junção levaria ao /carrinho, no meio da recarga)
  } else if (resume.state === 'failed') {
    status = 'joinFailed'
  } else if (resume.state === 'joining' && !(account === undefined && cartState === 'error')) {
    // Com a sessão que não responde, o erro do carrinho ainda aparece, abaixo.
    status = 'checking'
  } else if (cartState === 'error') {
    status = 'error'
  } else if (leaving || !checkout.hydrated || cartState === 'loading') {
    status = 'checking'
  } else if (held) {
    // pronta: a espera do pagamento leva à Confirmação
  } else if (cart?.purchasedAt || !cartSummary(current).canCheckout) {
    redirect = '/carrinho'
  } else if (payment && account === undefined) {
    status = 'checking'
  } else if (payment && account === null) {
    // Só compra quem tem conta (D-0036): a Entrega pede o login.
    redirect = '/checkout/entrega'
  } else if (payment && !hasCompleteDelivery(checkout)) {
    redirect = '/checkout/entrega'
  } else if (payment && !checkout.cpf && pixReopen === 'checking') {
    status = 'checking'
  } else if (payment && !checkout.cpf && pixReopen === 'none') {
    redirect = '/checkout/entrega'
    focusCpf = true
  }
  if (redirect) status = 'checking'
  const frozen = held || signingIn
  if (status === 'ready' && !frozen && payable !== current) setPayable(current)

  useEffect(() => {
    if (!redirect) return
    if (focusCpf) requestFocus('cpf')
    router.replace(redirect)
  }, [redirect, focusCpf, requestFocus, router])

  return {
    status,
    lines: frozen ? (payable ?? current) : current,
    signingIn,
    reread,
    retryJoin: resume.retry,
    joinRetrying: resume.retrying,
  }
}
