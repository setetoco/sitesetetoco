import type { Page } from '@playwright/test'

import { brickMarkup } from './brickMarkup'
import { fakeScript } from './fakeTurnstile'

/**
 * O SDK JS v2 falso, na parte que a loja usa: `new MercadoPago(...)` e
 * `bricks().create('cardPayment', id, settings)`, que desenha a marcação do Brick real
 * (tests/helpers/brickMarkup.ts) com a largura mínima de 282 px do formulário dele, chama
 * `onReady` e devolve o `unmount`. "Pagar" chama o `onSubmit` (nenhum dado de cartão).
 * `window.__fakeMercadoPago.bricks`: as opções de cada Brick e se ele foi desmontado.
 */
const SCRIPT = `(() => {
  const markup = ${JSON.stringify(brickMarkup())}
  const bricks = []
  class MercadoPago {
    bricks() {
      return {
        create: async (name, id, settings) => {
          const container = document.getElementById(id)
          if (name !== 'cardPayment' || !container) throw new Error('Brick falso: ' + name + ' em ' + id)
          const record = { settings, unmounted: false }
          bricks.push(record)
          container.innerHTML = markup
          const style = document.createElement('style')
          // Como o CSS do Brick real (fora de @layer): o formulário pede 282 px de largura, os
          // iframes auxiliares não ocupam lugar e os campos enchem a linha.
          style.textContent =
            '#' + id + ' form { min-width: 282px }' +
            '#' + id + ' iframe[aria-hidden="true"] { position: absolute; width: 0; height: 0; border: 0 }' +
            '#' + id + ' input { box-sizing: border-box; width: 100% }'
          container.prepend(style)
          container.querySelector('form').addEventListener('submit', (event) => {
            event.preventDefault()
            settings.callbacks.onSubmit({ token: 'token-falso', installments: 1 }).catch(() => undefined)
          })
          setTimeout(() => settings.callbacks.onReady(), 0)
          return {
            unmount() {
              record.unmounted = true
              container.innerHTML = ''
            },
          }
        },
      }
    }
  }
  window.MercadoPago = MercadoPago
  window.__fakeMercadoPago = { bricks }
})()`

/** Troca o SDK do Mercado Pago pelo falso nesta página (`fakeScript`). */
export function fakeMercadoPagoSdk(page: Page): Promise<{ served: string[] }> {
  return fakeScript(page, 'sdk.mercadopago.com', SCRIPT)
}
