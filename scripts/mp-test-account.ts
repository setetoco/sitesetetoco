/**
 * Confere que o Access Token do Mercado Pago do arquivo de ambiente do dev é de uma conta de
 * TESTE, antes da compra de teste com o aviso real pelo túnel
 * (docs/08-operacao/desenvolvimento-local.md). A mesma trava do `test:net` e do `test:sandbox`
 * (`tests/helpers/mercadopagoTestAccount.ts`). Nunca mostra a chave nem dado da conta: só "ok"
 * ou o motivo da recusa, e sai com código 1. Lê só o `.env` (o arquivo do dev deste projeto) e não
 * passa por cima de uma variável já exportada no shell: o token guardado noutro arquivo (como
 * `.env.local`, que o `next dev` também lê) não é o conferido aqui.
 *
 * `pnpm mp:test-account`
 */
import 'dotenv/config'

import { assertMercadoPagoTestAccount } from '../tests/helpers/mercadopagoTestAccount'

const token = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()
try {
  if (!token) throw new Error('Falta o Access Token do Mercado Pago no arquivo de ambiente.')
  await assertMercadoPagoTestAccount(token)
  console.log('ok: a conta do Mercado Pago do arquivo de ambiente é de TESTE.')
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Falha ao conferir a conta.')
  process.exit(1)
}
