import { cleanup, render, screen } from '@testing-library/react'
import type { Config, DefaultCellComponentProps } from 'payload'
import type React from 'react'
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

/** Dentro da janela de escolher um registro, o Payload diz qual é ela. */
const drawer = vi.hoisted((): { drawerSlug?: string } => ({}))
vi.mock('@payloadcms/ui', () => ({
  useDocumentInfo: () => documentInfo,
  useConfig: () => ({ config: { routes: { admin: '/admin' } } }),
  useListDrawerContext: () => drawer,
  Link: ({ prefetch: _prefetch, ...props }: React.ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a {...props} />
  ),
}))
afterEach(() => {
  cleanup()
  delete drawer.drawerSlug
})

const cell = (props: Partial<DefaultCellComponentProps> = {}) =>
  ({
    cellData: documentInfo.data.createdAt,
    collectionSlug: 'orders',
    rowData: { id: 41 },
    ...props,
  }) as DefaultCellComponentProps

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
    render(<AdminDateCell {...cell()} />)
    expect(screen.getByText('02/11/2026 23:00')).toBeTruthy()
  })

  test('célula vazia não inventa uma data', () => {
    const { container } = render(<AdminDateCell {...cell({ cellData: null })} />)
    expect(container.textContent).toBe('')
  })

  // Em pedidos, transações e histórico de pagamento, a data é a 1ª coluna: sem o link, nada na
  // lista abria o registro.
  test('na 1ª coluna, a data é o link do registro; nas outras, só o texto', () => {
    render(<AdminDateCell {...cell({ link: true })} />)
    const link = screen.getByRole('link', { name: '02/11/2026 23:00' })
    expect(link.getAttribute('href')).toBe('/admin/collections/orders/41')
    cleanup()
    render(<AdminDateCell {...cell({ link: false })} />)
    expect(screen.queryByRole('link')).toBeNull()
  })

  test.each([
    ['na lixeira', { viewType: 'trash' }, '/admin/collections/orders/trash/41'],
    ['com o endereço que a coleção escolheu', { linkURL: '/outro' }, '/outro'],
  ] as const)('o link %s', (_name, props, href) => {
    render(<AdminDateCell {...cell({ link: true, ...props })} />)
    expect(screen.getByRole('link').getAttribute('href')).toBe(href)
  })

  test('na janela de escolher um registro: sem link, que tiraria o dono da tela aberta', () => {
    drawer.drawerSlug = 'escolher-pedido'
    render(<AdminDateCell {...cell({ link: true })} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('02/11/2026 23:00')).toBeTruthy()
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
