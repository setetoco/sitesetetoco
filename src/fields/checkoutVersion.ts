import type { Field } from 'payload'

import { serverOnly } from './checkoutInFlight'

/**
 * A versão do carrinho (decisão do dono, 07/12/2026): sobe em todo pagamento normal que vira
 * pedido (`settle.ts`, na mesma transação). Nula = 0 (carrinho de antes da regra).
 */
export const checkoutVersionField: Field = {
  name: 'checkoutVersion',
  type: 'number',
  admin: { hidden: true },
  access: serverOnly,
}

/**
 * A versão do carrinho em que a tentativa nasceu. Nula = 0 (tentativa de antes da regra). Um
 * pagamento aprovado na versão de agora não passou pela liquidação: a tentativa nova é
 * recusada como "já comprado" (`initiatePayment.ts`).
 */
export const cartVersionField: Field = {
  name: 'cartVersion',
  type: 'number',
  admin: { hidden: true },
  access: serverOnly,
}

/** A versão gravada, com o nulo (antes da regra) como 0, nos dois lados. */
export const versionOf = (value: number | null | undefined): number => value ?? 0
