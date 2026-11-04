'use client'

import React, { Fragment, useCallback, useState, MouseEvent } from 'react'
import { toast } from '@payloadcms/ui'

import './index.scss'

const SuccessMessage: React.FC = () => (
  <div>
    Dados de exemplo carregados. Agora você pode{' '}
    <a target="_blank" href="/">
      abrir a loja
    </a>
  </div>
)

export const SeedButton: React.FC = () => {
  const [loading, setLoading] = useState(false)
  const [seeded, setSeeded] = useState(false)
  const [error, setError] = useState(false)

  const handleClick = useCallback(
    async (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault()

      if (seeded) {
        toast.info('Os dados de exemplo já foram carregados.')
        return
      }
      if (loading) {
        toast.info('Carregamento já em andamento.')
        return
      }
      setError(false)
      setLoading(true)

      try {
        const request = fetch('/next/seed', { method: 'POST', credentials: 'include' }).then(
          (res) => {
            if (!res.ok) throw new Error('Erro ao carregar os dados de exemplo.')
            setSeeded(true)
          },
        )
        toast.promise(request, {
          loading: 'Carregando dados de exemplo…',
          success: <SuccessMessage />,
          error: 'Erro ao carregar os dados de exemplo.',
        })
        await request
      } catch {
        setError(true)
      } finally {
        setLoading(false)
      }
    },
    [loading, seeded],
  )

  let message = ''
  if (loading) message = ' (carregando…)'
  if (seeded) message = ' (pronto)'
  if (error) message = ' (erro ao carregar. Tente de novo.)'

  return (
    <Fragment>
      <button
        type="button"
        className="seedButton"
        onClick={handleClick}
        disabled={loading}
        aria-busy={loading}
      >
        Carregar dados de exemplo
      </button>
      <span role="status">{message}</span>
    </Fragment>
  )
}
