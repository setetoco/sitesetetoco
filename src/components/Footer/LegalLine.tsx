import { ExampleSeal } from '@/components/store/ExampleSeal'
import { brand } from '@/lib/brand'
import { envOf, isVisible } from '@/lib/example'
import { LOCALE, TIME_ZONE } from '@/lib/locale'
import type { Footer } from '@/payload-types'
import { cn } from '@/utilities/cn'

type Props = {
  legal: Footer['legal']
  isProduction: boolean
  /** Selo "EXEMPLO" no fluxo do texto, com o fundo da superfície do rodapé (escura na loja, clara no checkout). */
  sealClassName: string
  className?: string
}

/** O ano do © é o de São Paulo (na virada, o servidor em UTC já estaria no ano seguinte). */
const yearFormat = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, year: 'numeric' })

/**
 * O telefone em pedaços que não quebram por dentro: "(11) 3000-0000" numa linha só (o DDD
 * não fica sozinho no fim da linha); com 2 números ("… / …", "… ou …"), a quebra cai entre
 * eles, e 320 px não rola de lado.
 */
export function PhoneText({ phone }: { phone: string }) {
  return phone.split(/(\s*(?:[/,;]|\bou\b)\s*)/).map((part, index) =>
    index % 2 === 1 || part === '' ? (
      part
    ) : (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ),
  )
}

/** Texto preenchido (sem só espaços), ou `null`. */
const filled = (value: string | null | undefined) => value?.trim() || null

/**
 * Linha legal do global `footer`, a mesma no rodapé da loja e no do checkout (Decreto
 * 7.962/2013, art. 2º: nome empresarial, CNPJ, endereço e contato à vista): "© {ano} {loja}",
 * a razão social e o CNPJ; abaixo, o endereço, o e-mail e o telefone; e o "Feito com…". Os dados
 * da empresa de exemplo somem em produção.
 */
export function LegalLine({ legal, isProduction, sealClassName, className }: Props) {
  const shown = isVisible(legal?.isExample, envOf(isProduction))
  const company = shown ? filled(legal?.companyName) : null
  const cnpj = shown ? filled(legal?.cnpj) : null
  const address = shown ? filled(legal?.address) : null
  const email = shown ? filled(legal?.email) : null
  const phone = shown ? filled(legal?.phone) : null
  const anyCompanyData = [company, cnpj, address, email, phone].some(Boolean)
  const year = yearFormat.format(new Date())

  return (
    <div data-slot="legal-line" className={cn('flex flex-wrap gap-3', className)}>
      <p className="flex flex-wrap items-center gap-2">
        <span>
          © {year} {brand.name}
          {company ? ` · ${company}` : null}
          {cnpj ? ` · CNPJ ${cnpj}` : null}
        </span>
        <ExampleSeal show={anyCompanyData && legal?.isExample === true} className={sealClassName} />
      </p>
      {address || email || phone ? (
        <p data-slot="legal-contact" className="basis-full">
          {[
            address ? <span key="address">{address}</span> : null,
            // Alvo de toque de 44 px (WCAG 2.5.8, regra da loja); o e-mail longo quebra
            // em qualquer ponto em 320 px, sem rolagem lateral.
            email ? (
              <a
                key="email"
                href={`mailto:${email}`}
                className="inline-flex min-h-11 max-w-full items-center underline underline-offset-2 wrap-anywhere"
              >
                {email}
              </a>
            ) : null,
            phone ? (
              <span key="phone">
                <PhoneText phone={phone} />
              </span>
            ) : null,
          ]
            .filter(Boolean)
            .flatMap((part, index) => (index === 0 ? [part] : [' · ', part]))}
        </p>
      ) : null}
      {legal?.madeWith ? <p>{legal.madeWith}</p> : null}
    </div>
  )
}
