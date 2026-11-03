import { Banner } from '@payloadcms/ui'
import React from 'react'

import { SeedButton } from './SeedButton'
import './index.scss'

const baseClass = 'before-dashboard'

/**
 * Boas-vindas do painel. O botão de dados de exemplo apaga tudo e recria o
 * conteúdo do exemplo, por isso só aparece fora de produção.
 */
export const BeforeDashboard: React.FC = () => {
  return (
    <div className={baseClass}>
      <Banner className={`${baseClass}__banner`} type="success">
        <h4>Bem-vindo ao painel da loja</h4>
      </Banner>
      Por aqui você cadastra produtos, acompanha pedidos e cuida do estoque.
      <ul className={`${baseClass}__instructions`}>
        <li>
          {'Veja a loja como o cliente vê: '}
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
