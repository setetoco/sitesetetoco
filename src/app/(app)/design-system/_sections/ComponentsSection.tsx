import Link from 'next/link'

import { Badge } from '@/components/store/Badge'
import { EmptyState } from '@/components/store/EmptyState'
import { Field } from '@/components/store/Field'
import { Price } from '@/components/store/Price'
import { SectionTitle } from '@/components/store/SectionTitle'
import { SecurityNotice } from '@/components/store/SecurityNotice'
import { ProductGridSkeleton } from '@/components/store/Skeleton'
import { Button } from '@/components/ui/button'

import {
  BaseControlsDemo,
  BrFieldsDemo,
  ChipDemo,
  ProductCardsDemo,
  QuantityDemo,
  ToastDemo,
} from './Demos'
import { Section, Subsection } from './Section'

export function ComponentsSection() {
  return (
    <Section id="componentes" title="Componentes">
      <div className="flex flex-col gap-4">
        <SectionTitle eyebrow="Vitrine">Card de produto</SectionTitle>
        <p className="max-w-prose text-sm text-texto-secundario">
          Card inteiro clicável. O botão é marrom: numa grade haveria vários, e dourado é 1 por
          tela. Estados: com selo, foto que falha, sob encomenda e esgotado.
        </p>
        <ProductCardsDemo />
      </div>

      <div className="grid gap-10 lg:grid-cols-2">
        <Subsection title="Preço">
          <div className="flex flex-col gap-1">
            <Price cents={8990} className="text-2xl font-forte text-texto-primario" />
            <Price cents={8990} variant="pix" className="text-sm text-texto-primario" />
            <Price cents={8990} variant="installments" className="text-sm text-texto-secundario" />
          </div>
          <p className="text-xs text-texto-secundario">
            Pix e parcelas vêm de <code className="font-codigo">src/lib/payment.ts</code>, a mesma
            regra do checkout.
          </p>
        </Subsection>

        <Subsection title="Selos">
          <div className="flex flex-wrap gap-2">
            <Badge>Novo</Badge>
            <Badge tone="success">Disponível</Badge>
            <Badge tone="warning">Sob encomenda</Badge>
            <Badge tone="error">Esgotado</Badge>
          </div>
        </Subsection>

        <Subsection title="Chips de filtro">
          <ChipDemo />
        </Subsection>

        <Subsection title="Seletor de quantidade">
          <QuantityDemo />
        </Subsection>

        <form className="flex flex-col gap-4" noValidate>
          <h3 className="text-base font-semiforte text-texto-primario">Campos</h3>
          <Field
            id="ds-email"
            label="E-mail"
            type="email"
            autoComplete="email"
            hint="Para enviar a confirmação do pedido."
          />
          <Field
            id="ds-cep"
            label="CEP"
            inputMode="numeric"
            autoComplete="postal-code"
            defaultValue="0100"
            error="Informe um CEP válido (8 números)."
          />
        </form>

        <Subsection title="Campos brasileiros (com máscara)">
          <BrFieldsDemo />
        </Subsection>

        <Subsection title="Controles base (shadcn)">
          <BaseControlsDemo />
        </Subsection>

        <Subsection title="Avisos (toast)">
          <ToastDemo />
        </Subsection>

        <Subsection title="Aviso de segurança">
          <SecurityNotice>
            Texto de exemplo. O texto real vem do cadastro de cada produto.
          </SecurityNotice>
        </Subsection>
      </div>

      <div className="flex flex-col gap-4">
        <h3 className="text-base font-semiforte text-texto-primario">Carregando e vazio</h3>
        <ProductGridSkeleton count={4} label="Carregando produtos…" />
        <EmptyState
          as="h3"
          title="Nenhum produto nesta categoria ainda"
          action={
            <Button asChild variant="primary" size="md">
              <Link href="/shop">Ver todos os produtos</Link>
            </Button>
          }
        >
          Estamos cadastrando os produtos desta categoria. Enquanto isso, veja o restante da loja.
        </EmptyState>
      </div>
    </Section>
  )
}
