'use client'

import { useEffect, useId, useRef, useState } from 'react'

import { LoadingAnnouncer } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { installmentPlan } from '@/lib/payment'
import { cn } from '@/utilities/cn'

import { watchBrickA11y } from './brickA11y'
import { useMercadoPago, type BrickController, type CardPaymentSettings } from './useMercadoPago'

/** O SDK ou o Brick não carregou (spec "Telas" 15, Falhas de carga): o Pix segue. */
const FAILED = 'Não foi possível carregar o pagamento com cartão. Use o Pix ou tente de novo.'
/** PROVISÓRIO (Tarefa 16A): o envio do cartão chega na 16B, que troca este texto. */
const NOT_YET = 'O pagamento com cartão ainda não está disponível. Use o Pix.'
/** O prazo para o Brick ficar pronto (o script e o Brick): pendurado, vira a falha. */
const READY_TIMEOUT_MS = 30_000

/**
 * O tema do Brick (`customization.visual.style.customVariables`, doc "Alterar variáveis
 * CSS") pelos tokens de tokens.css, lidos da página: nenhuma cor, raio ou tamanho escrito
 * aqui.
 */
const STYLE_TOKENS = {
  textPrimaryColor: '--color-texto-primario',
  textSecondaryColor: '--color-texto-secundario',
  inputBackgroundColor: '--color-superficie-cartao',
  formBackgroundColor: '--color-superficie-cartao',
  baseColor: '--color-acao-destaque-forte',
  baseColorFirstVariant: '--color-acao-destaque-forte-hover',
  buttonTextColor: '--color-texto-sobre-destaque',
  errorColor: '--color-feedback-erro-texto',
  successColor: '--color-feedback-sucesso-texto',
  outlinePrimaryColor: '--color-borda-enfase',
  outlineSecondaryColor: '--color-borda-padrao',
  borderRadiusSmall: '--radius-miudo',
  borderRadiusMedium: '--radius-controle',
  borderRadiusLarge: '--radius-cartao',
  // A família vem da página (o Brick a herda); os tamanhos e pesos, da escala única.
  fontSizeExtraSmall: '--text-xs',
  fontSizeSmall: '--text-sm',
  fontSizeMedium: '--text-sm',
  fontSizeLarge: '--text-base',
  fontSizeExtraLarge: '--text-lg',
  fontWeightNormal: '--font-weight-regular',
  fontWeightSemiBold: '--font-weight-semiforte',
} as const

/**
 * O que a loja muda no Brick (doc "Card Payment Brick"), com os tokens lidos de `css`
 * (o `getComputedStyle` da página; token que falta fica de fora e o Brick usa o dele):
 * - só crédito (`types.excluded`: débito e pré-pago), até as parcelas da loja
 *   (`installmentPlan` sobre o Total; sem parcelamento, 1);
 * - sem o título dele (seria um 2º `h1`; o rádio já diz "Cartão de crédito");
 * - o tema pelos tokens; os campos com 3,5 passos da escala de espaço por dentro (toque
 *   ≥ 44 px) e sem a margem própria do formulário (o painel já tem a dele).
 * Medidas em `rem` vão em px (o tamanho da fonte da raiz; sem ele, os 16 px padrão do
 * navegador): os campos seguros (iframes) não entendem `calc` nem `rem` e saíam com
 * 180 px de altura (passo 0 com o Brick real).
 */
export function brickCustomization(
  totalCents: number,
  css: Pick<CSSStyleDeclaration, 'getPropertyValue'>,
) {
  const read = (token: string) => css.getPropertyValue(token).trim()
  const rootPx = Number.parseFloat(read('font-size')) || 16
  const rem = /^(\d*\.?\d+)rem$/
  const px = (value: string) => {
    const match = rem.exec(value)
    return match ? `${Number(match[1]) * rootPx}px` : value
  }
  const customVariables: Record<string, string> = Object.fromEntries(
    Object.entries(STYLE_TOKENS)
      .map(([variable, token]) => [variable, px(read(token))])
      .filter(([, value]) => value),
  )
  const spacing = rem.exec(read('--spacing'))
  if (spacing) customVariables.inputVerticalPadding = `${Number(spacing[1]) * rootPx * 3.5}px`
  customVariables.formPadding = '0'
  return {
    paymentMethods: {
      maxInstallments: installmentPlan(totalCents)?.count ?? 1,
      types: { excluded: ['debit_card', 'prepaid_card'] },
    },
    visual: { hideFormTitle: true, style: { customVariables } },
  } satisfies CardPaymentSettings['customization']
}

type CardPanelProps = {
  /** A chave pública do Mercado Pago (`NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY`); vazia, a falha. */
  publicKey: string
  /** O Total da tela (com frete, sem o desconto do Pix): o valor do Brick e das parcelas. */
  totalCents: number
  email: string | null
  /** O CPF da Entrega, só em memória (nunca guardado); sem ele, o Brick pede o documento. */
  cpf: string | null
}

/** Um campo do Brick no esqueleto: o rótulo e a caixa. */
function SkeletonField() {
  return (
    <div className="grid gap-1.5">
      <span className="esqueleto h-3.5 w-32 rounded-miudo" />
      <span className="esqueleto h-12 rounded-controle" />
    </div>
  )
}

/**
 * Os campos do Brick enquanto ele carrega, na ordem dele (número; validade e CVV, lado a
 * lado a partir de `sm`; nome; documento; "Pagar"). A altura fica com o lugar do Brick
 * (`BRICK_HEIGHT`): nada pula quando ele chega.
 */
function CardSkeleton() {
  return (
    <div data-slot="card-skeleton" className="absolute inset-0 overflow-hidden">
      <LoadingAnnouncer />
      <div aria-hidden className="grid gap-4">
        <SkeletonField />
        <div className="grid gap-4 sm:grid-cols-2">
          <SkeletonField />
          <SkeletonField />
        </div>
        <SkeletonField />
        <SkeletonField />
        <span className="esqueleto h-12 w-40 rounded-controle" />
      </div>
    </div>
  )
}

/**
 * A altura do Brick pronto com a `customization` da loja, medida com o Brick real (passo
 * 0, 01/12/2026): 534 px no painel de 320 px (validade e CVV um embaixo do outro) e 416 px
 * no de 1440 px. Reservada enquanto ele carrega.
 */
const BRICK_HEIGHT = 'min-h-134 sm:min-h-104'

/**
 * Um Brick montado: o `cardPayment` no lugar dele, com o valor, o e-mail e o CPF da
 * Entrega, as parcelas da loja e o tema pelos tokens. Pronto (`onReady`), o esqueleto
 * sai; falhou (sem SDK, `create` recusado, erro crítico ou sem ficar pronto no prazo), o
 * Brick é desmontado e fica a mensagem com "Tentar de novo". Sai da tela, desmonta.
 */
function CardBrick({
  publicKey,
  totalCents,
  email,
  cpf,
  onRetry,
}: CardPanelProps & { onRetry: () => void }) {
  const { mp, failed: sdkFailed } = useMercadoPago(publicKey)
  // O id do lugar do Brick (o SDK o procura no documento): só letras, números e hífen.
  const id = `cartao-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [submits, setSubmits] = useState(0)
  const refusedRef = useRef<HTMLParagraphElement>(null)
  const broken = sdkFailed || status === 'failed'

  useEffect(() => {
    if (status !== 'loading') return
    const deadline = setTimeout(() => setStatus('failed'), READY_TIMEOUT_MS)
    return () => clearTimeout(deadline)
  }, [status])

  useEffect(() => {
    if (!mp || broken) return
    let active = true
    let controller: BrickController | null = null
    let stopA11y: (() => void) | undefined
    mp.bricks()
      .create('cardPayment', id, {
        initialization: {
          amount: totalCents / 100,
          payer: {
            ...(email ? { email } : {}),
            ...(cpf ? { identification: { type: 'CPF', number: cpf } } : {}),
          },
        },
        customization: brickCustomization(
          totalCents,
          getComputedStyle(document.documentElement),
        ),
        callbacks: {
          onReady: () => {
            if (!active) return
            setStatus((now) => (now === 'loading' ? 'ready' : now))
            // O remendo de acessibilidade, agora e a cada redesenho (brickA11y.ts).
            const element = document.getElementById(id)
            if (element && !stopA11y) stopA11y = watchBrickA11y(element)
          },
          // Não crítico (um token que falhou, por exemplo): o Brick mostra o dele.
          onError: (error) => {
            if (active && error.type === 'critical') setStatus('failed')
          },
          // Nada é cobrado nesta tarefa: o Brick volta ao formulário (Tarefa 16B).
          onSubmit: () => {
            if (active) setSubmits((count) => count + 1)
            return Promise.reject(new Error('cartão indisponível'))
          },
        },
      })
      .then(
        (created) => {
          if (active) controller = created
          else created.unmount()
        },
        () => {
          if (active) setStatus('failed')
        },
      )
    return () => {
      active = false
      stopA11y?.()
      controller?.unmount()
    }
  }, [mp, broken, id, totalCents, email, cpf])

  useEffect(() => {
    if (submits > 0) refusedRef.current?.focus()
  }, [submits])

  return (
    <div className="grid justify-items-stretch gap-3">
      {broken ? null : (
        <div className={cn('relative', status === 'loading' && BRICK_HEIGHT)}>
          {status === 'loading' ? <CardSkeleton /> : null}
          <div
            id={id}
            data-slot="card-brick"
            // O formulário do Brick pede 282 px de largura mínima: em 320 px ele sairia
            // cortado. Por elemento, não pelas classes dele (mudam sem aviso); `!` porque o
            // CSS do Brick fica fora de @layer e venceria o utilitário.
            className={cn('[&_form]:min-w-0!', status === 'loading' && 'invisible')}
          />
        </div>
      )}
      {/* Desde o 1º desenho, para o anúncio sair (docs/design.md, Formulários 6). */}
      <div aria-live="polite">
        {broken ? (
          <p className="flex items-start gap-1.5 text-sm text-pretty text-feedback-erro-texto">
            <Icon name="alert" className="mt-0.5 shrink-0" />
            <span>{FAILED}</span>
          </p>
        ) : null}
      </div>
      {broken ? (
        <Button variant="secondary" size="md" onClick={onRetry} className="justify-self-start">
          Tentar de novo
        </Button>
      ) : null}
      {submits > 0 && !broken ? (
        <p
          ref={refusedRef}
          tabIndex={-1}
          className="flex items-start gap-1.5 text-sm text-pretty text-feedback-aviso-texto"
        >
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <span>{NOT_YET}</span>
        </p>
      ) : null}
    </div>
  )
}

/**
 * O painel do Cartão (spec "Telas" 15; plano, Tarefa 16): o Card Payment Brick do Mercado
 * Pago, montado só com o Cartão marcado. O valor é o Total da tela (`totalCents`, a
 * mesma conta do resumo); mudou, o Brick é desmontado e montado com o novo. "Tentar de
 * novo" monta outro (e baixa o SDK de novo, se ele falhou), com o foco no painel.
 * Nesta tarefa nada é cobrado: o envio fica para a 16B.
 */
export function CardPanel(props: CardPanelProps) {
  const [attempt, setAttempt] = useState(0)
  const panelRef = useRef<HTMLDivElement>(null)
  const retry = () => {
    setAttempt((count) => count + 1)
    panelRef.current?.focus()
  }
  return (
    <div ref={panelRef} tabIndex={-1} data-slot="card-panel">
      <CardBrick key={`${attempt}:${props.totalCents}`} {...props} onRetry={retry} />
    </div>
  )
}
