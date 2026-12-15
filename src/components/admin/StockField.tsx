'use client'

import {
  Button,
  FieldLabel,
  NumberField,
  toast,
  useConfig,
  useDocumentInfo,
  useField,
} from '@payloadcms/ui'
import type { NumberFieldClientComponent } from 'payload'
import { useCallback, useEffect, useId, useState } from 'react'

import { STOCK_REASONS, type StockReason } from '@/lib/stock/reasons'

/**
 * O estoque no painel (passo 3 da parte 5). Sem documento salvo, é o campo comum (o painel quase
 * não passa por aí: a tela "Criar" já grava o rascunho, com 0). Com documento,
 * mostra o estoque de verdade (lido da tabela principal, não da versão aberta) e só muda pelo
 * "Ajustar estoque": quanto somar ou tirar e o motivo (`POST /api/{coleção}/:id/estoque`, que
 * grava o histórico). Salvar o produto não muda o estoque (src/collections/Products/keepRealStock.ts).
 */
export const StockField: NumberFieldClientComponent = (props) => {
  const { id, collectionSlug } = useDocumentInfo()
  const { setValue } = useField<number>({ path: props.path })
  const {
    config: {
      serverURL,
      routes: { api },
    },
  } = useConfig()
  const url = id ? `${serverURL}${api}/${collectionSlug}/${id}/estoque` : null
  const [real, setReal] = useState<number | null>(null)
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState<StockReason>('entrada')
  const [sending, setSending] = useState(false)
  const deltaId = useId()
  const reasonId = useId()

  const show = useCallback(
    (inventory: number) => {
      setReal(inventory)
      // O formulário fica com o número de verdade, sem marcar o documento como mudado.
      setValue(inventory, true)
    },
    [setValue],
  )

  useEffect(() => {
    if (!url) return
    let alive = true
    fetch(url, { credentials: 'include', cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        return (await res.json()) as { inventory: number }
      })
      .then((body) => {
        if (alive) show(body.inventory)
      })
      .catch(() => {
        if (alive) toast.error('Não foi possível ler o estoque. Recarregue a página.')
      })
    return () => {
      alive = false
    }
  }, [url, show])

  if (!url) return <NumberField {...props} />

  const amount = Number(delta)
  const valid = delta.trim() !== '' && Number.isInteger(amount) && amount !== 0

  async function adjust() {
    if (!url || !valid) return
    setSending(true)
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta: amount, reason }),
      })
      const body = (await res.json().catch(() => ({}))) as { inventory?: number; error?: string }
      if (!res.ok || body.inventory === undefined) {
        toast.error(body.error ?? 'Não foi possível ajustar o estoque.')
        return
      }
      show(body.inventory)
      setDelta('')
      toast.success(`Estoque ajustado: agora ${body.inventory}.`)
    } catch {
      toast.error('Não foi possível ajustar o estoque. Confira a conexão.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="field-type" style={{ marginBottom: 'var(--base)' }}>
      <FieldLabel label="Estoque" />
      <p style={{ fontSize: '1.25rem', margin: '0 0 calc(var(--base) / 2)' }} aria-live="polite">
        {real === null ? 'Lendo o estoque…' : `${real} ${real === 1 ? 'unidade' : 'unidades'}`}
      </p>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'calc(var(--base) / 2)',
          alignItems: 'end',
        }}
      >
        <div>
          <label htmlFor={deltaId} className="field-label">
            Somar ou tirar (ex.: 5 ou -2)
          </label>
          <input
            id={deltaId}
            type="number"
            step={1}
            inputMode="numeric"
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
            style={{ width: '10rem' }}
          />
        </div>
        <div>
          <label htmlFor={reasonId} className="field-label">
            Motivo
          </label>
          <select
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value as StockReason)}
          >
            {STOCK_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <Button
          buttonStyle="secondary"
          size="medium"
          disabled={!valid || sending || real === null}
          onClick={() => void adjust()}
          margin={false}
        >
          {sending ? 'Ajustando…' : 'Ajustar estoque'}
        </Button>
      </div>
      <p className="field-description">
        Salvar não muda o estoque. Use o ajuste: a venda baixa sozinha, e cada ajuste fica no
        Histórico do estoque.
      </p>
    </div>
  )
}
