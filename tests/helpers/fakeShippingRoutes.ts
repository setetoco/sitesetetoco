/**
 * Respostas fixas do Melhor Envio e do ViaCEP falsos, por CEP de destino, nas formas que
 * src/lib/shipping/melhorEnvio.ts e viaCep.ts leem:
 * - `01310100` (São Paulo/SP): o PAC recusa o trecho (`error`), sobra só o SEDEX;
 * - `20040020` (Rio de Janeiro/RJ): PAC e SEDEX;
 * - `22041001` (Rio de Janeiro/RJ): PAC e SEDEX, e o ViaCEP traz também a rua e o bairro
 *   (os outros vêm só com a cidade, como o CEP geral de uma cidade);
 * - `20010000`: o ViaCEP diz `{ "erro": "true" }` (CEP que ele não conhece; o texto, como na
 *   resposta de verdade) e o Melhor Envio cota PAC e SEDEX: a Entrega abre sem a cidade, com a
 *   Cidade e a UF para digitar;
 * - `99999999`: o ViaCEP diz `{ "erro": "true" }` e o Melhor Envio recusa os dois. É um papel
 *   do servidor falso, não um retrato do serviço real (que pode cotar esse CEP): serve para a
 *   tela do "CEP não encontrado".
 * Outro CEP, origem fora do seed ou rota desconhecida: erro HTTP ("agora não").
 * Usadas pelo servidor falso do e2e (`fakeShipping.ts`, porta 3999) e, sem porta nem rede,
 * pelo `fetch` falso do `test:net` do Mercado Pago (`fakeShippingFetch`), que assim não
 * depende do sandbox do Melhor Envio (decisão do dono, 05/12/2026).
 */
// Só os dados do global "Frete" (não o seed inteiro, com Payload, fotos e catálogo).
import { shippingSettingsData } from '../../src/endpoints/seed/shippingSettings'

/** Linhas do `POST /api/v2/me/shipment/calculate` (`id` 1 = PAC, 2 = SEDEX). */
const pac = { id: 1, name: 'PAC', price: '24.90', delivery_range: { min: 4, max: 6 } }
const sedex = { id: 2, name: 'SEDEX', price: '39.90', delivery_range: { min: 1, max: 2 } }
const refused = (id: number, name: string) => ({
  id,
  name,
  error: 'Serviço indisponível para o trecho.',
})

const QUOTES: Record<string, unknown[]> = {
  '01310100': [refused(1, 'PAC'), sedex],
  '20040020': [pac, sedex],
  '22041001': [pac, sedex],
  '20010000': [pac, sedex],
  '99999999': [refused(1, 'PAC'), refused(2, 'SEDEX')],
}

const PLACES: Record<string, unknown> = {
  '01310100': { cep: '01310-100', localidade: 'São Paulo', uf: 'SP' },
  '20040020': { cep: '20040-020', localidade: 'Rio de Janeiro', uf: 'RJ' },
  '22041001': {
    cep: '22041-001',
    logradouro: 'Avenida Atlântica',
    bairro: 'Copacabana',
    localidade: 'Rio de Janeiro',
    uf: 'RJ',
  },
  '20010000': { erro: 'true' },
  '99999999': { erro: 'true' },
}

type FakeRequest = {
  method: string
  pathname: string
  authorization: string | null
  /** O corpo já lido como texto (vazio se não houver). */
  body: string
}
type FakeResponse = { status: number; body: unknown }

/** O CEP de um `{ postal_code }` do corpo da cotação. */
const postalCode = (side: unknown) => (side as { postal_code?: unknown } | undefined)?.postal_code

function parse(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
}

/** A resposta do Melhor Envio ou do ViaCEP falso para um pedido. */
export function fakeShippingAnswer(request: FakeRequest): FakeResponse {
  if (request.method === 'POST' && request.pathname === '/api/v2/me/shipment/calculate') {
    if (!request.authorization?.startsWith('Bearer ')) {
      return { status: 401, body: { message: 'Unauthenticated.' } }
    }
    const body = parse(request.body)
    const quote = QUOTES[String(postalCode(body?.to))]
    // A origem é a do global "Frete" do seed (tests/helpers/seedHomeCli.ts): prova que a rota a leu.
    if (postalCode(body?.from) !== shippingSettingsData.originCep || !quote) {
      return { status: 422, body: { message: 'Cotação fora do servidor falso.' } }
    }
    return { status: 200, body: quote }
  }
  const viaCep = /^\/viacep\/ws\/(\d{8})\/json\/$/.exec(request.pathname)
  if (request.method === 'GET' && viaCep) {
    const place = PLACES[viaCep[1]!]
    return place ? { status: 200, body: place } : { status: 400, body: { message: 'CEP fora.' } }
  }
  return { status: 404, body: { message: 'Rota fora do servidor falso.' } }
}

/** Endereço do Melhor Envio e do ViaCEP falsos para o `fakeShippingFetch` (nunca resolvido na rede). */
export const FAKE_SHIPPING_BASE = 'http://frete-falso.test'

/**
 * `fetch` que responde como o Melhor Envio e o ViaCEP falsos, sem rede, para os endereços de
 * `FAKE_SHIPPING_BASE`. Qualquer outro endereço lança: nada do frete sai para a rede de verdade.
 */
export const fakeShippingFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.origin !== FAKE_SHIPPING_BASE) {
    throw new Error(`Frete falso: endereço fora do servidor falso (${url.origin}).`)
  }
  const { status, body } = fakeShippingAnswer({
    method: request.method,
    pathname: url.pathname,
    authorization: request.headers.get('authorization'),
    body: await request.text(),
  })
  return Response.json(body, { status })
}
