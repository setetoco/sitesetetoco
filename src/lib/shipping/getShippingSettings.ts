import type { Payload } from 'payload'

import type { ShippingServiceKey } from '@/lib/shipping/services'

type ShippingSettings = { originCep: string; handlingDays: number; services: ShippingServiceKey[] }

/**
 * Ajustes do global "Frete", lidos no servidor a cada cotação (sem cache: o
 * painel muda e a próxima cotação já vê). Global nunca salvo: o Payload devolve
 * os padrões dos campos (1 dia, PAC e SEDEX) e o CEP de origem vem vazio.
 */
export async function getShippingSettings(payload: Payload): Promise<ShippingSettings> {
  // Acesso de servidor de propósito: o global é só do admin (o CEP de origem não vai ao navegador).
  const doc = await payload.findGlobal({
    slug: 'shipping',
    depth: 0,
    overrideAccess: true,
    select: { originCep: true, handlingDays: true, services: true },
  })
  return {
    originCep: doc.originCep ?? '',
    handlingDays: doc.handlingDays,
    services: doc.services,
  }
}
