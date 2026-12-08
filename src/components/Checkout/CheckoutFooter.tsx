import { LegalLine } from '@/components/Footer/LegalLine'
import { getCachedGlobal } from '@/utilities/getGlobals'

/**
 * Formas de pagamento do checkout, em texto como o protótipo (sem Boleto: a
 * loja não vende por boleto). O símbolo do Pix (`PixMark`, desenho da Simple
 * Icons, CC0) fica só na escolha da forma do Pagamento (docs/04-frontend/design-system.md, Ícones 7).
 */
const PAYMENT_SEALS = ['Pix', 'Visa', 'Master', 'Elo'] as const

/**
 * Rodapé mínimo do checkout (`.ck-footer` de docs/prototypes/checkout-entrega.html):
 * a linha legal do global `footer` (a mesma do rodapé da loja) e os selos de pagamento.
 */
export async function CheckoutFooter() {
  const footer = await getCachedGlobal('footer', 1)()
  const isProduction = process.env.NODE_ENV === 'production'

  return (
    <footer className="mt-6 border-t border-borda-padrao text-xs text-texto-secundario">
      <div className="mx-auto flex max-w-estreito flex-wrap items-center justify-between gap-3 px-3.5 py-4.5 sm:px-5">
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
    </footer>
  )
}
