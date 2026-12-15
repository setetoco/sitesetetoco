import { expect } from '@playwright/test'
import { getPayload } from 'payload'

import { codeHash } from '../../src/lib/auth/emailCode'
import config from '../../src/payload.config.js'

/**
 * O e2e não lê e-mail (fora de produção sem chave, a loja não envia: `src/lib/email.ts`). Para
 * confirmar um cadastro pela tela, espera o código que o cadastro gravou (o trabalho roda depois
 * da resposta) e troca o resumo pelo de um código conhecido, com o mesmo segredo do servidor.
 * Validade e tentativas ficam as do código de verdade.
 */
export async function knownSignupCode(email: string, code = '246810'): Promise<string> {
  const payload = await getPayload({ config })
  let account: { id: number | string; emailCode?: Record<string, unknown> | null } | undefined
  await expect
    .poll(
      async () => {
        // Direto no banco: o grupo `emailCode` não sai pela API.
        account =
          (await payload.db.findOne<NonNullable<typeof account>>({
            collection: 'users',
            where: { email: { equals: email.toLowerCase() } },
          })) ?? undefined
        return account?.emailCode?.hash ?? null
      },
      { message: `o cadastro de ${email} ainda não gravou o código` },
    )
    .not.toBeNull()
  await payload.db.updateOne({
    collection: 'users',
    id: account!.id,
    // Só o resumo: o resto do grupo fica como o cadastro gravou.
    data: { emailCode: { hash: codeHash(payload.secret, account!.id, code) } },
  })
  return code
}
