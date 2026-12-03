import Link from 'next/link'

import { formatBrValue } from '@/components/store/BrField'
import { Icon } from '@/components/ui/icon'
import type { CheckoutContact, CheckoutDelivery } from '@/lib/checkout/contract'
import { arrival, deliveryRange } from '@/lib/shipping/deliveryText'
import { SHIPPING_SERVICES, type ShippingServiceKey } from '@/lib/shipping/services'
import { cn } from '@/utilities/cn'

import { SkeletonCopy } from './CheckoutStepLayout'
import type { CheckoutData } from './CheckoutState'

type Recap = {
  contact: CheckoutContact
  delivery: CheckoutDelivery
  shipping: NonNullable<CheckoutData['shipping']>
}

/** "Correios PAC": o nome do serviço como as opções de frete e o resumo do pedido o mostram. */
export function shippingName(service: ShippingServiceKey): string {
  // A chave veio do estado, que só aceita as desta lista: a linha sempre existe.
  const known = SHIPPING_SERVICES.find(({ key }) => key === service)!
  return `${known.carrier} ${known.name}`
}

/** As 3 linhas do resumo: para quem, onde, e o serviço com o prazo e a chegada. */
function recapText({ contact, delivery, shipping }: Recap) {
  const { street, number, complement, district, city, state, postalCode } = delivery
  return {
    // Quem recebe, quando a Entrega diz; senão, quem compra.
    to: `Entrega para ${delivery.recipient || contact.name}`,
    address: `${street}, ${number}${complement ? `, ${complement}` : ''} — ${district}, ${city}/${state} · CEP ${formatBrValue('cep', postalCode)}`,
    service: `${shippingName(shipping.service)} — ${deliveryRange(shipping.minDays, shipping.maxDays)}`,
    arrival: `chega até ${arrival(shipping.chegaAte)}`,
  }
}

/** O mesmo comprimento de um resumo real, para o esqueleto antes de o estado ser lido. */
const PLACEHOLDER = {
  to: 'Entrega para Maria da Silva',
  address: 'Avenida Paulista, 1000 — Bela Vista, São Paulo/SP · CEP 01310-100',
  service: 'Correios PAC — 5 a 7 dias úteis',
  arrival: 'chega até qui., 26 de nov.',
}

/** As caixas do `.recap` de checkout-pagamento.html, iguais no resumo e no esqueleto. */
const BOX = {
  frame:
    'flex flex-wrap items-start gap-x-3 rounded-cartao border border-borda-padrao bg-superficie-cartao px-4.5 py-4 text-sm',
  icon: 'mt-0.5 shrink-0',
  // Abaixo de ~250 px de texto, "Alterar" desce para a linha de baixo (o `.recap` quebra no celular).
  body: 'min-w-0 flex-1 basis-52 leading-texto text-texto-secundario',
  // Alvo de 44 px; na linha de baixo, alinhado ao texto (o ícone de 16 px + o vão).
  edit: 'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-controle text-xs max-sm:ml-7 sm:-my-3',
} as const

/**
 * "Entrega para <nome> · <endereço> · <serviço> — <prazo>" com "Alterar" (spec
 * "Telas" 15; `.recap` de checkout-pagamento.html): o que a Entrega gravou, numa
 * caixa só leitura. "Alterar" volta à Entrega, que abre preenchida (o CPF também,
 * enquanto estiver em memória). O prazo e o "chega até" são os da cotação que o
 * cliente viu na Entrega (ou os da cotação nova, se o pagamento avisou que o frete mudou),
 * com o mesmo texto das opções de frete.
 */
export function DeliveryRecap(recap: Recap) {
  const text = recapText(recap)
  return (
    <div data-slot="delivery-recap" className={BOX.frame}>
      <Icon name="check" className={cn(BOX.icon, 'text-feedback-sucesso-texto')} />
      <div className={BOX.body}>
        <p className="font-semiforte text-texto-primario">{text.to}</p>
        <p className="text-pretty">{text.address}</p>
        <p className="text-pretty">
          {text.service} · <span className="font-medio text-destaque-texto">{text.arrival}</span>
        </p>
      </div>
      <Link
        href="/checkout/entrega"
        className={cn(BOX.edit, 'text-texto-secundario hover:text-texto-primario hover:underline')}
      >
        Alterar<span className="sr-only"> entrega</span>
      </Link>
    </div>
  )
}

/**
 * O resumo falso: as caixas do `DeliveryRecap` com o texto dele invisível debaixo do
 * brilho (quebra nas mesmas linhas). Antes de o estado do checkout ser lido (o HTML do
 * servidor), um texto do mesmo tamanho.
 */
export function DeliveryRecapSkeleton({ recap }: { recap: Recap | null }) {
  const text = recap ? recapText(recap) : PLACEHOLDER
  return (
    <div className={BOX.frame}>
      <span className={cn(BOX.icon, 'esqueleto size-4 rounded-pill')} />
      <div className={BOX.body}>
        <SkeletonCopy className="w-auto">{text.to}</SkeletonCopy>
        <SkeletonCopy className="w-auto text-pretty">{text.address}</SkeletonCopy>
        <SkeletonCopy className="w-auto text-pretty">{`${text.service} · ${text.arrival}`}</SkeletonCopy>
      </div>
      <span className={BOX.edit}>
        <SkeletonCopy>Alterar</SkeletonCopy>
      </span>
    </div>
  )
}
