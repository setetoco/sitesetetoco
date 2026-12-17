import globalSetup from './globalSetup'
import { assertMercadoPagoTestAccount } from './mercadopagoTestAccount'

/**
 * Começo da rodada do `test:sandbox` (`playwright.sandbox.config.ts`): antes de qualquer compra,
 * confere que as credenciais do Mercado Pago do arquivo de ambiente de teste são de uma conta de
 * TESTE (com as da conta real, a compra do teste seria cobrada de verdade). Depois, como o e2e,
 * compila as rotas uma vez (tests/helpers/globalSetup.ts).
 */
export default async function sandboxSetup(): Promise<void> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()
  if (!token) {
    throw new Error(
      'Faltam as credenciais DE TESTE do Mercado Pago no arquivo de ambiente de teste.',
    )
  }
  await assertMercadoPagoTestAccount(token)
  await globalSetup()
}
