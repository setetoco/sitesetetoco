'use client'

import React, { useState } from 'react'

import { Chip } from '@/components/store/Chip'
import { QuantitySelector } from '@/components/store/QuantitySelector'

export function QuantityDemo() {
  const [value, setValue] = useState(1)
  return (
    <div className="flex flex-col gap-2">
      <span id="qtd-demo" className="text-sm font-semiforte text-texto-primario">
        Quantidade (estoque: 5)
      </span>
      <QuantitySelector value={value} max={5} onChange={setValue} label="Quantidade" />
    </div>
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
