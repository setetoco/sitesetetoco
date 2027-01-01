'use client'

import { Link, useConfig, useDocumentInfo, useListDrawerContext } from '@payloadcms/ui'
import type { DefaultCellComponentProps } from 'payload'
import { formatAdminURL } from 'payload/shared'

import { formatDateTime } from '@/utilities/formatDateTime'

const format = (date: string) =>
  formatDateTime({
    date,
    options: {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    },
  }).replace(', ', ' ')

/** Só apresentação: o dateTime conserva o instante UTC recebido do Payload. */
const AdminDate = ({ value }: { value?: string | null }) =>
  value ? <time dateTime={value}>{format(value)}</time> : null

/**
 * A data na lista. Na 1ª coluna à vista (`link`), é ela que abre o registro, como a célula do
 * Payload. Na janela de escolher um registro, não: o link tiraria o dono da tela aberta.
 */
export function AdminDateCell(props: DefaultCellComponentProps) {
  const { cellData, collectionSlug, link, linkURL, rowData, viewType } = props
  const { config } = useConfig()
  const { drawerSlug } = useListDrawerContext()
  const date = <AdminDate value={cellData} />
  if (!cellData || !link || drawerSlug) return date
  const path =
    `/collections/${collectionSlug}${viewType === 'trash' ? '/trash' : ''}/${encodeURIComponent(String(rowData.id))}` as const
  return (
    <Link
      href={linkURL || formatAdminURL({ adminRoute: config.routes.admin, path })}
      prefetch={false}
    >
      {date}
    </Link>
  )
}

export function AdminTimestamps() {
  const { data, docConfig, isTrashed } = useDocumentInfo()
  if (!docConfig || !('timestamps' in docConfig) || !docConfig.timestamps || !data?.createdAt)
    return null

  return (
    <div className="store-admin-timestamps">
      <span>
        {isTrashed ? 'Excluído em' : 'Atualizado em'}: <AdminDate value={data.updatedAt} />
      </span>
      <span>
        Criado em: <AdminDate value={data.createdAt} />
      </span>
      <small>Horário de São Paulo</small>
    </div>
  )
}
