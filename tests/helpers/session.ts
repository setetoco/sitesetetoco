import { createLocalReq, loginOperation, type Payload } from 'payload'

/**
 * A chave da sessão de uma conta, para o teste montar o cookie de login. Nem a Local API nem a
 * REST a devolvem no corpo (`removeTokenFromResponses` em `users`): aqui ela sai da operação de
 * login, a mesma que as duas chamam.
 */
export async function sessionToken(
  payload: Payload,
  data: { email: string; password: string },
): Promise<string> {
  const collection = payload.collections.users
  const req = await createLocalReq({}, payload)
  const { token } = await loginOperation({ collection, data, overrideAccess: true, req })
  if (typeof token !== 'string') throw new Error('o login do teste não devolveu a chave')
  return token
}

/** A resposta da rota no teste de servidor (`Response`) ou no e2e (`APIResponse` do Playwright). */
type Answer = Response | { headers(): Record<string, string> }

/** A chave que a resposta de login, de sessão renovada ou de senha nova põe no cookie. */
export function cookieToken(res: Answer): string {
  const header =
    typeof res.headers === 'function' ? res.headers()['set-cookie'] : res.headers.get('set-cookie')
  const token = /(?:^|[,\n]\s*)payload-token=([^;]+)/.exec(header ?? '')?.[1]
  if (!token) throw new Error('a resposta não pôs o cookie de login')
  return token
}
