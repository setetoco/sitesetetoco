'use client'

import { Banner, Button } from '@payloadcms/ui'
import { useEffect, useId, useRef, useState } from 'react'

import { ACCOUNT_API_COPY } from '@/components/Account/accountApi'
import { PENDING_LABEL } from '@/components/ui/button'
import type { FailedAlert } from '@/lib/failedAlert'

import './index.scss'

/** Textos do dono (01/01/2027). */
const FAILED_ALERTS_COPY = {
  notice:
    'Há avisos por e-mail que não saíram. Confira cada um e, se for uma desistência, confirme à cliente por e-mail.',
  resolve: 'Já resolvi',
} as const

/** Sem resposta nesse tempo, a conexão travou: o dono pode tentar de novo (repetir não muda nada). */
const RESOLVE_TIMEOUT_MS = 15_000

/** Marca o aviso como resolvido. Qualquer falha, de rede ou da loja: `false`. */
async function postResolved(url: string): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), RESOLVE_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

type Props = {
  alerts: FailedAlert[]
  /** O começo da rota: `<endpoint>/<id>/resolvido`. */
  endpoint: string
  /** Para onde vai o foco depois do último aviso (um título da página, com `tabIndex={-1}`). */
  afterId: string
}

/**
 * Os avisos por e-mail que não saíram, um por linha, até o dono apertar "Já resolvi". A linha some,
 * e o foco vai ao botão da seguinte (ou da anterior, ou ao título depois do aviso): nunca ao começo
 * da página. Se o dono já levou o foco a outro lugar durante o envio, ele fica lá.
 */
export function FailedAlerts({ alerts, endpoint, afterId }: Props) {
  const uid = useId()
  const [resolved, setResolved] = useState<ReadonlySet<number>>(new Set())
  const [sending, setSending] = useState<number | null>(null)
  /** A linha em que o "Já resolvi" não deu certo: o erro aparece nela. */
  const [failed, setFailed] = useState<number | null>(null)
  const list = useRef<HTMLUListElement>(null)
  /** O lugar da linha que acabou de sair. */
  const leaving = useRef<number | null>(null)
  const open = alerts.filter(({ id }) => !resolved.has(id))

  useEffect(() => {
    const index = leaving.current
    if (index === null) return
    leaving.current = null
    // A linha que saiu levou o foco com ela: sem isto, o foco está no `body`.
    const focused = document.activeElement
    if (focused && focused !== document.body) return
    const buttons = list.current?.querySelectorAll('button')
    const next = buttons?.[Math.min(index, buttons.length - 1)]
    ;(next ?? document.getElementById(afterId))?.focus()
  }, [resolved, afterId])

  if (open.length === 0) return null

  const resolve = async (id: number, index: number) => {
    setSending(id)
    setFailed(null)
    const ok = await postResolved(`${endpoint}/${id}/resolvido`)
    setSending(null)
    if (!ok) return setFailed(id)
    leaving.current = index
    setResolved((now) => new Set(now).add(id))
  }

  return (
    <Banner type="error" className="failed-alerts">
      <p>{FAILED_ALERTS_COPY.notice}</p>
      <ul ref={list} className="failed-alerts__list">
        {open.map(({ id, subject, when, links, payment }, index) => (
          <li key={id}>
            <div>
              <div id={`${uid}-${id}`}>
                <strong>{subject}</strong>, {when}
                {links.map(({ label, url }) => (
                  <span key={url}>
                    {' · '}
                    <a href={url}>{label}</a>
                  </span>
                ))}
                {payment ? ` · ${payment}` : null}
              </div>
              <div role="alert">{failed === id ? ACCOUNT_API_COPY.unavailable : null}</div>
            </div>
            <Button
              buttonStyle="secondary"
              size="small"
              margin={false}
              // Só o `aria-disabled`, que já ignora o clique: desligado de verdade, o botão perderia
              // o foco durante o envio.
              disabled={sending !== null}
              extraButtonProps={{ disabled: false, 'aria-describedby': `${uid}-${id}` }}
              onClick={() => void resolve(id, index)}
            >
              {FAILED_ALERTS_COPY.resolve}
            </Button>
          </li>
        ))}
      </ul>
      <div role="status" className="sr-only">
        {sending !== null ? PENDING_LABEL : null}
      </div>
    </Banner>
  )
}
