import { Logo } from '@/components/brand/Logo'
import { Icon } from '@/components/ui/icon'
import { brand } from '@/lib/brand'

import { CheckoutBackLink, CheckoutLogoLink } from './CheckoutBackLink'

/**
 * Cabeçalho mínimo do checkout (`.ck-header` de docs/prototypes/checkout-entrega.html):
 * logo (`CheckoutLogoLink`: na Confirmação, numa carga nova), "Pagamento seguro pelo
 * Mercado Pago" (no lugar do "Ambiente 100% seguro" do protótipo, promessa que a loja não
 * faz) e a saída (`CheckoutBackLink`:
 * "Voltar ao carrinho"; na Confirmação, "Continuar comprando").
 * Sem menu, busca nem mini-carrinho; não fica preso no topo. A linha dourada
 * embaixo é decorativa (`::after`), como no protótipo.
 */
export function CheckoutHeader() {
  return (
    <header className="superficie-escura relative border-b border-borda-sobre-inverso bg-superficie-inversa-elevada text-texto-inverso after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:bg-linear-to-r after:from-transparent after:via-borda-destaque after:to-transparent after:opacity-65">
      <div className="mx-auto flex h-16 max-w-estreito items-center justify-between gap-4 px-3.5 sm:px-5">
        <CheckoutLogoLink
          label={brand.name}
          className="flex min-h-11 shrink-0 items-center rounded-controle"
        >
          <Logo tone="inverse" tagline={false} className="w-27 sm:w-32" />
        </CheckoutLogoLink>

        <p className="flex items-center gap-2 text-xs">
          <Icon name="shieldCheck" className="shrink-0 text-destaque-texto-inverso" />
          <span className="max-sm:sr-only">Pagamento seguro pelo Mercado Pago</span>
        </p>

        <CheckoutBackLink />
      </div>
    </header>
  )
}
