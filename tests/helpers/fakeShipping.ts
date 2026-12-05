/**
 * Servidor falso do Melhor Envio e do ViaCEP para o e2e do frete (sem rede, sem
 * instável): o `webServer` do Playwright o sobe na porta 3999 e aponta o `pnpm dev`
 * para ele (`MELHOR_ENVIO_BASE_URL`, `VIACEP_BASE_URL`; src/lib/shipping/env.ts).
 * As respostas fixas por CEP de destino estão em `fakeShippingRoutes.ts`.
 * Uso: `pnpm exec tsx tests/helpers/fakeShipping.ts`.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

import { fakeShippingAnswer } from './fakeShippingRoutes'

const FAKE_SHIPPING_PORT = 3999

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body))
}

async function readText(request: IncomingMessage): Promise<string> {
  let text = ''
  for await (const chunk of request) text += chunk
  return text
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${FAKE_SHIPPING_PORT}`)
  readText(request)
    .then((body) => {
      const answer = fakeShippingAnswer({
        method: request.method ?? 'GET',
        pathname: url.pathname,
        authorization: request.headers.authorization ?? null,
        body,
      })
      send(response, answer.status, answer.body)
    })
    // Corpo abortado no meio (quem chamou desistiu da cotação): 500, e o servidor segue de pé.
    .catch(() => send(response, 500, { message: 'Falha no servidor falso.' }))
})

server.listen(FAKE_SHIPPING_PORT, () => {
  console.log(`Servidor falso do frete em http://localhost:${FAKE_SHIPPING_PORT}`)
})
