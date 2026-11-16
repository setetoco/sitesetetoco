/**
 * Servidor falso do Melhor Envio e do ViaCEP para o e2e do frete (sem rede, sem
 * instável): o `webServer` do Playwright o sobe na porta 3999 e aponta o `pnpm dev`
 * para ele (`MELHOR_ENVIO_BASE_URL`, `VIACEP_BASE_URL`; src/lib/shipping/env.ts).
 * Respostas fixas por CEP de destino, nas formas que src/lib/shipping/melhorEnvio.ts
 * e viaCep.ts leem:
 * - `01310100` (São Paulo/SP): o PAC recusa o trecho (`error`), sobra só o SEDEX;
 * - `20040020` (Rio de Janeiro/RJ): PAC e SEDEX;
 * - `99999999`: o ViaCEP diz `{ erro: true }` e o Melhor Envio recusa os dois.
 * Outro CEP, origem fora do seed ou rota desconhecida: erro HTTP ("agora não").
 * Uso: `pnpm exec tsx tests/helpers/fakeShipping.ts`.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

import { shippingSettingsData } from '../../src/endpoints/seed'

const FAKE_SHIPPING_PORT = 3999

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
  '99999999': [refused(1, 'PAC'), refused(2, 'SEDEX')],
}

const PLACES: Record<string, unknown> = {
  '01310100': { cep: '01310-100', localidade: 'São Paulo', uf: 'SP' },
  '20040020': { cep: '20040-020', localidade: 'Rio de Janeiro', uf: 'RJ' },
  '99999999': { erro: true },
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body))
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown> | null> {
  let text = ''
  for await (const chunk of request) text += chunk
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
}

/** O CEP de um `{ postal_code }` do corpo da cotação. */
const postalCode = (side: unknown) => (side as { postal_code?: unknown } | undefined)?.postal_code

async function calculate(request: IncomingMessage, response: ServerResponse) {
  if (!request.headers.authorization?.startsWith('Bearer ')) {
    return send(response, 401, { message: 'Unauthenticated.' })
  }
  const body = await readJson(request)
  const quote = QUOTES[String(postalCode(body?.to))]
  // A origem é a do global "Frete" do seed (tests/helpers/seedHomeCli.ts): prova que a rota a leu.
  if (postalCode(body?.from) !== shippingSettingsData.originCep || !quote) {
    return send(response, 422, { message: 'Cotação fora do servidor falso.' })
  }
  send(response, 200, quote)
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${FAKE_SHIPPING_PORT}`)
  if (request.method === 'POST' && url.pathname === '/api/v2/me/shipment/calculate') {
    // Corpo abortado no meio (quem chamou desistiu da cotação): 500, e o servidor segue de pé.
    calculate(request, response).catch(() =>
      send(response, 500, { message: 'Falha no servidor falso.' }),
    )
    return
  }
  const viaCep = /^\/viacep\/ws\/(\d{8})\/json\/$/.exec(url.pathname)
  if (request.method === 'GET' && viaCep) {
    const place = PLACES[viaCep[1]!]
    return place ? send(response, 200, place) : send(response, 400, { message: 'CEP fora.' })
  }
  send(response, 404, { message: 'Rota fora do servidor falso.' })
})

server.listen(FAKE_SHIPPING_PORT, () => {
  console.log(`Servidor falso do frete em http://localhost:${FAKE_SHIPPING_PORT}`)
})
