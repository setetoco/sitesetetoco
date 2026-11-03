import { Badge } from '@/components/store/Badge'
import { Field } from '@/components/store/Field'
import { ProductCard } from '@/components/store/ProductCard'
import { SectionTitle } from '@/components/store/SectionTitle'
import { SecurityNotice } from '@/components/store/SecurityNotice'
import { Button } from '@/components/ui/button'

import { BaseControlsDemo, ChipDemo, QuantityDemo, ToastDemo } from './Demos'
import { Section, Subsection } from './Section'

export function ComponentsSection() {
  return (
    <Section id="componentes" title="Componentes">
      <div className="grid gap-10 lg:grid-cols-2">
        <Subsection title="Botões">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="md">
              Adicionar ao carrinho
            </Button>
            <Button variant="secondary" size="md">
              Ver detalhes
            </Button>
            <Button variant="link" size="md">
              Continuar comprando
            </Button>
            <Button variant="primary" size="md" pending>
              Enviando
            </Button>
          </div>
        </Subsection>

        <Subsection title="Selos">
          <div className="flex flex-wrap gap-2">
            <Badge>Novo</Badge>
            <Badge tone="success">Em estoque</Badge>
            <Badge tone="error">Esgotado</Badge>
            <Badge tone="info">Sob encomenda</Badge>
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
        <SectionTitle eyebrow="Exemplo">Título de seção</SectionTitle>
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          <li>
            <ProductCard name="Produto de exemplo sem foto" href="/shop" cents={1290} />
          </li>
          <li>
            <ProductCard
              name="Produto de exemplo com selo"
              href="/shop"
              cents={4590}
              badge={{ label: 'Em estoque', tone: 'success' }}
            />
          </li>
        </ul>
      </div>
    </Section>
  )
}
