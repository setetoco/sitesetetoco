import type { Shipping } from '@/payload-types'

/**
 * Global "Frete": CEP do centro de Santo André como placeholder (o dono troca
 * no painel pelo CEP real de onde os pacotes saem), 1 dia útil para postar,
 * PAC e SEDEX ligados. Módulo próprio, só com os dados: o servidor falso do frete
 * (tests/helpers/fakeShippingRoutes.ts) lê a origem sem carregar o seed inteiro.
 */
export const shippingSettingsData = {
  originCep: '09010000',
  handlingDays: 1,
  services: ['pac', 'sedex'],
} satisfies Omit<Shipping, 'id'>
