import configPromise from '@payload-config'
import { cookies, headers as getHeaders } from 'next/headers'
import { redirect as goTo } from 'next/navigation'
import { getPayload } from 'payload'
import { getSafeRedirect } from 'payload/shared'

import { signedInUser } from '@/lib/auth/signedInUser'
import { signOutCookie } from '@/lib/auth/signOutCookie'
import { getServerSideURL } from '@/utilities/getURL'

import { destinationFor } from './destination'

/** O `?redirect=` das páginas da conta. */
export type AccountSearch = Promise<{ redirect?: string | string[] }>

/**
 * O destino leva ao painel ou à saída? O caminho como o navegador e o Next o resolvem (os
 * segmentos com ponto, o `%xx`), só para a conferência; caixa ignorada. Ilegível: leva.
 */
function panelOrSignOut(path: string): boolean {
  let resolved: string
  try {
    resolved = decodeURIComponent(new URL(path, 'https://loja.invalid').pathname).toLowerCase()
  } catch {
    return true
  }
  return ['/admin', '/logout'].some((root) => resolved === root || resolved.startsWith(`${root}/`))
}

/**
 * Para onde a conta vai depois de entrar: o `?redirect=` só se for caminho da própria loja
 * (`getSafeRedirect`), e sem o `#` (um destino `/reset-password#token=…` levaria a quem entra a
 * tela de nova senha de outra conta); senão, a página da conta. Nunca o painel nem a saída
 * (D-0052, D4): a saída do painel não pergunta antes de tirar a conta. O admin vai ao painel por
 * `destinationFor`.
 */
export async function redirectOf(searchParams: AccountSearch): Promise<string> {
  const { redirect } = await searchParams
  const safe = getSafeRedirect({
    fallbackTo: '/account',
    redirectTo: typeof redirect === 'string' ? redirect : '',
  })
  // Corta o texto, sem normalizar: `new URL` faria de `/.//outro.site` um `//outro.site`.
  const path = safe.split('#')[0]!
  return panelOrSignOut(path) ? '/account' : path
}

/** O caminho de outra página da conta, levando o mesmo destino. */
export const withRedirect = (path: string, redirect: string) =>
  redirect === '/account' ? path : `${path}?redirect=${encodeURIComponent(redirect)}`

/** Quem já entrou não vê "Entrar" nem "Criar conta": vai direto para o destino. */
export async function leaveIfSignedIn(redirect: string): Promise<void> {
  const payload = await getPayload({ config: configPromise })
  const { user } = await payload.auth({ headers: await getHeaders() })
  if (user) goTo(destinationFor(user, redirect))
}

/**
 * A conta de quem abriu uma página da conta, lida do login no servidor (nunca da URL). Sem login,
 * vai a "Entrar", que volta a esta página (`back`: o caminho dela, com a busca). Com o pedido de sair
 * ainda aberto ("Voltar" antes de a saída terminar), vai a /logout, que a conclui: os dados nem saem do
 * servidor. Com o banco fora, lança (a tela de erro, com "Tentar de novo"), nunca "Entrar".
 */
export async function signedInOrLogin(back: string) {
  if ((await cookies()).has(signOutCookie(getServerSideURL().startsWith('https:')))) goTo('/logout')
  const payload = await getPayload({ config: configPromise })
  const user = await signedInUser(payload, await getHeaders())
  if (!user) goTo(`/login?redirect=${encodeURIComponent(back)}`)
  return { payload, user }
}
