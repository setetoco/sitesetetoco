'use client'

import { requestSignOut } from '@/components/Account/useSignOut'
import { Button } from '@/components/ui/button'
import clsx from 'clsx'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'

/** Textos do menu da conta (lote da parte 3, T66, aprovado pelo dono). */
export const ACCOUNT_NAV_COPY = {
  settings: 'Minha conta',
  addresses: 'Endereços',
  orders: 'Meus pedidos',
  signOut: 'Sair',
} as const

type Props = {
  className?: string
}

/**
 * O menu da conta. "Sair" é um botão (D-0052): pede a saída na memória da aba e abre /logout, que
 * sai sozinha; a /logout aberta por um link de fora só pergunta.
 */
export const AccountNav: React.FC<Props> = ({ className }) => {
  const pathname = usePathname()
  const router = useRouter()

  return (
    <div className={clsx(className)}>
      <ul className="flex flex-col gap-2">
        <li>
          <Button asChild variant="link">
            <Link
              href="/account"
              className={clsx('text-texto-secundario hover:text-primary hover:no-underline', {
                'text-primary': pathname === '/account',
              })}
            >
              {ACCOUNT_NAV_COPY.settings}
            </Link>
          </Button>
        </li>

        <li>
          <Button asChild variant="link">
            <Link
              href="/account/addresses"
              className={clsx('text-texto-secundario hover:text-primary hover:no-underline', {
                'text-primary': pathname === '/account/addresses',
              })}
            >
              {ACCOUNT_NAV_COPY.addresses}
            </Link>
          </Button>
        </li>

        <li>
          <Button
            asChild
            variant="link"
            className={clsx('text-texto-secundario hover:text-primary hover:no-underline', {
              'text-primary': pathname === '/orders' || pathname.includes('/orders'),
            })}
          >
            <Link href="/orders">{ACCOUNT_NAV_COPY.orders}</Link>
          </Button>
        </li>
      </ul>

      <hr className="w-full border-borda-padrao" />

      <Button
        type="button"
        variant="link"
        className="text-texto-secundario hover:text-primary hover:no-underline"
        onClick={() => {
          requestSignOut()
          router.push('/logout')
        }}
      >
        {ACCOUNT_NAV_COPY.signOut}
      </Button>
    </div>
  )
}
