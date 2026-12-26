import type { Payload } from 'payload'

import type { User } from '@/payload-types'

/**
 * A conta do login do pedido; `null` só quando não há login. O `auth` do Payload engole a falha do
 * banco e também responde "sem conta", e quem está logada iria a "Entrar". Por isso, sem conta, uma
 * leitura que lança se o banco está fora (o erro sobe), e o login lido de novo, para a falha que passou.
 */
export async function signedInUser(payload: Payload, headers: Headers): Promise<User | null> {
  const read = async () => (await payload.auth({ headers })).user
  const user = await read()
  if (user) return user
  await payload.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    pagination: false,
    select: {},
    overrideAccess: true,
  })
  return read()
}
