import configPromise from '@payload-config'
import {
  createLocalReq,
  generateExpiredPayloadCookie,
  getPayload,
  logoutOperation,
  parseCookies,
} from 'payload'

import { safeErrorFields } from '@/lib/safeErrorFields'

/**
 * `POST /conta/sair`: sai da conta neste aparelho (passo 3.6.4). A resposta SEMPRE vence o cookie
 * de login, também quando o servidor não acha a conta nele: o `POST /api/users/logout` do Payload
 * responde 400 sem vencer o cookie quando a leitura da sessão falha (a estratégia do JWT engole o
 * erro do banco), e num computador de mais gente a conta ficaria aberta para o próximo.
 * - 200 `{ status: 'signedOut' }`: havia o cookie; ele vence e, se a sessão for achada, ela sai
 *   da conta (`logoutOperation`). A falha do banco ao tirar a sessão vai ao log, sem o token: o
 *   aparelho já saiu, e a sessão vence sozinha no prazo do token.
 * - 200 `{ status: 'alreadyOut' }`: não havia o cookie (saiu noutra aba, sessão vencida).
 * - 403, sem `Set-Cookie`: o pedido veio de outro site (D-0052). Um formulário de outro site que
 *   posta aqui é navegação de topo, e o navegador aplicaria o cookie vencido: a cliente sairia da
 *   conta sem querer. Vale o `Sec-Fetch-Site` do navegador: só `same-origin` (a própria loja) ou
 *   `none` (nunca de outra página); um subdomínio (`same-site`) não é a loja. Sem ele (navegador
 *   antigo), a `Origin`, contra a lista `csrf` do Payload (o `serverURL` sempre está nela).
 * Sem limite por IP: o limite poderia impedir alguém de sair. Sem o cookie não há trabalho no
 * banco; com ele, só a própria sessão sai.
 */
export async function POST(request: Request): Promise<Response> {
  const payload = await getPayload({ config: configPromise })
  const site = request.headers.get('sec-fetch-site')
  const origin = request.headers.get('origin')
  const foreign = site
    ? site !== 'same-origin' && site !== 'none'
    : Boolean(origin) && !payload.config.csrf.includes(origin!)
  if (foreign) return new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const users = payload.collections.users
  const expired = generateExpiredPayloadCookie({
    collectionAuthConfig: users.config.auth,
    cookiePrefix: payload.config.cookiePrefix,
  })
  const hadCookie = parseCookies(request.headers).has(`${payload.config.cookiePrefix}-token`)
  if (hadCookie) {
    try {
      const { user } = await payload.auth({ headers: request.headers })
      if (user?.collection === 'users') {
        const req = await createLocalReq({ user }, payload)
        await logoutOperation({ collection: users, req })
      }
    } catch (error) {
      console.error('Conta: sessão não tirada ao sair', safeErrorFields(error))
    }
  }
  return Response.json(
    { status: hadCookie ? 'signedOut' : 'alreadyOut' },
    { headers: { 'Set-Cookie': expired, 'Cache-Control': 'no-store' } },
  )
}
