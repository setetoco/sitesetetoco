// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, test } from 'vitest'

import { PAYMENT_DEADLINE_MS } from '@/lib/checkout/deadline'

/**
 * P-1140, P-2303: o tempo máximo de cada rota (`maxDuration`, que a hospedagem lê do build; o
 * `next start` o ignora). A `/api` (a rota que o Payload gera, refeita pela loja) roda o pagamento
 * e a fila: 300 s. As rotas do checkout e da conta falam com o Mercado Pago ou mandam e-mail
 * depois da resposta: 120 s, acima do prazo da tela do pagamento. Lê o código das rotas: valor
 * menor, ou rota nova sem o valor, reprova.
 */
const APP = 'src/app'

function routesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => path.basename(file) === 'route.ts')
    .map((file) => path.join(dir, file))
}

function maxDurationOf(file: string): number | null {
  const match = readFileSync(file, 'utf8').match(/^export const maxDuration = (\d[\d_]*)\b/m)
  return match ? Number(match[1]!.replaceAll('_', '')) : null
}

const API_ROUTE = path.join(APP, '(payload)/api/[...slug]/route.ts')
const LONG_ROUTES = [
  ...routesUnder(path.join(APP, '(app)/checkout')),
  ...routesUnder(path.join(APP, '(app)/conta')),
]

describe('tempo máximo das rotas', () => {
  test('a /api (pagamento e fila): 300 s', () => {
    expect(maxDurationOf(API_ROUTE)).toBeGreaterThanOrEqual(300)
  })

  test('as rotas do checkout e da conta existem e são as de hoje', () => {
    // Rota nova numa dessas pastas entra na conferência abaixo sem mexer aqui.
    expect(LONG_ROUTES.length).toBeGreaterThanOrEqual(11)
  })

  test.each(LONG_ROUTES)('%s: 120 s ou mais, acima do prazo da tela do pagamento', (file) => {
    const seconds = maxDurationOf(file)
    expect(seconds).toBeGreaterThanOrEqual(120)
    expect(seconds! * 1000).toBeGreaterThan(PAYMENT_DEADLINE_MS)
  })
})
