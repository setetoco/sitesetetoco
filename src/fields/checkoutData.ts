import type { Field } from 'payload'

import { adminOnlyFieldAccess } from '@/access/adminOnlyFieldAccess'
import { BR_STATES } from '@/lib/brStates'
import { SHIPPING_SERVICES } from '@/lib/shipping/services'

/**
 * Endereço, frete e contato do checkout (formato em src/lib/checkout/contract.ts),
 * gravados na transação pelo initiatePayment e copiados para o pedido pelo
 * webhook (src/payments/mercadopago/settle.ts). Grupos próprios porque a
 * transação do plugin não tem endereço de entrega e o endereço do plugin não tem
 * número nem bairro; o `shippingAddress` do plugin no pedido fica sem uso.
 * Só leitura no painel: o que o cliente informou não se edita. O contato leva o
 * CPF do comprador (`payer.cpf`, para a nota fiscal e a etiqueta), que só o admin lê.
 */

export const deliveryFields: Field = {
  name: 'delivery',
  type: 'group',
  label: 'Entrega',
  admin: { readOnly: true },
  fields: [
    { name: 'postalCode', type: 'text', label: 'CEP' },
    { name: 'street', type: 'text', label: 'Rua' },
    { name: 'number', type: 'text', label: 'Número' },
    { name: 'complement', type: 'text', label: 'Complemento' },
    { name: 'district', type: 'text', label: 'Bairro' },
    { name: 'city', type: 'text', label: 'Cidade' },
    {
      name: 'state',
      type: 'select',
      label: 'Estado',
      options: BR_STATES.map((s) => ({ label: s.name, value: s.uf })),
    },
    { name: 'recipient', type: 'text', label: 'Destinatário' },
    { name: 'reference', type: 'text', label: 'Ponto de referência' },
  ],
}

export const shippingChargeFields: Field = {
  name: 'shipping',
  type: 'group',
  label: 'Frete',
  admin: { readOnly: true },
  fields: [
    {
      name: 'service',
      type: 'select',
      label: 'Serviço',
      options: SHIPPING_SERVICES.map((s) => ({ label: `${s.carrier} ${s.name}`, value: s.key })),
    },
    { name: 'cents', type: 'number', label: 'Valor (centavos)' },
    { name: 'minDays', type: 'number', label: 'Prazo mínimo (dias úteis)' },
    { name: 'maxDays', type: 'number', label: 'Prazo máximo (dias úteis)' },
  ],
}

export const contactFields: Field = {
  name: 'contact',
  type: 'group',
  label: 'Contato',
  admin: { readOnly: true },
  fields: [
    { name: 'name', type: 'text', label: 'Nome' },
    { name: 'phone', type: 'text', label: 'Celular' },
    // Só dígitos. O cliente dono do pedido lê o contato sem ele (API REST, GraphQL e
    // Local API com `overrideAccess: false`) e nunca o muda.
    {
      name: 'cpf',
      type: 'text',
      label: 'CPF',
      access: { read: adminOnlyFieldAccess, update: adminOnlyFieldAccess },
    },
  ],
}
