/**
 * Trava do `test:net` e do `test:sandbox` do Mercado Pago: só roda numa conta de TESTE. Na API de Orders a chave
 * de teste e a de produção têm o mesmo prefixo (`APP_USR-`), então o prefixo não diz mais
 * qual é; a conta de teste traz a marca `test_user` em `GET /users/me` (medido em
 * 05/12/2026). Com as credenciais da conta real por engano, o teste criaria orders reais.
 * Lança antes de qualquer order; nunca mostra a chave nem dado da conta.
 */
export async function assertMercadoPagoTestAccount(accessToken: string): Promise<void> {
  const response = await fetch('https://api.mercadopago.com/users/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    throw new Error(`Não deu para conferir a conta do Mercado Pago (HTTP ${response.status}).`)
  }
  const { tags } = (await response.json()) as { tags?: unknown }
  if (!Array.isArray(tags) || !tags.includes('test_user')) {
    throw new Error(
      'As credenciais do Mercado Pago do .env.test não são de uma conta de teste (falta a marca "test_user"): o test:net e o test:sandbox criariam orders reais.',
    )
  }
}
