import { PhoneText } from '@/components/Footer/LegalLine'
import { envOf, isVisible } from '@/lib/example'
import { getCachedGlobal } from '@/lib/globals'

import { ORDERS_COPY } from './copy'

const COPY = ORDERS_COPY.withdraw

const filled = (value: string | null | undefined) => value?.trim() || null

/**
 * O contato da loja no pedido que não se desiste pela loja (estorno parcial, contestação, em
 * análise: decisão 1): o e-mail e o telefone da linha legal do rodapé (global `footer`), com a mesma regra
 * do exemplo (somem em produção). Sem eles, aponta o rodapé.
 */
export async function OrderContact() {
  const { legal } = await getCachedGlobal('footer', 1)()
  const shown = isVisible(legal?.isExample, envOf(process.env.NODE_ENV === 'production'))
  const email = shown ? filled(legal?.email) : null
  const phone = shown ? filled(legal?.phone) : null
  if (!email && !phone) return <p className="text-sm text-texto-secundario">{COPY.contactFooter}</p>
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="text-texto-secundario">{COPY.contact}</p>
      <ul className="flex flex-col">
        {email ? (
          <li>
            <a
              href={`mailto:${email}`}
              className="inline-flex min-h-11 max-w-full items-center font-semiforte text-acao-primaria underline underline-offset-4 wrap-anywhere hover:text-acao-primaria-hover"
            >
              {email}
            </a>
          </li>
        ) : null}
        {phone ? (
          <li className="text-texto-primario">
            <PhoneText phone={phone} />
          </li>
        ) : null}
      </ul>
    </div>
  )
}
