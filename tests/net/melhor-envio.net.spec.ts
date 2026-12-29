import { describe, expect, test } from 'vitest'

import { melhorEnvioEnv, viaCepBaseUrl } from '@/lib/shipping/env'
import {
  quoteMelhorEnvio,
  type QuotedService,
  type ShippingPackageItem,
} from '@/lib/shipping/melhorEnvio'
import { lookupCep } from '@/lib/shipping/viaCep'

/**
 * Cotação real no SANDBOX do Melhor Envio (token do .env.test) e consulta real
 * no ViaCEP. Os preços do sandbox mudam com o tempo: o teste confere forma e
 * relações (preço > 0, prazo coerente, PAC fora do trecho curto), nunca valores.
 */
const FROM = '09010000' // Santo André/SP
const RIO = '20040020'
const SAO_PAULO = '01310100'

const ITEM: ShippingPackageItem = {
  weightGrams: 300,
  heightCm: 17,
  widthCm: 11,
  lengthCm: 11,
  unitCents: 2000,
  quantity: 1,
}

const quote = (toCep: string, items: ShippingPackageItem[] = [ITEM]) =>
  quoteMelhorEnvio(
    { fromCep: FROM, toCep, items, services: ['pac', 'sedex'] },
    { fetch, env: melhorEnvioEnv() },
  )

/** Preço em centavos inteiros e prazo com `maxDays ≥ minDays ≥ 1`. */
function expectCoherent(service: QuotedService) {
  expect(Number.isInteger(service.priceCents)).toBe(true)
  expect(service.priceCents).toBeGreaterThan(0)
  expect(service.minDays).toBeGreaterThanOrEqual(1)
  expect(service.maxDays).toBeGreaterThanOrEqual(service.minDays)
}

describe('Melhor Envio (sandbox)', () => {
  test('Santo André → Rio: PAC e SEDEX com preço e prazo', async () => {
    const result = await quote(RIO)

    expect(result).toMatchObject({ ok: true })
    if (!result.ok) return
    expect(result.services.map((s) => s.service).sort()).toEqual(['pac', 'sedex'])
    result.services.forEach(expectCoherent)
  })

  test('Santo André → São Paulo: PAC não atende o trecho e some; SEDEX fica', async () => {
    const result = await quote(SAO_PAULO)

    expect(result).toMatchObject({ ok: true })
    if (!result.ok) return
    expect(result.services.map((s) => s.service)).toEqual(['sedex'])
    result.services.forEach(expectCoherent)
  })

  // A loja só diz "CEP não encontrado" quando o Melhor Envio RESPONDE sem opção (fora do ar é
  // "tente de novo"). Visto em 05/12/2026: o CEP 00000-000 volta com HTTP 200 e a recusa em
  // cada serviço, nunca com 4xx (que a loja leria como "fora do ar"). Outro CEP que não existe
  // pode vir com preço (o 99999-999 veio): a cotação é por faixa, e a venda segue sem a cidade.
  // Cada serviço recusado fica em `unconfirmed`: a loja não sabe o motivo da recusa.
  test('CEP que não existe (00000-000): responde com a recusa de cada serviço, não com erro da API', async () => {
    const result = await quote('00000000')

    expect(result).toMatchObject({ ok: true, services: [] })
    if (!result.ok) return
    expect([...result.unconfirmed].sort()).toEqual(['pac', 'sedex'])
  })

  test('item mínimo (25 g, 20×1×1 cm) também é cotado', async () => {
    const tiny = { ...ITEM, weightGrams: 25, heightCm: 1, widthCm: 1, lengthCm: 20 }

    const result = await quote(RIO, [tiny])

    expect(result).toMatchObject({ ok: true })
    if (!result.ok) return
    expect(result.services.length).toBeGreaterThan(0)
    result.services.forEach(expectCoherent)
  })

  // A referência do Melhor Envio descreve as medidas como inteiros; o painel aceita decimais.
  // As medidas vão arredondadas para cima (17 × 12 × 12); o peso segue decimal.
  test('medidas decimais do painel (16,5 × 11,5 × 11,5 cm, arredondadas para cima) e peso decimal (0,325 kg) são cotados', async () => {
    const decimal = { ...ITEM, weightGrams: 325, heightCm: 16.5, widthCm: 11.5, lengthCm: 11.5 }

    const result = await quote(RIO, [decimal])

    expect(result).toMatchObject({ ok: true })
    if (!result.ok) return
    expect(result.services.map((s) => s.service).sort()).toEqual(['pac', 'sedex'])
    result.services.forEach(expectCoherent)
  })
})

describe('ViaCEP (real)', () => {
  test('09010000 → Santo André/SP', async () => {
    // A rua e o bairro vêm quando o ViaCEP os tem para o CEP (mudam na base dele): só a
    // cidade e a UF são fixas.
    // A base pelo mesmo caminho do app (rota do frete e adaptador do Mercado Pago): `viaCepBaseUrl()`.
    expect(await lookupCep(FROM, { fetch, baseUrl: viaCepBaseUrl() })).toMatchObject({
      ok: true,
      city: 'Santo André',
      uf: 'SP',
    })
  })
})
