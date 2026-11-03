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
  const [error, setError] = useState<unknown>(null)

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
      if (error) {
        toast.error('Houve um erro. Recarregue a página e tente de novo.')
        return
      }

      setLoading(true)

      try {
        toast.promise(
          new Promise((resolve, reject) => {
            try {
              fetch('/next/seed', { method: 'POST', credentials: 'include' })
                .then((res) => {
                  if (res.ok) {
                    resolve(true)
                    setSeeded(true)
                  } else {
                    reject('Erro ao carregar os dados de exemplo.')
                  }
                })
                .catch((error) => {
                  reject(error)
                })
            } catch (error) {
              reject(error)
            }
          }),
          {
            loading: 'Carregando dados de exemplo…',
            success: <SuccessMessage />,
            error: 'Erro ao carregar os dados de exemplo.',
          },
        )
      } catch (err) {
        setError(err)
      }
    },
    [loading, seeded, error],
  )

  let message = ''
  if (loading) message = ' (carregando…)'
  if (seeded) message = ' (pronto)'
  if (error) message = ` (erro: ${error})`

  return (
    <Fragment>
      <button className="seedButton" onClick={handleClick}>
        Carregar dados de exemplo
      </button>
      {message}
    </Fragment>
  )
}
