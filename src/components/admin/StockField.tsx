'use client'

import {
  Button,
  FieldLabel,
  NumberField,
  ReactSelect,
  toast,
  useConfig,
  useDocumentInfo,
  useField,
} from '@payloadcms/ui'
import type { NumberFieldClientComponent } from 'payload'
import { useCallback, useEffect, useId, useState } from 'react'

import { NO_CLIENT_IP } from '@/lib/rateLimit/messages'
import { STOCK_REASONS, type StockReason } from '@/lib/stock/reasons'

/** A lista do painel pede um array comum (o da loja é só leitura). */
const REASON_OPTIONS = [...STOCK_REASONS]

const READ_FAILED = 'Não foi possível ler o estoque. Recarregue a página.'
/** Texto do dono (23/12/2026). */
const UNCONFIRMED = 'Não deu para confirmar o ajuste. Confira o estoque acima antes de repetir.'

/** Sem resposta nesse tempo, a conexão travou: conta como resposta perdida. */
const READ_TIMEOUT_MS = 10_000
const ADJUST_TIMEOUT_MS = 20_000

const fieldOf = (body: unknown, key: string): unknown =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined

/**
 * O motivo da recusa: `error`, da rota do estoque, ou `errors[0].message`, da guarda da API (o
 * limite de pedidos) e do Payload.
 */
function errorOf(body: unknown): string | undefined {
  const own = fieldOf(body, 'error')
  if (typeof own === 'string') return own
  const list = fieldOf(body, 'errors')
  const message = Array.isArray(list) ? fieldOf(list[0], 'message') : undefined
  return typeof message === 'string' ? message : undefined
}

/** A resposta da rota do estoque, com prazo também para o corpo. Corpo que não é JSON: vazio. */
async function stockRequest(url: string, timeoutMs: number, init?: RequestInit) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      credentials: 'include',
      cache: 'no-store',
      ...init,
      signal: controller.signal,
    })
    const body: unknown = await res.json().catch(() => null)
    const inventory = fieldOf(body, 'inventory')
    return {
      status: res.status,
      inventory: res.ok && typeof inventory === 'number' ? inventory : null,
      error: errorOf(body),
    }
  } finally {
    clearTimeout(timer)
  }
}

/** O estoque de verdade (`GET …/estoque`). Sem resposta boa: lança. */
async function readStock(url: string): Promise<number> {
  const { status, inventory } = await stockRequest(url, READ_TIMEOUT_MS)
  if (inventory === null) throw new Error(String(status))
  return inventory
}

/**
 * O estoque no painel (passo 3 da parte 5). Sem documento salvo, é o campo comum (o painel quase
 * não passa por aí: a tela "Criar" já grava o rascunho, com 0). Com documento,
 * mostra o estoque de verdade (lido da tabela principal, não da versão aberta) e só muda pelo
 * "Ajustar estoque": quanto somar ou tirar e o motivo (`POST /api/{coleção}/:id/estoque`, que
 * grava o histórico). Salvar o produto não muda o estoque (src/collections/Products/keepRealStock.ts).
 *
 * Sem a confirmação da loja (a rede caiu ou travou, erro do servidor), o ajuste pode ter sido
 * gravado: repetir somaria duas vezes. O campo esvazia e o estoque é lido de novo, para o dono
 * conferir; sem essa leitura, o erro fica no lugar do número velho, e o botão, desligado.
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
  const [readFailed, setReadFailed] = useState(false)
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

  const showReadFailed = useCallback(() => {
    setReadFailed(true)
    toast.error(READ_FAILED)
  }, [])

  useEffect(() => {
    if (!url) return
    let alive = true
    readStock(url)
      .then((inventory) => {
        if (alive) show(inventory)
      })
      .catch(() => {
        if (alive) showReadFailed()
      })
    return () => {
      alive = false
    }
  }, [url, show, showReadFailed])

  if (!url) return <NumberField {...props} />

  const amount = Number(delta)
  const valid = delta.trim() !== '' && Number.isInteger(amount) && amount !== 0

  async function adjust() {
    if (!url || !valid) return
    setSending(true)
    // O que o dono digitou durante o envio já é o próximo ajuste: fica.
    const clearSent = () => setDelta((now) => (now === delta ? '' : now))
    // O 503 da guarda da loja (sem o IP do cliente) vai no lugar do texto geral; o de outro, não.
    let why: string | undefined
    try {
      const { status, inventory, error } = await stockRequest(url, ADJUST_TIMEOUT_MS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta: amount, reason }),
      })
      // Recusado pela loja: nada mudou.
      if (status >= 400 && status < 500) {
        toast.error(error ?? 'Não foi possível ajustar o estoque.')
        return
      }
      if (inventory === null) {
        if (status === 503 && error === NO_CLIENT_IP) why = error
        throw new Error(String(status))
      }
      show(inventory)
      clearSent()
      toast.success(`Estoque ajustado: agora ${inventory}.`)
    } catch {
      toast.error(why ?? UNCONFIRMED)
      clearSent()
      setReal(null)
      await readStock(url).then(show, showReadFailed)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="field-type" style={{ marginBottom: 'var(--base)' }}>
      <FieldLabel label="Estoque" />
      <p style={{ fontSize: '1.25rem', margin: '0 0 calc(var(--base) / 2)' }} aria-live="polite">
        {real !== null
          ? `${real} ${real === 1 ? 'unidade' : 'unidades'}`
          : readFailed
            ? READ_FAILED
            : 'Lendo o estoque…'}
      </p>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'calc(var(--base) / 2)',
          alignItems: 'end',
        }}
      >
        {/* As classes `field-type` e `number` são do painel: dão ao campo o estilo dos outros. */}
        <div className="field-type number" style={{ flex: '0 1 16rem' }}>
          <FieldLabel htmlFor={deltaId} label="Somar ou tirar (ex.: 5 ou -2)" />
          <input
            id={deltaId}
            type="number"
            step={1}
            inputMode="numeric"
            value={delta}
            onChange={(e) => setDelta(e.target.value)}
          />
        </div>
        <div className="field-type select" style={{ flex: '0 1 18rem' }}>
          <FieldLabel htmlFor={reasonId} label="Motivo" />
          <ReactSelect
            inputId={reasonId}
            isClearable={false}
            isSearchable={false}
            options={REASON_OPTIONS}
            value={REASON_OPTIONS.find((o) => o.value === reason)}
            onChange={(option) => {
              if (!Array.isArray(option)) setReason(option.value as StockReason)
            }}
          />
        </div>
        <Button
          buttonStyle="secondary"
          size="large"
          disabled={!valid || sending || real === null}
          // Só o `aria-disabled` (o painel já tira o clique): desligado de verdade, o botão perderia o
          // foco para o começo da página a cada ajuste.
          extraButtonProps={{ disabled: false }}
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
