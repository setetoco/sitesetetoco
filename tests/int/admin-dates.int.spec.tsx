import { cleanup, render, screen } from '@testing-library/react'
import type { Config } from 'payload'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AdminDateCell, AdminTimestamps } from '@/components/admin/AdminDates'
import { adminDatesPlugin } from '@/plugins/adminDates'

const { documentInfo } = vi.hoisted(() => ({
  documentInfo: {
    data: { createdAt: '2026-11-03T02:00:00.000Z', updatedAt: '2026-11-03T03:30:00.000Z' },
    docConfig: { timestamps: true },
    isTrashed: false,
  },
}))

vi.mock('@payloadcms/ui', () => ({ useDocumentInfo: () => documentInfo }))
afterEach(cleanup)

describe('datas do painel no fuso da loja', () => {
  test('metadados mostram São Paulo e preservam o instante UTC', () => {
    render(<AdminTimestamps />)
    expect(screen.getByText('02/11/2026 23:00').getAttribute('dateTime')).toBe(
      documentInfo.data.createdAt,
    )
    expect(screen.getByText('03/11/2026 00:30').getAttribute('dateTime')).toBe(
      documentInfo.data.updatedAt,
    )
    expect(screen.getByText(/São Paulo/)).toBeTruthy()
  })

  test('célula usa o mesmo fuso dos metadados', () => {
    render(<AdminDateCell cellData={documentInfo.data.createdAt} />)
    expect(screen.getByText('02/11/2026 23:00')).toBeTruthy()
  })

  test('célula vazia não inventa uma data', () => {
    const { container } = render(<AdminDateCell cellData={null} />)
    expect(container.textContent).toBe('')
  })

  test('a personalização alcança coleções de plugins, sem alterar valores ou criar colunas de fuso', () => {
    const collection = { slug: 'orders', fields: [] }
    const config = adminDatesPlugin({
      collections: [collection],
      db: {} as Config['db'], // O plugin só transforma a configuração; não inicializa o adaptador.
      secret: 'unused-in-this-test',
    })
    const orders = config.collections![0]
    expect(orders.admin?.components?.edit?.beforeDocumentControls).toContain(
      '@/components/admin/AdminDates#AdminTimestamps',
    )
    for (const name of ['createdAt', 'updatedAt']) {
      expect(orders.fields.find((f) => 'name' in f && f.name === name)).toMatchObject({
        type: 'date',
        admin: {
          hidden: true,
          components: { Cell: '@/components/admin/AdminDates#AdminDateCell' },
        },
      })
    }
    expect(collection.fields).toEqual([])
    expect(orders.fields.some((f) => 'name' in f && f.name?.endsWith('_tz'))).toBe(false)
  })

  test('só o servidor grava as datas: também na coleção escondida do painel e na que declara a sua', () => {
    const closed = (collection: NonNullable<Config['collections']>[number], name: string) => {
      const field = collection.fields.find((f) => 'name' in f && f.name === name)
      const access = field && 'access' in field ? field.access : undefined
      return [access?.create?.({} as never), access?.update?.({} as never)]
    }
    const read = () => true
    const config = adminDatesPlugin({
      collections: [
        { slug: 'escondida', admin: { hidden: true }, fields: [] },
        { slug: 'propria', fields: [{ name: 'createdAt', type: 'date', access: { read } }] },
      ],
      db: {} as Config['db'],
      secret: 'unused-in-this-test',
    })
    const [hidden, own] = config.collections!
    for (const name of ['createdAt', 'updatedAt']) {
      expect(closed(hidden, name)).toEqual([false, false])
      expect(closed(own, name)).toEqual([false, false])
    }
    // A coleção escondida fica sem a extensão visual; a regra de leitura declarada se mantém.
    expect(hidden.admin?.components).toBeUndefined()
    const declared = own.fields.find((f) => 'name' in f && f.name === 'createdAt')
    expect(declared && 'access' in declared && declared.access?.read).toBe(read)
  })
})
