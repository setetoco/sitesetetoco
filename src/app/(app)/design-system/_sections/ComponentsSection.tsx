import Link from 'next/link'

import { type ExampleCard, ExampleProductCard } from '@/blocks/home/ExampleProductCard'
import { Badge } from '@/components/store/Badge'
import { EmptyState } from '@/components/store/EmptyState'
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
  QuantityStepperDemo,
  ToastDemo,
} from './Demos'
import { Section, Subsection } from './Section'

/**
 * O card do protótipo (`.p-card` de categoria.html) com o que um produto real
 * ainda não tem: nota, "de/por" e "Restam 3 unidades". Fictício, então nunca
 * num card real (seria número inventado sobre produto de verdade): só aqui,
 * com o selo, como referência visual.
 */
const PROTOTYPE_CARD: ExampleCard = {
  name: 'Guia de Xangô em cristal',
  category: 'Guias',
  cents: 13790,
  oldCents: 16548,
  rating: 4.9,
  reviews: 66,
  stockNote: 'Restam 3 unidades',
}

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

      <div className="flex flex-col gap-4">
        <h3 className="text-base font-semiforte text-texto-primario">
          Card de exemplo do protótipo
        </h3>
        <p className="max-w-prose text-sm text-texto-secundario">
          Nota, preço antigo e &quot;restam 3&quot; do protótipo dependem de dados que ainda não
          existem (avaliações, promoção e estoque baixo). Até lá, aparecem só neste card de exemplo,
          nunca num card de produto real.
        </p>
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
          <li>
            <ExampleProductCard card={PROTOTYPE_CARD} />
          </li>
        </ul>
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
            <Badge>Parafina</Badge>
            <Badge tone="success">Disponível</Badge>
            <Badge tone="warning">Sob encomenda</Badge>
            <Badge tone="error">Esgotado</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone="success" size="lg">
              Disponível
            </Badge>
            <Badge tone="warning" size="lg">
              Sob encomenda
            </Badge>
          </div>
          <p className="text-xs text-texto-secundario">
            Em cima, o tamanho <code className="font-codigo">md</code> (card); embaixo, o{' '}
            <code className="font-codigo">lg</code> (página de produto).
          </p>
        </Subsection>

        <Subsection title="Quantidade só com botões (carrinho)">
          <QuantityStepperDemo />
          <p className="text-xs text-texto-secundario">
            Sem campo para digitar: o carrinho só soma ou tira 1. O número novo é anunciado ao
            leitor de tela.
          </p>
        </Subsection>

        <Subsection title="Chips de filtro">
          <ChipDemo />
        </Subsection>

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
