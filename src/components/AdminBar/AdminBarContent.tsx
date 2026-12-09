'use client'

import { PayloadAdminBar } from '@payloadcms/admin-bar'

/**
 * Barra do painel do Payload com os textos e as cores da loja. Carregada só para o admin.
 * `cmsURL` vazio: o login é lido no mesmo endereço da página (com ou sem `www`, o cookie
 * vai junto). O espaço é da barra: sem usuário ela não desenha nada, e não sobra faixa.
 */
export default function AdminBarContent() {
  return (
    <div className="superficie-escura bg-superficie-inversa text-texto-inverso">
      <div className="container">
        <PayloadAdminBar
          classNames={{ controls: 'font-medio', logo: '', user: '' }}
          cmsURL=""
          collectionLabels={{ plural: 'Páginas', singular: 'Página' }}
          logo={<span>Painel</span>}
          style={{
            backgroundColor: 'transparent',
            padding: '0.5rem 0',
            position: 'relative',
            zIndex: 'unset',
          }}
        />
      </div>
    </div>
  )
}
