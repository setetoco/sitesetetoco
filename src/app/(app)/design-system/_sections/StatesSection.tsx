import React from 'react'

import { Chip } from '@/components/store/Chip'
import { Field } from '@/components/store/Field'
import { StoreImage } from '@/components/store/StoreImage'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'

import { QuantityBusyDemo, QuantityDemo, QuantitySoldOutDemo } from './Demos'
import { Section } from './Section'

type State = { label: string; node: React.ReactNode }

function CheckboxState({
  id,
  label,
  ...props
}: { id: string; label: string } & React.ComponentProps<typeof Checkbox>) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <Checkbox id={id} {...props} />
      <Label htmlFor={id} className="font-texto text-sm text-texto-primario">
        {label}
      </Label>
    </div>
  )
}

/**
 * Só estados que existem como prop do componente (selecionado, carregando,
 * indisponível, erro). Hover e foco não viram prop de vitrine: o e2e cobre.
 */
const ROWS: { component: string; states: State[] }[] = [
  {
    component: 'Botão',
    states: [
      {
        label: 'Padrão',
        node: (
          <Button variant="primary" size="md">
            Salvar endereço
          </Button>
        ),
      },
      {
        label: 'Carregando',
        node: (
          <Button variant="primary" size="md" pending>
            Salvar endereço
          </Button>
        ),
      },
      {
        label: 'Indisponível',
        node: (
          <Button variant="primary" size="md" disabled>
            Esgotado
          </Button>
        ),
      },
    ],
  },
  {
    component: 'Chip',
    states: [
      { label: 'Padrão', node: <Chip>Até R$ 50</Chip> },
      { label: 'Selecionado', node: <Chip selected>R$ 50 a R$ 100</Chip> },
    ],
  },
  {
    component: 'Campo',
    states: [
      {
        label: 'Padrão',
        node: (
          <Field
            id="ds-email"
            className="w-72 max-w-full"
            label="E-mail"
            type="email"
            autoComplete="email"
            hint="Para enviar a confirmação do pedido."
          />
        ),
      },
      {
        label: 'Erro',
        node: (
          <Field
            id="ds-cep"
            className="w-72 max-w-full"
            label="CEP"
            inputMode="numeric"
            autoComplete="postal-code"
            defaultValue="0100"
            error="Informe um CEP válido (8 números)."
          />
        ),
      },
    ],
  },
  {
    component: 'Quantidade',
    states: [
      { label: 'Padrão', node: <QuantityDemo /> },
      { label: 'Carregando', node: <QuantityBusyDemo /> },
      { label: 'Indisponível', node: <QuantitySoldOutDemo /> },
    ],
  },
  {
    component: 'Caixa de seleção',
    states: [
      { label: 'Padrão', node: <CheckboxState id="ds-embrulho" label="Embrulhar para presente" /> },
      {
        label: 'Selecionado',
        node: <CheckboxState id="ds-salvar" label="Salvar este endereço" defaultChecked />,
      },
      {
        label: 'Indisponível',
        node: (
          <CheckboxState
            id="ds-retirada"
            label="Retirar na loja (indisponível no momento)"
            disabled
          />
        ),
      },
    ],
  },
  {
    component: 'Foto',
    states: [
      {
        label: 'Padrão',
        node: (
          <StoreImage
            usage="productCard"
            image={{ src: '/design-system/foto-exemplo.webp', alt: 'Três velas brancas acesas' }}
            fallbackLabel="Velas"
            className="w-36 rounded-miudo"
          />
        ),
      },
      {
        label: 'Erro',
        node: (
          <StoreImage
            usage="productCard"
            image={{ src: '/api/media/file/exemplo-que-falha.webp', alt: 'Vela de sete dias' }}
            fallbackLabel="Vela de sete dias"
            className="w-36 rounded-miudo"
          />
        ),
      },
    ],
  },
]

export function StatesSection() {
  return (
    <Section id="estados" title="Estados">
      <p className="max-w-leitura text-sm text-texto-secundario">
        Cada componente com os estados que ele aceita por prop. Hover e foco não têm prop: ficam
        cobertos pelos testes de ponta a ponta. O card de produto mostra os dele na seção
        Componentes.
      </p>
      <div className="flex flex-col gap-8">
        {ROWS.map(({ component, states }) => {
          const id = `estado-${component.toLowerCase().replace(/[^a-z]+/g, '-')}`
          return (
            <div key={component} role="group" aria-labelledby={id} className="flex flex-col gap-3">
              <h3 id={id} className="text-base font-semiforte text-texto-primario">
                {component}
              </h3>
              <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
                {states.map(({ label, node }) => (
                  <figure key={label} className="flex min-w-0 flex-col gap-2">
                    {node}
                    <figcaption className="text-xs font-semiforte tracking-marcador text-texto-secundario uppercase">
                      {label}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </Section>
  )
}
