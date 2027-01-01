import { Banner } from '@payloadcms/ui'
import type { Payload } from 'payload'
import React from 'react'

import { EMAIL_FAILURE_NOTICE, emailFailing } from '@/lib/emailHealth'
import { failedAlerts } from '@/payments/jobs/failedAlerts'

import { FailedAlerts } from './FailedAlerts'
import { SeedButton } from './SeedButton'
import './index.scss'

const baseClass = 'before-dashboard'
const TITLE_ID = 'painel-boas-vindas'
/** Texto do dono (01/01/2027). */
const UNREAD_ALERTS_NOTICE =
  'Não foi possível ler os avisos por e-mail que não saíram. Recarregue a página.'

/**
 * Boas-vindas do painel. O botão de dados de exemplo apaga tudo e recria o
 * conteúdo do exemplo, por isso só aparece fora de produção.
 *
 * No topo, o que não pode depender de e-mail: o último envio que falhou (`emailHealth`, some
 * quando outro sai) e os avisos que a fila desistiu de mandar (`failedAlerts`, ficam até o dono
 * resolver cada um; sem conseguir ler, a frase que diz isso).
 */
export const BeforeDashboard = async ({ payload }: { payload: Payload }) => {
  const [emailsFailing, unsent] = await Promise.all([emailFailing(payload), failedAlerts(payload)])
  return (
    <div className={baseClass}>
      {emailsFailing ? <Banner type="error">{EMAIL_FAILURE_NOTICE}</Banner> : null}
      {unsent.ok ? (
        <FailedAlerts
          alerts={unsent.alerts}
          endpoint={`${payload.config.routes.api}/avisos-por-email`}
          afterId={TITLE_ID}
        />
      ) : (
        <Banner type="error">{UNREAD_ALERTS_NOTICE}</Banner>
      )}
      <Banner className={`${baseClass}__banner`} type="success">
        <h4 id={TITLE_ID} tabIndex={-1}>
          Bem-vindo ao painel da loja
        </h4>
      </Banner>
      Por aqui você cadastra produtos, acompanha pedidos e cuida do estoque.
      <ul className={`${baseClass}__instructions`}>
        <li>
          {'Veja a loja como a cliente vê: '}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/">abrir a loja</a>.
        </li>
        {process.env.NODE_ENV !== 'production' && (
          <li>
            <SeedButton />
            {' (só em desenvolvimento: apaga tudo e recria produtos e páginas de exemplo).'}
          </li>
        )}
      </ul>
    </div>
  )
}
