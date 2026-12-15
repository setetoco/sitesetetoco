'use client'

import { Icon } from '@/components/ui/icon'
import { useAuth } from '@/providers/Auth'

import { actionButton } from './styles'

/**
 * Entrar / conta (`#accountBtn` de home.html). Deslogado: "Entrar ou
 * cadastrar" → /login; logado: "Olá, <primeiro nome>" → /account. No celular
 * fica só o ícone e o rótulo sai da tela, não do leitor de tela (`sr-only`):
 * o link nunca perde o nome acessível.
 */
export function AccountLink() {
  const { user } = useAuth()
  const firstName = user?.name?.trim().split(/\s+/)[0]

  return (
    // `<a>`, não `Link`: a conta abre numa carga nova, com a CSP rígida dela (`src/lib/csp.ts`;
    // a navegação do Next mantém a política da página de antes).
    <a href={user ? '/account' : '/login'} className={actionButton}>
      <Icon name="user" size="md" />
      {user ? (
        <span className="sr-only lg:not-sr-only">
          {firstName ? `Olá, ${firstName}` : 'Minha conta'}
        </span>
      ) : (
        <span className="sr-only leading-compacta lg:not-sr-only">
          Entrar <small className="block text-xs font-regular">ou cadastrar</small>
        </span>
      )}
    </a>
  )
}
