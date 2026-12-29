import { z } from 'zod'

import type { QuoteBody, ShippingOption } from '@/lib/shipping/contract'
import { SHIPPING_SERVICES } from '@/lib/shipping/services'

/**
 * A resposta 200 da rota de cotação lida no navegador. É dado de fora: a aba aberta durante uma
 * atualização da loja pode receber um formato que esta tela não conhece. Sem dependência de
 * servidor: a tela importa.
 */

const days = z.number().int().nonnegative()
const optionSchema = z
  .object({
    servico: z.string(),
    // Frete zero não existe na loja (D-0066): a opção sem preço sai.
    precoCentavos: z.number().int().positive(),
    prazoMin: days,
    prazoMax: days,
    chegaAte: z.iso.date(),
  })
  .refine((option) => option.prazoMin <= option.prazoMax)

const placeSchema = z.object({ cidade: z.string().min(1), uf: z.string().min(1) })
const optionalText = z.string().min(1)

/** A opção conferida, com a transportadora e o nome que a loja conhece para o serviço. */
function parseOption(value: unknown): ShippingOption | null {
  const parsed = optionSchema.safeParse(value)
  if (!parsed.success) return null
  const known = SHIPPING_SERVICES.find(({ key }) => key === parsed.data.servico)
  if (!known) return null
  const { precoCentavos, prazoMin, prazoMax, chegaAte } = parsed.data
  return {
    servico: known.key,
    transportadora: known.carrier,
    nome: known.name,
    precoCentavos,
    prazoMin,
    prazoMax,
    chegaAte,
  }
}

function parsePlace(value: unknown): QuoteBody['local'] {
  const parsed = placeSchema.safeParse(value)
  if (!parsed.success) return null
  const { rua, bairro } = value as { rua?: unknown; bairro?: unknown }
  const street = optionalText.safeParse(rua)
  const district = optionalText.safeParse(bairro)
  return {
    cidade: parsed.data.cidade,
    uf: parsed.data.uf,
    ...(street.success ? { rua: street.data } : {}),
    ...(district.success ? { bairro: district.data } : {}),
  }
}

/**
 * A resposta conferida campo a campo, ou `null` ("não sei": quem chama mostra "agora não").
 * - A opção torta ou de serviço que a tela não conhece sai, e as outras ficam; o serviço
 *   repetido fica com a 1ª.
 * - Vieram opções e nenhuma serve: `null`, nunca a lista vazia, que quer dizer "não entregamos".
 * - A cidade torta: segue sem ela (`local: null`), como quando o ViaCEP não respondeu.
 */
export function parseQuoteBody(value: unknown): QuoteBody | null {
  if (typeof value !== 'object' || value === null) return null
  const { local, diasPostagem, opcoes } = value as Record<string, unknown>
  const handling = days.safeParse(diasPostagem)
  if (!handling.success || !Array.isArray(opcoes)) return null
  const options: ShippingOption[] = []
  for (const raw of opcoes) {
    const option = parseOption(raw)
    if (option && !options.some(({ servico }) => servico === option.servico)) options.push(option)
  }
  if (opcoes.length > 0 && options.length === 0) return null
  return { local: parsePlace(local), diasPostagem: handling.data, opcoes: options }
}
