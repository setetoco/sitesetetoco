import type { Field, FieldAccess } from 'payload'

/** Só o servidor grava e lê (`payload.db`, que passa por cima do acesso): fora da API e do painel. */
export const serverOnly: { create: FieldAccess; read: FieldAccess; update: FieldAccess } = {
  create: () => false,
  read: () => false,
  update: () => false,
}

/**
 * A marca de "pagamento em andamento" do carrinho (G10a-2, decisão do dono de 07/12/2026):
 * o código do clique do pedido de pagamento em curso e até quando ela vale. Gravada no começo
 * do `initiate` e apagada no fim dele (`src/payments/mercadopago/inFlight.ts`); o "Conferir"
 * da tela a lê (`/checkout/tentativa`).
 */
export const checkoutInFlightField: Field = {
  name: 'checkoutInFlight',
  type: 'group',
  admin: { hidden: true },
  fields: [
    { name: 'click', type: 'text', access: serverOnly },
    { name: 'until', type: 'date', access: serverOnly },
  ],
}

/** O código do clique que criou a tentativa: o "Conferir" a acha por ele. */
export const checkoutClickField: Field = {
  name: 'checkoutClick',
  type: 'text',
  index: true,
  admin: { hidden: true },
  access: serverOnly,
}
