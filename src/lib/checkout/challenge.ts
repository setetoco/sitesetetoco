/**
 * O desafio do 3DS (D-0039; doc "3DS 2.0" da API de Orders do Mercado Pago): a página em que o
 * banco pede à cliente a confirmação da compra. Só regra, sem nada de servidor: a tradução da
 * order (`fromOrder`) e a tela do Cartão conferem a URL igual.
 */

/** O prazo do desafio, contado da criação da order: depois dele o banco recusa a compra. */
export const CHALLENGE_MINUTES = 40

/**
 * O domínio do Mercado Pago do Brasil, o `.com` e o argentino (a URL de teste da documentação é
 * dele): os mesmos da CSP antes do `frame-src https:`. Outro país não serve a esta loja.
 */
const MERCADO_PAGO_HOST = /^(?:[a-z0-9-]+\.)*mercadopago\.com(?:\.br|\.ar)?$/

/**
 * A URL do desafio, se for uma página https do Mercado Pago, sem usuário nem porta. Ela vira o
 * `src` de um iframe na tela: outra coisa (outro site, `javascript:`) nunca chega lá.
 */
export function challengeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === '') return undefined
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined
  return MERCADO_PAGO_HOST.test(url.hostname) ? value : undefined
}
