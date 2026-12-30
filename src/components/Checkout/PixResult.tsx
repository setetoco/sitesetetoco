'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import type { CheckoutStatus } from '@/lib/checkout/contract'
import { formatBRL, LOCALE, TIME_ZONE } from '@/lib/locale'
import { PAYMENT } from '@/lib/payment'
import { cn } from '@/utilities/cn'

/** O código Pix gerado: copia e cola, o QR em base64 e a validade. */
/** `serverExpiresAt`: a validade no relógio do servidor, quando o do aparelho difere (`api.ts`). */
type PixCode = Pick<NonNullable<CheckoutStatus['pix']>, 'qrCode' | 'qrCodeBase64' | 'expiresAt'> & {
  serverExpiresAt?: string
}

const timeFormatter = new Intl.DateTimeFormat(LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TIME_ZONE,
})

/** Como pagar, em 3 passos, sob o QR (D-0063). */
const STEPS = [
  'Abra o app do seu banco.',
  'Escolha pagar com Pix e use o QR Code ou o código copia e cola.',
  'Confirme. A confirmação aqui é automática, sem enviar comprovante.',
] as const

const COPIED = 'Código copiado.'
/** A área de transferência recusou (texto 3 do dono): a cliente não pode achar que copiou. */
const COPY_FAILED =
  'Não foi possível copiar. O código está selecionado: copie pelo teclado ou toque e segure.'

/** "15:30" no fuso da loja (Brasília); data fora do formato → `null` (a linha não aparece). */
function validUntil(expiresAt: string): string | null {
  const date = new Date(expiresAt)
  return Number.isNaN(date.getTime()) ? null : timeFormatter.format(date)
}

/**
 * O código gerado (`.pix-result` de checkout-pagamento.html): "Copiar código" com o
 * código num campo só leitura, o QR e a validade. No celular o botão vem antes do QR
 * (a pessoa paga no mesmo aparelho; é a ordem do DOM); a partir de `lg`, o QR antes.
 * Abaixo, como pagar, em 3 passos (lista ordenada; D-0063).
 * Copiou: "Código copiado." à vista e anunciado. Sem área de transferência: o campo
 * recebe o foco com o código selecionado, e a falha é dita na mesma região, em cor de aviso. Ao aparecer gerado agora, o foco vai ao
 * "Copiar código", que traz a validade como descrição. Usado no Pagamento (`PixPanel`) e na
 * Confirmação do Pix pendente.
 */
export function PixResult({
  pix,
  pixCents,
  focusOnShow,
  arrivedLater = false,
  fullDuration = true,
}: {
  pix: PixCode
  /** O valor que o Pix cobra (o do servidor), no nome do QR; sem ele, só "QR Code do Pix". */
  pixCents?: number
  /** Só o código que o cliente acabou de gerar leva o foco (o reaberto ou o da volta à forma, não). */
  focusOnShow: boolean
  /**
   * O código chegou depois de gerado (até 90 s, P-1106): o foco só vem se a cliente não foi a
   * outro lugar enquanto esperava.
   */
  arrivedLater?: boolean
  /**
   * "Este código vale por 60 minutos." antes do "Vale até": só no código gerado agora. Na
   * Confirmação, aberta bem depois, e no Pix reaberto (F5), a duração cheia enganaria (só o
   * "Vale até").
   */
  fullDuration?: boolean
}) {
  const id = useId()
  const copyRef = useRef<HTMLButtonElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState<'' | 'ok' | 'failed'>('')
  // A hora de Brasília, a mesma do app do banco, também com o relógio do aparelho fora da hora.
  const until = validUntil(pix.serverExpiresAt ?? pix.expiresAt)

  // Antes da pintura (`useLayoutEffect`): o botão que tinha o foco já saiu do DOM, e com o
  // `useEffect` o foco ficava no `body` por um quadro (o leitor de tela e o teste de teclado o
  // viam: e2e "só teclado" instável).
  // Decidido uma vez, quando o código aparece: o `arrivedLater` que muda depois não move o foco.
  const arrivedLaterAtShow = useRef(arrivedLater)
  useLayoutEffect(() => {
    if (!focusOnShow) return
    // O código que chegou depois: só se o foco não foi a outro lugar enquanto ele chegava (WCAG
    // 3.2), ou seja, está no painel do Pix ou em lugar nenhum (o aviso que tinha o foco saiu).
    const active = document.activeElement
    const panel = copyRef.current?.closest('[data-slot="pix-panel"]')
    const elsewhere = active && active !== document.body && !panel?.contains(active)
    if (arrivedLaterAtShow.current && elsewhere) return
    copyRef.current?.focus()
  }, [focusOnShow])

  async function copy() {
    setCopied('')
    try {
      await navigator.clipboard.writeText(pix.qrCode)
      setCopied('ok')
    } catch {
      codeRef.current?.focus()
      codeRef.current?.select()
      setCopied('failed')
    }
  }

  return (
    <div data-slot="pix-result" className="flex w-full min-w-0 flex-col items-start gap-3">
      <div className="w-full max-w-105">
        <div className="flex gap-2">
          <input
            ref={codeRef}
            type="text"
            readOnly
            value={pix.qrCode}
            aria-label="Código Pix copia e cola"
            className="min-h-11 min-w-0 flex-1 rounded-controle border border-borda-enfase bg-superficie-base px-3 text-xs text-texto-secundario"
          />
          <Button
            ref={copyRef}
            variant="primary"
            size="md"
            onClick={copy}
            aria-describedby={`${id}expire`}
            className="shrink-0 px-3.5 text-sm"
          >
            Copiar código
          </Button>
        </div>
        <p
          aria-live="polite"
          className={cn(
            'mt-1 min-h-[1lh] text-xs text-pretty',
            copied === 'failed' ? 'text-feedback-aviso-texto' : 'text-feedback-sucesso-texto',
          )}
        >
          {copied === 'ok' ? COPIED : copied === 'failed' ? COPY_FAILED : ''}
        </p>
      </div>
      {/* `.pix-qr`: fundo branco e respiro, para o leitor do banco. O QR vem em base64 na
          resposta do pagamento: nada a otimizar (e o `StoreImage` é só para as fotos). */}
      {/* eslint-disable-next-line @next/next/no-img-element -- QR em base64 da resposta */}
      <img
        src={`data:image/png;base64,${pix.qrCodeBase64}`}
        alt={pixCents === undefined ? 'QR Code do Pix' : `QR Code do Pix de ${formatBRL(pixCents)}`}
        width={168}
        height={168}
        className="size-42 rounded-controle border border-borda-padrao bg-superficie-cartao p-2.5 lg:order-first"
      />
      <p id={`${id}expire`} className="text-xs text-texto-secundario">
        {fullDuration ? `Este código vale por ${PAYMENT.pixExpirationMinutes} minutos.` : null}
        {/* A hora é a da loja (`TIME_ZONE`), dita: em Manaus ou no Acre a do aparelho é outra
            (texto do dono, item 2.7 da auditoria de 17/12/2026). */}
        {until ? `${fullDuration ? ' ' : ''}Vale até ${until} (horário de Brasília)` : null}
      </p>
      <ol className="list-decimal space-y-1 ps-5 text-sm text-pretty text-texto-secundario">
        {STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  )
}
