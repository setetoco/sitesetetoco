import { LegalLine } from '@/components/Footer/LegalLine'
import { CMSLink, linkHref } from '@/components/Link'
import { getCachedGlobal } from '@/lib/globals'

import { ConfirmationFreshLinks } from './ConfirmationFreshLinks'

/**
 * Formas de pagamento do checkout, em texto como o protótipo (sem Boleto: a
 * loja não vende por boleto). O símbolo do Pix (`PixMark`, desenho da Simple
 * Icons, CC0) fica só na escolha da forma do Pagamento (docs/04-frontend/design-system.md, Ícones 7).
 */
const PAYMENT_SEALS = ['Pix', 'Visa', 'Master', 'Elo'] as const

/**
 * O direito de arrependimento (P-1146): o prazo e o que volta (CDC, art. 49: 7 dias do
 * recebimento; tudo o que foi pago, a qualquer título, o frete também), o meio de pedir (Decreto
 * 7.962/2013, art. 5º: pela própria loja, no pedido em Meus pedidos, P-1185; ou o e-mail e o
 * telefone da linha legal, logo abaixo) e como o dinheiro volta (o Mercado Pago devolve pelo mesmo
 * meio, no cartão e no Pix). A devolução sem custo para a cliente é da lei (a loja paga o envio
 * de volta; Idec). Texto do dono (lote da parte 4, D-0054), com a menção a Meus pedidos do lote
 * da parte 5 (D-0056).
 */
export const WITHDRAWAL_NOTICE =
  'Você pode desistir da compra em até 7 dias depois de receber o pedido, sem custo de devolução. Para isso, use o “Desistir da compra” do pedido, em Meus pedidos, ou fale com a gente pelo e-mail ou telefone abaixo. Devolvemos todo o valor pago, com o frete, pelo mesmo meio de pagamento: no cartão, como estorno na fatura; no Pix, na conta que pagou.'

/**
 * Rodapé mínimo do checkout (`.ck-footer` de docs/prototypes/checkout-entrega.html): a linha
 * legal do global `footer` (a mesma do rodapé da loja, com os dados da empresa), os links das
 * políticas do painel (na Confirmação, numa carga nova: `ConfirmationFreshLinks`), como desistir
 * da compra e os selos de pagamento.
 */
export async function CheckoutFooter() {
  const footer = await getCachedGlobal('footer', 1)()
  const isProduction = process.env.NODE_ENV === 'production'
  // Página sem slug (despublicada ou apagada) não vira link vazio.
  const policies = (footer.legal?.policies ?? []).filter(({ link }) => linkHref(link) !== null)

  return (
    <footer className="mt-6 border-t border-borda-padrao text-xs text-texto-secundario">
      <div className="mx-auto grid max-w-estreito gap-3 px-3.5 py-4.5 sm:px-5">
        {policies.length > 0 ? (
          <nav aria-label="Políticas da loja">
            <ConfirmationFreshLinks>
              <ul className="flex flex-wrap gap-x-4">
                {policies.map(({ id, link }, index) => (
                  <li key={id ?? index}>
                    <CMSLink
                      {...link}
                      className="inline-flex min-h-11 items-center text-texto-padrao underline underline-offset-2"
                    />
                  </li>
                ))}
              </ul>
            </ConfirmationFreshLinks>
          </nav>
        ) : null}
        <p className="text-pretty">{WITHDRAWAL_NOTICE}</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <LegalLine
            legal={footer.legal}
            isProduction={isProduction}
            sealClassName="static shrink-0"
            className="gap-y-1"
          />
          <ul aria-label="Formas de pagamento aceitas" className="flex flex-wrap gap-1.5">
            {PAYMENT_SEALS.map((label) => (
              <li
                key={label}
                className="rounded-miudo border border-borda-padrao px-2 py-0.5 font-semiforte leading-compacta"
              >
                {label}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  )
}
