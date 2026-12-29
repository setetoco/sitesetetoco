'use client'

import { useReducer, useState, type ComponentProps, type ReactNode } from 'react'

import { AccountGate } from '@/components/Account/AccountGate'
import { CartJoinError } from '@/components/Cart/CartJoinError'
import { CartLoadError } from '@/components/Cart/CartLoadError'
import { LoadingAnnouncer, SkeletonText } from '@/components/store/Skeleton'
import { useAuth } from '@/providers/Auth'
import { cn } from '@/utilities/cn'

import {
  CARD,
  CONTAINER,
  FORM_CELL,
  GRID,
  SkeletonCopy,
  SUMMARY_CELL,
  SummarySkeleton,
} from './CheckoutStepLayout'
import { CheckoutNoScript } from './CheckoutNoScript'
import { CheckoutSteps } from './CheckoutSteps'
import { CheckoutSummary } from './CheckoutSummary'
import { DELIVERY_COPY as COPY } from './deliveryCopy'
import { DeliveryForm } from './DeliveryForm'
import { SESSION_ENDED } from './endedSession'
import { useCheckoutGuard } from './useCheckoutGuard'
import { useStepHeadingFocus } from './useStepHeadingFocus'

type Shipping = ComponentProps<typeof CheckoutSummary>['shipping']

/** Um campo falso (o `FieldShell`): o rótulo, a dica (se houver) e o controle de 44 px. */
function SkeletonField({
  className,
  hint,
  control = 'h-11',
}: {
  className?: string
  hint?: string
  control?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <SkeletonText className="text-sm leading-compacta" bar="h-3 w-24" />
      {hint ? <SkeletonCopy className="text-sm">{hint}</SkeletonCopy> : null}
      <span className={cn('esqueleto rounded-controle', control)} />
    </div>
  )
}

/** Um cartão falso (o `Card` do `DeliveryForm`): o número, o título, a introdução e o conteúdo. */
function SkeletonCard({ intro, children }: { intro: string; children: ReactNode }) {
  return (
    <div className={CARD}>
      <div className="flex items-center gap-3">
        <span className="esqueleto size-7.5 shrink-0 rounded-controle" />
        <SkeletonText className="font-display text-xl leading-titulo" bar="h-5 w-44" />
      </div>
      <SkeletonCopy className="mt-1.5 mb-4.5 text-sm text-pretty sm:ml-10.5">{intro}</SkeletonCopy>
      {children}
    </div>
  )
}

/** O fim do formulário falso: "Voltar ao carrinho", o botão de envio (`Button` `lg`) e a nota. */
function SkeletonActions() {
  return (
    <div>
      <div className="flex flex-col-reverse items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
        <SkeletonText className="min-h-11 justify-center text-sm" bar="h-3 w-36" />
        <span className="esqueleto flex min-h-12 items-center justify-center gap-2 rounded-controle border border-transparent px-6 py-2.5 font-texto text-lg leading-compacta font-semiforte">
          <span className="invisible">{COPY.submit}</span>
          <span className="size-4 shrink-0" />
        </span>
      </div>
      <SkeletonText className="mt-2.5 justify-center text-xs sm:justify-end" bar="h-2.5 w-56" />
    </div>
  )
}

/**
 * Esqueleto enquanto a guarda confere o carrinho e o estado do checkout (spec
 * "Carregando"; docs/04-frontend/telas/checkout.md, Checkout 5): a mesma grade, o resumo, os 3
 * cartões e o fim do formulário, com as caixas e os textos da tela pronta sem
 * endereço (o endereço nasce só com o CEP): o rodapé não sai do lugar quando ela
 * chega. Anuncia "Carregando…" uma vez; os blocos ficam ocultos do leitor.
 */
function DeliverySkeleton() {
  return (
    <div data-slot="delivery-skeleton">
      <LoadingAnnouncer />
      <div aria-hidden className={GRID}>
        <div className={SUMMARY_CELL}>
          <SummarySkeleton />
        </div>
        <div className={cn(FORM_CELL, 'flex flex-col gap-4.5')}>
          <SkeletonCard intro={COPY.identification}>
            <div className="grid gap-3.5 sm:grid-cols-2">
              {/* o e-mail da conta, com a dica dela (o formulário só monta com login) */}
              <SkeletonField className="sm:col-span-2" hint={COPY.accountHint} />
              <SkeletonField className="sm:col-span-2" />
              <SkeletonField hint={COPY.phoneHint} />
              <SkeletonField hint={COPY.cpfHint} />
            </div>
          </SkeletonCard>
          <SkeletonCard intro={COPY.address}>
            {/* o CEP grande e, na linha de baixo (quebra como a real), a dica e "Não sei meu CEP" (alvo de 44 px) */}
            <div className="mb-4.5 flex max-w-80 flex-col gap-1">
              <SkeletonField control="h-13" />
              <div className="flex flex-wrap items-center gap-x-1.5 text-xs">
                <SkeletonCopy>{COPY.cepHint}</SkeletonCopy>
                <span className="flex min-h-11 items-center">
                  <SkeletonCopy>{COPY.cepSearch}</SkeletonCopy>
                </span>
              </div>
            </div>
          </SkeletonCard>
          <SkeletonCard intro={COPY.shipping}>
            <div className="py-1">
              <SkeletonCopy className="text-sm text-pretty">{COPY.shippingWait}</SkeletonCopy>
            </div>
          </SkeletonCard>
          <SkeletonActions />
        </div>
      </div>
    </div>
  )
}

/**
 * A tela da Entrega (spec "Telas" 11–14 e 18; checkout-entrega.html): as etapas, o
 * `h1` (só para o leitor; recebe o foco ao chegar de outra tela, `useStepHeadingFocus`),
 * o aviso sem JavaScript (`CheckoutNoScript`) e, num bloco escondido sem ele, a tela
 * pela guarda de entrada (`useCheckoutGuard`):
 * - `checking`: o esqueleto (o formulário não monta antes: com as linhas vazias
 *   ele esconderia os campos do endereço);
 * - `error`: o carrinho não chegou (`CartLoadError`);
 * - `joinFailed`: o carrinho escolhido antes de entrar não foi para a conta (`CartJoinError`);
 * - `sessionEnded`: a sessão acabou e a página recarregou: só o bloco da conta, com o aviso no
 *   lugar da introdução (dito também ao leitor de tela: ele entra sem ação da cliente). Sem o
 *   resumo: os itens estão na conta, e o visitante não os lê;
 * - `ready` sem login (D-0036, passo 3.6.3): o resumo e o bloco da conta (`AccountGate`) no
 *   lugar do formulário, que não monta; com a sessão ainda conferida, o esqueleto;
 * - `ready` com login: o resumo e o `DeliveryForm`, com as linhas da guarda. O frete
 *   marcado no formulário vai ao resumo (`null` = "A escolher", também durante
 *   a consulta de um CEP novo: o preço velho seria de outro CEP). O resumo só
 *   anuncia o Total depois de o formulário restaurar o frete salvo (`onRestored`):
 *   ele volta sozinho, sem ação do cliente (WCAG 4.1.3). Durante a consulta
 *   (`onQuotingChange`) o Total sem frete é só de passagem e não é anunciado: o
 *   resumo fala o Total final, quando ela responde. A 1ª cotação do CEP salvo
 *   roda logo depois do esqueleto, que já disse "Carregando…": até o `onRestored`
 *   o formulário não repete o anúncio (`loadingAnnounced`); as cotações seguintes
 *   são do cliente e anunciam.
 */
export function DeliveryStep() {
  const {
    status: guard,
    lines,
    signingIn,
    reread,
    retryJoin,
    joinRetrying,
  } = useCheckoutGuard('entrega')
  // Só compra quem tem conta (D-0036): sem login, o bloco da conta no lugar do formulário.
  const { user } = useAuth()
  const status = guard === 'ready' && user === undefined ? 'checking' : guard
  const [shipping, setShipping] = useState<Shipping>(null)
  const [restored, markRestored] = useReducer(() => true, false)
  const [quoting, setQuoting] = useState(false)
  const heading = useStepHeadingFocus('entrega')

  return (
    <>
      <CheckoutSteps current="entrega" />
      <div className={CONTAINER}>
        <h1 ref={heading} tabIndex={-1} className="sr-only">
          Entrega
        </h1>
        <CheckoutNoScript />
        <div className="noscript:hidden">
          {status === 'checking' ? <DeliverySkeleton /> : null}
          {status === 'error' ? <CartLoadError /> : null}
          <CartJoinError
            shown={status === 'joinFailed'}
            onRetry={retryJoin}
            retrying={joinRetrying}
            onLeave={() => heading.current?.focus()}
          />
          {status === 'sessionEnded' ? (
            <div className={GRID}>
              <div className={FORM_CELL}>
                <LoadingAnnouncer label={SESSION_ENDED} />
                <AccountGate redirect="/checkout/entrega" intro={SESSION_ENDED} />
              </div>
            </div>
          ) : null}
          {status === 'ready' ? (
            <div className={GRID}>
              {/* A entrada do resumo, depois dos 3 cartões, só a partir de `lg`: abaixo dele a
                linha do resumo fica no topo, parada (a `.m-summary` do protótipo não anima). */}
              <div className={cn(SUMMARY_CELL, 'entrada-lg-3')}>
                <CheckoutSummary
                  lines={lines}
                  // Sem o formulário não há frete marcado: o de antes era da conta que saiu.
                  shipping={user === null || signingIn ? null : shipping}
                  method={null}
                  // Sem login (ou entrando pelo bloco) não há o que restaurar: o Total já vale,
                  // e o `ready` não volta a `false` (a regra do ValueAnnouncer).
                  ready={restored || user === null || signingIn === true}
                  quoting={quoting}
                />
              </div>
              <div className={FORM_CELL}>
                {/* Entrou pelo bloco (`signingIn`): ele fica, ocupado, até a página abrir de novo. */}
                {user === null || signingIn ? (
                  <AccountGate redirect="/checkout/entrega" />
                ) : (
                  <DeliveryForm
                    // Outra conta: outro formulário, sem o que a anterior digitou.
                    key={user?.id}
                    lines={lines}
                    onStaleItems={reread}
                    onShippingChange={setShipping}
                    onQuotingChange={setQuoting}
                    onRestored={markRestored}
                    // Até o `onRestored`, a espera é a da abertura, que o esqueleto já anunciou.
                    loadingAnnounced={!restored}
                  />
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}
