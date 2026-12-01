import type { Page } from '@playwright/test'

import { brickMarkup } from './brickMarkup'

/** De onde o Mercado Pago serve o SDK JS v2 (o script que a loja baixa). */
const MERCADOPAGO_SDK_HOST = 'sdk.mercadopago.com'

/**
 * O SDK JS v2 falso, na parte que a loja usa (`useMercadoPago`, `CardPanel`): `new
 * MercadoPago(chave, opções)` e `bricks().create('cardPayment', id, settings)`, que
 * desenha no lugar a marcação do Brick real (tests/helpers/brickMarkup.ts; os campos
 * seguros ficam vazios), com os alvos de 44 px que o Brick real ganha pela
 * `customization` e a largura mínima de 282 px do formulário dele, chama `onReady` e devolve o controle com `unmount`. "Pagar" chama o
 * `onSubmit` com um formulário de teste (nenhum dado de cartão). `fake` diz ao teste que
 * é este; `bricks` guarda o id, as opções e se cada Brick foi desmontado. A Tarefa 19
 * completa o envio (aprovado, recusado).
 */
const SCRIPT = `(() => {
  const markup = ${JSON.stringify(brickMarkup())}
  const bricks = []
  class MercadoPago {
    constructor(publicKey, options) {
      this.publicKey = publicKey
      this.options = options
    }
    bricks() {
      return {
        create: async (name, id, settings) => {
          const container = document.getElementById(id)
          if (name !== 'cardPayment' || !container) throw new Error('Brick falso: ' + name + ' em ' + id)
          const record = { id, settings, unmounted: false }
          bricks.push(record)
          container.innerHTML = markup
          const style = document.createElement('style')
          // Como o CSS do Brick real (fora de @layer): o formulário pede 282 px de largura, os
          // iframes auxiliares não ocupam lugar e os campos enchem a linha.
          style.textContent =
            '#' + id + ' :is(input, select, button) { min-height: 44px; min-width: 44px }' +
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
  window.__fakeMercadoPago = { fake: true, bricks }
})()`

/**
 * Troca o SDK do Mercado Pago pelo falso nesta página (spec do checkout, Escolhas 5: e2e
 * sem rede de terceiros): todo pedido ao host do SDK é respondido aqui, com o script
 * falso. `served` lista o que foi respondido.
 */
export async function fakeMercadoPagoSdk(page: Page): Promise<{ served: string[] }> {
  const served: string[] = []
  await page.route(`https://${MERCADOPAGO_SDK_HOST}/**`, (route) => {
    served.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: SCRIPT })
  })
  return { served }
}
