'use client'

import { useDocumentInfo } from '@payloadcms/ui'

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
export function AdminDateCell({ cellData }: { cellData?: string | null }) {
  return cellData ? <time dateTime={cellData}>{format(cellData)}</time> : null
}

export function AdminTimestamps() {
  const { data, docConfig, isTrashed } = useDocumentInfo()
  if (!docConfig || !('timestamps' in docConfig) || !docConfig.timestamps || !data?.createdAt)
    return null

  return (
    <div className="store-admin-timestamps">
      <span>
        {isTrashed ? 'Excluído em' : 'Atualizado em'}: <AdminDateCell cellData={data.updatedAt} />
      </span>
      <span>
        Criado em: <AdminDateCell cellData={data.createdAt} />
      </span>
      <small>Horário de São Paulo</small>
    </div>
  )
}
