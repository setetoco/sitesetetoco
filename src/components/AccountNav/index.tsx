'use client'

import { requestSignOut } from '@/components/Account/useSignOut'
import { Button } from '@/components/ui/button'
import { cn } from '@/utilities/cn'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { ACCOUNT_NAV_COPY } from './copy'

export { ACCOUNT_NAV_COPY }

type Props = {
  className?: string
  /**
   * `column`: a coluna ao lado do conteúdo, a partir de `md`. `row`: a fileira acima do conteúdo,
   * no celular (parte 5, passo 7: sem ela, no celular não havia caminho da conta aos pedidos).
   */
  layout?: 'column' | 'row'
}

type Current = 'page' | 'true' | undefined

/**
 * Qual item está aberto. Na tela de um pedido, "Meus pedidos" é a seção aberta, não a página:
 * `aria-current="true"` faz o leitor dizer "atual", sem o "página" da lista.
 */
const LINKS = [
  {
    href: '/account',
    label: ACCOUNT_NAV_COPY.settings,
    current: (p: string): Current => (p === '/account' ? 'page' : undefined),
  },
  {
    href: '/orders',
    label: ACCOUNT_NAV_COPY.orders,
    current: (p: string): Current =>
      p === '/orders' ? 'page' : p.startsWith('/orders/') ? 'true' : undefined,
  },
] as const

/** O item aberto: sublinhado e mais forte, não só a cor (WCAG 1.4.1). */
const ITEM = 'text-texto-secundario no-underline hover:text-acao-primaria'
const CURRENT = 'text-acao-primaria font-semiforte underline'

/**
 * O menu da conta. "Sair" é um botão (D-0052): pede a saída e abre /logout numa carga nova
 * (`requestSignOut`); a /logout aberta por um link de fora só pergunta. O item aberto leva
 * `aria-current`.
 */
export const AccountNav: React.FC<Props> = ({ className, layout = 'column' }) => {
  const pathname = usePathname()
  const row = layout === 'row'

  return (
    <nav aria-label={ACCOUNT_NAV_COPY.settings} className={className}>
      <ul className={cn('flex', row ? 'flex-wrap items-center gap-x-5' : 'flex-col gap-2')}>
        {LINKS.map(({ href, label, current }) => {
          const open = current(pathname)
          return (
            <li key={href}>
              {/* A classe vai no botão, que junta as duas pelo `cn`: no link de dentro, o
                  `underline` do botão e o `no-underline` do item ficariam juntos. */}
              <Button asChild variant="link" className={cn(ITEM, open && CURRENT)}>
                <Link href={href} aria-current={open}>
                  {label}
                </Link>
              </Button>
            </li>
          )
        })}
        {row ? (
          <li>
            <SignOut onClick={requestSignOut} />
          </li>
        ) : null}
      </ul>

      {row ? null : (
        <>
          <hr className="my-4 w-full border-borda-padrao" />
          <SignOut onClick={requestSignOut} />
        </>
      )}
    </nav>
  )
}

/** "Sair" é curto (30 px): largura mínima de 44 px para o toque, com o texto alinhado aos links. */
function SignOut({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="link"
      className={cn(ITEM, 'min-w-11 justify-start')}
      onClick={onClick}
    >
      {ACCOUNT_NAV_COPY.signOut}
    </Button>
  )
}
