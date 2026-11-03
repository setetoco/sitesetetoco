'use client'

import { useState } from 'react'

import { Chip } from '@/components/store/Chip'
import { QuantitySelector } from '@/components/store/QuantitySelector'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'

export function QuantityDemo() {
  const [value, setValue] = useState(1)
  return (
    <QuantitySelector
      value={value}
      max={5}
      onChange={setValue}
      label="Quantidade (estoque: 5)"
      name="quantidade"
      showLabel
    />
  )
}

const CHIPS = ['Velas', 'Guias', 'Ervas', 'Imagens']

export function ChipDemo() {
  const [selected, setSelected] = useState('Velas')
  return (
    <div className="flex flex-wrap gap-2">
      {CHIPS.map((label) => (
        <Chip key={label} selected={selected === label} onClick={() => setSelected(label)}>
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
