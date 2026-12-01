import type { Page } from '@playwright/test'

import { brickMarkup } from './brickMarkup'
import { fakeScript } from './fakeTurnstile'

/**
 * O SDK JS v2 falso, na parte que a loja usa: `new MercadoPago(...)` e
 * `bricks().create('cardPayment', id, settings)`, que desenha a marcação do Brick real
 * (tests/helpers/brickMarkup.ts) com a largura mínima de 282 px do formulário dele, chama
 * `onReady` e devolve o `unmount`. "Pagar" chama o `onSubmit` com o `cardFormData` do real
 * (um token falso, nenhum número de cartão; o documento do titular é o do formulário, ou o
 * do `initialization`). `window.__fakeMercadoPago.bricks`: as opções de cada Brick, se ele
 * foi desmontado e como acabou cada Promise do `onSubmit` (`submits`).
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
          const record = { settings, unmounted: false, submits: [] }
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
            const form = event.currentTarget
            const payer = settings.initialization.payer || {}
            settings.callbacks
              .onSubmit({
                token: 'token-falso',
                issuer_id: '24',
                payment_method_id: 'master',
                transaction_amount: settings.initialization.amount,
                installments: 1,
                payer: {
                  email: payer.email,
                  identification: {
                    type: form.querySelector('select').value,
                    number:
                      form.querySelector('input[name="DOCUMENT"]').value ||
                      (payer.identification && payer.identification.number),
                  },
                },
              })
              .then(
                () => record.submits.push('resolveu'),
                () => record.submits.push('rejeitou'),
              )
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

/** A identificação do aparelho que o script de segurança falso cria. */
export const FAKE_DEVICE_ID = 'armor.aparelho-e2e'

/** O script de segurança falso: cria `MP_DEVICE_SESSION_ID`, como o real. */
const SECURITY_SCRIPT = `window.MP_DEVICE_SESSION_ID = ${JSON.stringify(FAKE_DEVICE_ID)}`

/**
 * Troca os scripts do Mercado Pago pelos falsos nesta página (`fakeScript`): o SDK e o
 * script de segurança (`www.mercadopago.com`). `served`: o que os dois responderam.
 */
export async function fakeMercadoPagoSdk(page: Page): Promise<{ served: string[] }> {
  const served: string[] = []
  await fakeScript(page, 'sdk.mercadopago.com', SCRIPT, served)
  await fakeScript(page, 'www.mercadopago.com', SECURITY_SCRIPT, served)
  return { served }
}
