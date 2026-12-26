import configPromise from '@payload-config'
import {
  createLocalReq,
  generateExpiredPayloadCookie,
  getPayload,
  logoutOperation,
  parseCookies,
} from 'payload'

import { fromForeignSite } from '@/lib/http/foreignSite'
import { signedInUser } from '@/lib/auth/signedInUser'
import { SIGN_OUT_EARLY } from '@/lib/auth/signOutCookie'
import { safeErrorFields } from '@/lib/safeErrorFields'

/**
 * Tempo máximo na hospedagem (P-1140): o de todas as rotas do checkout e da conta, que falam com o
 * Mercado Pago ou mandam e-mail depois da resposta (tests/int/max-duration.int.spec.ts).
 */
export const maxDuration = 120

/**
 * `POST /conta/sair`: sai da conta neste aparelho (passo 3.6.4). A resposta vence o cookie
 * de login, também quando o servidor não acha a conta nele: o `POST /api/users/logout` do Payload
 * responde 400 sem vencer o cookie quando a leitura da sessão falha (a estratégia do JWT engole o
 * erro do banco), e num computador de mais gente a conta ficaria aberta para o próximo.
 * - 200 `{ status: 'signedOut' }`: havia o cookie; ele vence e, se a sessão for achada, ela sai
 *   da conta (`logoutOperation`). A falha do banco ao tirar a sessão vai ao log, sem o token: o
 *   aparelho já saiu, e a sessão vence sozinha no prazo do token.
 * - O pedido que o menu adianta (`SIGN_OUT_EARLY`) só tira a sessão: a resposta dele pode chegar com a
 *   cliente já de volta à conta, e venceria o login novo. O cookie, quem vence é o pedido da /logout, que
 *   vem logo depois. Com o banco fora, vence também: a aba pode fechar antes de a /logout abrir.
 * - 200 `{ status: 'alreadyOut' }`: não havia o cookie (saiu noutra aba, sessão vencida).
 * - 403, sem `Set-Cookie`: o pedido veio de outro site (D-0052, `fromForeignSite`). Um formulário
 *   de outro site que posta aqui é navegação de topo, e o navegador aplicaria o cookie vencido: a
 *   cliente sairia da conta sem querer.
 * Sem limite por IP: o limite poderia impedir alguém de sair. Sem o cookie não há trabalho no
 * banco; com ele, só a própria sessão sai.
 */
export async function POST(request: Request): Promise<Response> {
  const payload = await getPayload({ config: configPromise })
  if (fromForeignSite(payload, request))
    return new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const users = payload.collections.users
  const expired = generateExpiredPayloadCookie({
    collectionAuthConfig: users.config.auth,
    cookiePrefix: payload.config.cookiePrefix,
  })
  const hadCookie = parseCookies(request.headers).has(`${payload.config.cookiePrefix}-token`)
  let keepsCookie = Object.keys(SIGN_OUT_EARLY).some((name) => request.headers.has(name))
  if (hadCookie) {
    try {
      const user = await signedInUser(payload, request.headers)
      if (user?.collection === 'users') {
        const req = await createLocalReq({ user }, payload)
        await logoutOperation({ collection: users, req })
      }
    } catch (error) {
      keepsCookie = false
      console.error('Conta: sessão não tirada ao sair', safeErrorFields(error))
    }
  }
  return Response.json(
    { status: hadCookie ? 'signedOut' : 'alreadyOut' },
    {
      headers: { 'Cache-Control': 'no-store', ...(keepsCookie ? {} : { 'Set-Cookie': expired }) },
    },
  )
}
