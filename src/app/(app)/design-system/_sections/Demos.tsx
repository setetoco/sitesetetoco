'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { BrField } from '@/components/store/BrField'
import { Chip } from '@/components/store/Chip'
import { ProductCard } from '@/components/store/ProductCard'
import { QuantitySelector } from '@/components/store/QuantitySelector'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'
import { cepSchema, cpfSchema, mobilePhoneSchema } from '@/lib/brFields'
import { CATEGORIES } from '@/lib/categories'

export function QuantityDemo() {
  const [value, setValue] = useState(1)
  return (
    <QuantitySelector
      value={value}
      max={5}
      onChange={setValue}
      label="Quantidade (estoque: 5)"
      name="quantidade"
    />
  )
}

/** Estoque 0: tudo bloqueado e "Sem estoque" em texto. */
export function QuantitySoldOutDemo() {
  const [value, setValue] = useState(1)
  return (
    <QuantitySelector
      value={value}
      max={0}
      onChange={setValue}
      label="Quantidade (sem estoque)"
      name="quantidade-esgotado"
    />
  )
}

/** Carregando (`busy`, como o carrinho salvando): botões bloqueados com a cor normal. */
export function QuantityBusyDemo() {
  const [value, setValue] = useState(2)
  return (
    <QuantitySelector
      value={value}
      max={5}
      onChange={setValue}
      label="Quantidade (salvando)"
      stepperOnly
      busy
    />
  )
}

/** Só os botões, como na linha do carrinho: nasce em 1 ("−" travado) e trava no estoque. */
export function QuantityStepperDemo() {
  const [value, setValue] = useState(1)
  return (
    <QuantitySelector
      value={value}
      max={3}
      onChange={setValue}
      label="Quantidade (estoque: 3)"
      stepperOnly
    />
  )
}

/** Filtro de múltipla escolha: cada chip liga e desliga (`aria-pressed`). */
export function ChipDemo() {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(['Velas']))
  const toggle = (label: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  return (
    <div className="flex flex-wrap gap-2">
      {CATEGORIES.map((label) => (
        <Chip key={label} selected={selected.has(label)} onClick={() => toggle(label)}>
          {label}
        </Chip>
      ))}
    </div>
  )
}

export function BaseControlsDemo() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-11 items-center gap-3">
        <Checkbox id="ds-presente" />
        <Label htmlFor="ds-presente" className="font-texto text-sm text-texto-primario">
          É para presente
        </Label>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ds-entrega" className="font-texto text-sm text-texto-primario">
          Entrega
        </Label>
        <Select defaultValue="correios">
          <SelectTrigger id="ds-entrega" className="min-h-11 w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="correios">Correios</SelectItem>
            <SelectItem value="retirada">Retirar na loja</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ds-recado" className="font-texto text-sm text-texto-primario">
          Recado
        </Label>
        <Textarea id="ds-recado" />
      </div>
    </div>
  )
}

export function ToastDemo() {
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="secondary"
        size="md"
        onClick={() => toast.success('Item adicionado ao carrinho.')}
      >
        Mostrar aviso de sucesso
      </Button>
      <Button
        variant="secondary"
        size="md"
        onClick={() => toast.error('Não foi possível adicionar ao carrinho. Tente de novo.')}
      >
        Mostrar aviso de erro
      </Button>
    </div>
  )
}

/** "Adicionar" de mentira: espera um pouco para mostrar o botão carregando. */
const fakeAdd = () =>
  new Promise<void>((resolve) =>
    setTimeout(() => {
      toast.success('Item adicionado ao carrinho.')
      resolve()
    }, 900),
  )

export function ProductCardsDemo() {
  return (
    <ul
      data-testid="product-cards-demo"
      className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 lg:grid-cols-4"
    >
      <li>
        <ProductCard
          name="Vela de sete dias branca"
          category="Velas"
          href="/shop"
          cents={1290}
          onAddToCart={fakeAdd}
        />
      </li>
      <li>
        {/* Nome que enche as 2 linhas reservadas (de md em diante) sem passar delas: o card
            fica da altura do skeleton (e2e). Mais linhas crescem o card de propósito (WCAG 1.4.12). */}
        <ProductCard
          name="Guia de miçangas de sete linhas para Oxalá"
          category="Guias"
          href="/shop"
          cents={4590}
          // foto que falha: o card mostra o substituto, nunca o ícone quebrado
          image={{
            src: '/api/media/file/exemplo-inexistente.webp',
            alt: 'Guia de miçangas',
          }}
          onAddToCart={fakeAdd}
        />
      </li>
      <li>
        <ProductCard
          name="Pingente de heptagrama"
          category="Pingentes"
          href="/shop"
          cents={8990}
          availability="onOrder"
          onAddToCart={fakeAdd}
        />
      </li>
      <li>
        <ProductCard
          name="Firma de pemba"
          category="Firmas"
          href="/shop"
          cents={2490}
          availability="soldOut"
          onAddToCart={fakeAdd}
        />
      </li>
    </ul>
  )
}

const brSchema = z.object({ cpf: cpfSchema, cep: cepSchema, celular: mobilePhoneSchema })
type BrValues = z.infer<typeof brSchema>

export function BrFieldsDemo() {
  const { control, handleSubmit } = useForm<BrValues>({
    resolver: zodResolver(brSchema),
    defaultValues: { cpf: '', cep: '', celular: '' },
    // Formulários da loja: valida no blur e no envio, nunca a cada tecla.
    mode: 'onBlur',
    reValidateMode: 'onBlur',
  })
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={handleSubmit(() => toast.success('Dados conferidos.'))}
    >
      <BrField control={control} name="cpf" kind="cpf" id="ds-cpf" label="CPF" />
      <BrField control={control} name="cep" kind="cep" id="ds-cep-br" label="CEP" />
      <BrField
        control={control}
        name="celular"
        kind="mobilePhone"
        id="ds-celular"
        label="Celular com DDD"
        hint="Para avisar sobre a entrega."
      />
      <Button type="submit" variant="primary" size="md" className="self-start">
        Conferir dados
      </Button>
    </form>
  )
}
