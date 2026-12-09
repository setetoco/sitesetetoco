import type { PostgresAdapter } from '@payloadcms/db-postgres'
import type { Payload } from 'payload'
import { Forbidden, getPayload, ValidationError } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { isAdmin } from '@/access/isAdmin'
import { shippingSettingsData } from '@/endpoints/seed'
import { Shipping } from '@/globals/Shipping'
import { cepSchema } from '@/lib/brFields'
import { getShippingSettings } from '@/lib/shipping/getShippingSettings'
import { MAX_HANDLING_DAYS, SHIPPING_SERVICES } from '@/lib/shipping/services'
import type { Shipping as ShippingDoc, User } from '@/payload-types'
import config from '@/payload.config'

/**
 * Etapa 10, tarefa 4: o global "Frete" guarda o CEP de origem (só dígitos), os
 * dias úteis para postar e os serviços ligados. Só o admin lê e edita (o CEP de
 * origem não vai ao navegador); a cotação lê no servidor com `getShippingSettings`.
 */

describe('SHIPPING_SERVICES', () => {
  test('PAC (1) e SEDEX (2) dos Correios, com o id do Melhor Envio', () => {
    expect(SHIPPING_SERVICES).toEqual([
      { key: 'pac', melhorEnvioId: 1, carrier: 'Correios', name: 'PAC' },
      { key: 'sedex', melhorEnvioId: 2, carrier: 'Correios', name: 'SEDEX' },
    ])
  })
})

describe('global shipping: configuração', () => {
  test('rótulo "Frete" no grupo "Catálogo"; só o admin lê e edita; sem revalidação', () => {
    expect(Shipping).toMatchObject({
      slug: 'shipping',
      label: 'Frete',
      admin: { group: 'Catálogo' },
    })
    expect(Shipping.access?.read).toBe(isAdmin)
    expect(Shipping.access?.update).toBe(isAdmin)
    expect(Shipping.hooks?.afterChange ?? []).toEqual([])
  })

  test('as opções de serviço são as chaves de SHIPPING_SERVICES, todas marcadas por padrão', () => {
    expect(Shipping.fields.find((f) => 'name' in f && f.name === 'services')).toMatchObject({
      type: 'select',
      hasMany: true,
      options: [
        { value: 'pac', label: 'Correios PAC' },
        { value: 'sedex', label: 'Correios SEDEX' },
      ],
      defaultValue: ['pac', 'sedex'],
    })
  })

  // /code-review CR3: o prazo vira um laço dia a dia no "chega até"; o painel limita os dias.
  test('dias para postar: de 0 a 30 no campo do painel', () => {
    expect(MAX_HANDLING_DAYS).toBe(30)
    expect(Shipping.fields.find((f) => 'name' in f && f.name === 'handlingDays')).toMatchObject({
      type: 'number',
      min: 0,
      max: 30,
    })
  })
})

describe('seed do global "Frete"', () => {
  test('CEP de origem válido (placeholder de Santo André), 1 dia para postar, PAC e SEDEX', () => {
    expect(shippingSettingsData).toEqual({
      originCep: '09010000',
      handlingDays: 1,
      services: ['pac', 'sedex'],
    })
    expect(cepSchema.safeParse(shippingSettingsData.originCep).success).toBe(true)
  })
})

describe('global shipping no banco de teste', () => {
  let payload: Payload
  let before: ShippingDoc

  /** Global nunca salvo = nenhuma linha na tabela (as dos serviços saem em cascata). */
  const deleteShippingRow = () => {
    const adapter = payload.db as unknown as PostgresAdapter
    return adapter.drizzle.delete(adapter.tables.shipping!)
  }

  beforeAll(async () => {
    payload = await getPayload({ config: await config })
    before = await payload.findGlobal({ slug: 'shipping', depth: 0 })
  })
  // o global é um só no banco de teste: devolve o que estava lá (nunca salvo: sem linha)
  afterAll(async () => {
    if (!before.createdAt) return deleteShippingRow()
    const { originCep, handlingDays, services } = before
    await payload.db.updateGlobal({ slug: 'shipping', data: { originCep, handlingDays, services } })
  })

  const errorOf = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (e: unknown) => e,
    )
  const valid: Omit<ShippingDoc, 'id'> = {
    originCep: '09010000',
    handlingDays: 1,
    services: ['pac', 'sedex'],
  }
  const save = (data: Partial<Omit<ShippingDoc, 'id'>>) =>
    payload.updateGlobal({ slug: 'shipping', data: { ...valid, ...data } })
  const fieldErrors = (error: unknown) => (error as ValidationError).data.errors

  test('anônimo não lê o global (403)', async () => {
    const error = await errorOf(payload.findGlobal({ slug: 'shipping', overrideAccess: false }))
    expect(error).toBeInstanceOf(Forbidden)
    expect((error as Forbidden).status).toBe(403)
  })

  test('anônimo não edita o global (403)', async () => {
    const error = await errorOf(
      payload.updateGlobal({ slug: 'shipping', data: valid, overrideAccess: false }),
    )
    expect(error).toBeInstanceOf(Forbidden)
  })

  // P-1703: a cliente logada também leva 403 (o CEP de origem não vai a ninguém além do admin)
  test('cliente logada não lê nem edita o global (403)', async () => {
    const customer = {
      id: 999_999,
      email: 'cliente@exemplo.com.br',
      roles: ['customer'],
      collection: 'users',
    } as unknown as User
    const read = await errorOf(
      payload.findGlobal({ slug: 'shipping', overrideAccess: false, user: customer }),
    )
    expect(read).toBeInstanceOf(Forbidden)
    const update = await errorOf(
      payload.updateGlobal({
        slug: 'shipping',
        data: valid,
        overrideAccess: false,
        user: customer,
      }),
    )
    expect(update).toBeInstanceOf(Forbidden)
  })

  test('CEP de origem com máscara é gravado só com dígitos', async () => {
    const saved = await save({ originCep: ' 09010-000 ' })
    expect(saved.originCep).toBe('09010000')
  })

  test('CEP de 7 dígitos recusado em pt-BR', async () => {
    const error = await errorOf(save({ originCep: '0901000' }))
    expect(error).toBeInstanceOf(ValidationError)
    expect(fieldErrors(error)).toEqual([
      expect.objectContaining({ path: 'originCep', message: 'Informe um CEP válido (8 números).' }),
    ])
  })

  test('CEP com letra recusado (a máscara sai, o resto não)', async () => {
    const error = await errorOf(save({ originCep: '09010a000' }))
    expect(fieldErrors(error)).toEqual([
      expect.objectContaining({ path: 'originCep', message: 'Informe um CEP válido (8 números).' }),
    ])
  })

  test('CEP vazio recusado em pt-BR', async () => {
    const error = await errorOf(save({ originCep: '' }))
    expect(fieldErrors(error)).toEqual([
      expect.objectContaining({ path: 'originCep', message: 'Informe o CEP.' }),
    ])
  })

  test.each([
    ['negativo', -1],
    ['com fração', 1.5],
  ])('handlingDays %s recusado em pt-BR', async (_, handlingDays) => {
    const error = await errorOf(save({ handlingDays }))
    expect(error).toBeInstanceOf(ValidationError)
    expect(fieldErrors(error)).toEqual([
      expect.objectContaining({
        path: 'handlingDays',
        message: 'Informe um número inteiro de dias úteis (0 ou mais).',
      }),
    ])
  })

  test.each([
    ['31', 31],
    ['absurdo (o laço do "chega até" travaria o servidor)', 100_000_000],
  ])('handlingDays %s recusado em pt-BR', async (_, handlingDays) => {
    const error = await errorOf(save({ handlingDays }))
    expect(error).toBeInstanceOf(ValidationError)
    expect(fieldErrors(error)).toEqual([
      expect.objectContaining({
        path: 'handlingDays',
        message: 'Informe no máximo 30 dias úteis.',
      }),
    ])
  })

  test.each([0, 30])('handlingDays %d aceito', async (handlingDays) => {
    const saved = await save({ handlingDays })
    expect(saved.handlingDays).toBe(handlingDays)
  })

  test('getShippingSettings devolve o que o painel gravou', async () => {
    await save({ originCep: '01310100', handlingDays: 2, services: ['sedex'] })
    expect(await getShippingSettings(payload)).toEqual({
      originCep: '01310100',
      handlingDays: 2,
      services: ['sedex'],
    })
  })

  test('getShippingSettings lê só os 3 campos da cotação (select)', async () => {
    const findGlobal = vi.spyOn(payload, 'findGlobal')
    try {
      await getShippingSettings(payload)
      expect(findGlobal).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: 'shipping',
          select: { originCep: true, handlingDays: true, services: true },
        }),
      )
    } finally {
      findGlobal.mockRestore()
    }
  })

  test('getShippingSettings devolve os padrões quando o global está vazio', async () => {
    await save({ originCep: '01310100', handlingDays: 3, services: ['sedex'] })
    await deleteShippingRow()
    expect(await getShippingSettings(payload)).toEqual({
      originCep: '',
      handlingDays: 1,
      services: ['pac', 'sedex'],
    })
  })
})
