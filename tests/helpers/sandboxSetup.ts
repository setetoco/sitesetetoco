import globalSetup from './globalSetup'
import { assertMercadoPagoTestAccount } from './mercadopagoTestAccount'
import { STORE_URL } from './storeUrl'

/**
 * As rotas que só o `test:sandbox` usa de verdade (no e2e, o `page.route` as responde ou nenhum
 * teste chega a elas): compiladas antes, para a 1ª compra não esperar a compilação do dev
 * além do prazo de 5 s das conferências. A resposta não importa (400, 404 ou o login).
 */
const SANDBOX_ROUTES: [method: 'GET' | 'POST', path: string][] = [
  ['POST', '/checkout/pix-aberto'],
  ['GET', `/checkout/estado?ref=${crypto.randomUUID()}`],
  ['GET', '/orders/AQUECIMENTO'],
]

/**
 * Começo da rodada do `test:sandbox` (`playwright.sandbox.config.ts`): antes de qualquer compra,
 * confere que as credenciais do Mercado Pago do arquivo de ambiente de teste são de uma conta de
 * TESTE (com as da conta real, a compra do teste seria cobrada de verdade). Depois, como o e2e,
 * compila as rotas uma vez (tests/helpers/globalSetup.ts), mais as da compra de verdade.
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
  for (const [method, path] of SANDBOX_ROUTES) {
    const response = await fetch(`${STORE_URL}${path}`, { method, redirect: 'manual' })
    await response.arrayBuffer()
  }
}
