import type { FieldHook, GlobalConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'
import { cepSchema } from '@/lib/brFields'
import {
  DEFAULT_HANDLING_DAYS,
  MAX_HANDLING_DAYS,
  SHIPPING_SERVICES,
} from '@/lib/shipping/services'

/** Tira a máscara (espaços, hífen, ponto) antes de validar; letra fica e é recusada. */
const stripCepMask: FieldHook = ({ value }) =>
  typeof value === 'string' ? value.replace(/[\s.-]/g, '') : value

/**
 * Ajustes do frete que o dono edita: CEP de origem dos pacotes, dias úteis para
 * postar e os serviços que entram na cotação. Só o admin lê (o CEP de origem não
 * vai ao navegador); a cotação lê no servidor com `getShippingSettings` a cada
 * pedido, então salvar não revalida página.
 */
export const Shipping: GlobalConfig = {
  slug: 'shipping',
  label: 'Frete',
  admin: { group: 'Catálogo' },
  access: { read: adminOnly, update: adminOnly },
  fields: [
    {
      name: 'originCep',
      type: 'text',
      label: 'CEP de origem',
      required: true,
      admin: { description: 'De onde os pacotes saem. Ex.: 09010-000.' },
      hooks: { beforeValidate: [stripCepMask] },
      validate: (value: unknown) => {
        const result = cepSchema.safeParse(value ?? '')
        return result.success || result.error.issues[0]!.message
      },
    },
    {
      name: 'handlingDays',
      type: 'number',
      label: 'Dias úteis para postar',
      required: true,
      min: 0,
      max: MAX_HANDLING_DAYS,
      defaultValue: DEFAULT_HANDLING_DAYS,
      admin: {
        description: `Somados ao prazo dos Correios na cotação do carrinho. De 0 a ${MAX_HANDLING_DAYS}.`,
      },
      // O `validate` próprio vale no lugar do padrão (`min`/`max` ficam para o campo do painel).
      validate: (value: unknown) => {
        if (!Number.isInteger(value) || (value as number) < 0) {
          return 'Informe um número inteiro de dias úteis (0 ou mais).'
        }
        return (
          (value as number) <= MAX_HANDLING_DAYS ||
          `Informe no máximo ${MAX_HANDLING_DAYS} dias úteis.`
        )
      },
    },
    {
      name: 'services',
      type: 'select',
      label: 'Serviços de entrega',
      hasMany: true,
      required: true,
      options: SHIPPING_SERVICES.map(({ key, carrier, name }) => ({
        value: key,
        label: `${carrier} ${name}`,
      })),
      defaultValue: SHIPPING_SERVICES.map(({ key }) => key),
      admin: { description: 'Os que o carrinho cota e mostra ao cliente.' },
    },
  ],
}
