'use client'

import { PayloadAdminBar } from '@payloadcms/admin-bar'

/** Barra do painel do Payload com os textos e as cores da loja. Carregada só para o admin. */
export default function AdminBarContent() {
  return (
    <div className="superficie-escura bg-superficie-inversa py-2 text-texto-inverso">
      <div className="container">
        <PayloadAdminBar
          className="py-2"
          classNames={{ controls: 'font-medio', logo: '', user: '' }}
          cmsURL={process.env.NEXT_PUBLIC_SERVER_URL}
          collectionLabels={{ plural: 'Páginas', singular: 'Página' }}
          logo={<span>Painel</span>}
          style={{
            backgroundColor: 'transparent',
            padding: 0,
            position: 'relative',
            zIndex: 'unset',
          }}
        />
      </div>
    </div>
  )
}
