import type { Field } from 'payload'

/**
 * O código do clique que criou a tentativa (`crypto.randomUUID` da tela): o "Conferir" a acha
 * por ele (`/checkout/tentativa`). Só o servidor grava e lê (`payload.db`, que passa por cima
 * do acesso): fora da API e do painel.
 */
export const checkoutClickField: Field = {
  name: 'checkoutClick',
  type: 'text',
  index: true,
  admin: { hidden: true },
  access: { create: () => false, read: () => false, update: () => false },
}
