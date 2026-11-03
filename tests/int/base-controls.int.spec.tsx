import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SelectTrigger, Select, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'

afterEach(cleanup)

const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)

describe('controles base (shadcn) seguem o design.md', () => {
  test.each([
    [
      'modal',
      <Dialog open key="d">
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Texto</DialogDescription>
        </DialogContent>
      </Dialog>,
    ],
    [
      'gaveta',
      <Sheet open key="s">
        <SheetContent>
          <SheetTitle>Título</SheetTitle>
          <SheetDescription>Texto</SheetDescription>
        </SheetContent>
      </Sheet>,
    ],
  ])('%s: botão de fechar com nome em PT-BR e alvo de 44 px, sem opacidade', (_, ui) => {
    render(ui)
    const close = screen.getByRole('button', { name: 'Fechar' })
    expect(classes(close)).toContain('size-11')
    expect(classes(close).some((c) => /^opacity-/.test(c))).toBe(false)
  })

  test('modal: raio de cartão e sombra do token', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Texto</DialogDescription>
        </DialogContent>
      </Dialog>,
    )
    const panel = screen.getByRole('dialog')
    expect(classes(panel)).toEqual(expect.arrayContaining(['rounded-cartao', 'shadow-sobreposto']))
  })

  test('rótulo: texto primário legível por padrão (nunca cor com transparência)', () => {
    render(<Label htmlFor="x">Nome</Label>)
    const label = screen.getByText('Nome')
    expect(classes(label)).toContain('text-texto-primario')
    expect(classes(label).some((c) => c.includes('/'))).toBe(false)
    expect(classes(label).some((c) => c.includes('opacity-'))).toBe(false)
  })

  test('campo e área de texto: 16 px em toda tela e alvo de 44 px', () => {
    render(
      <>
        <Input aria-label="a" />
        <Textarea aria-label="b" />
      </>,
    )
    for (const el of [screen.getByLabelText('a'), screen.getByLabelText('b')]) {
      expect(classes(el)).toContain('text-base')
      expect(classes(el)).not.toContain('md:text-sm')
    }
    expect(classes(screen.getByLabelText('a'))).toContain('min-h-11')
  })

  test('select: gatilho com 44 px, sem margem embutida, seta sem transparência', () => {
    render(
      <Select>
        <SelectTrigger aria-label="Entrega">
          <SelectValue />
        </SelectTrigger>
      </Select>,
    )
    const trigger = screen.getByRole('combobox', { name: 'Entrega' })
    expect(classes(trigger)).toContain('min-h-11')
    expect(classes(trigger)).not.toContain('mb-2')
    expect(classes(trigger)).not.toContain('h-9')
    const arrow = trigger.querySelector('svg')!
    expect(classes(arrow).some((c) => c.startsWith('opacity-'))).toBe(false)
  })

  test('caixa de seleção indisponível: fundo elevado e borda tracejada, sem opacidade', () => {
    render(<Checkbox aria-label="Retirar" disabled />)
    const box = screen.getByRole('checkbox', { name: 'Retirar' })
    expect(classes(box)).toEqual(
      expect.arrayContaining(['disabled:border-dashed', 'disabled:bg-superficie-elevada']),
    )
    expect(classes(box)).not.toContain('disabled:opacity-50')
    expect(classes(box)).toContain('rounded-miudo')
  })

  test('rótulo de controle indisponível: texto-desabilitado, sem opacidade', () => {
    render(<Label htmlFor="y">Retirar</Label>)
    const label = screen.getByText('Retirar')
    expect(classes(label)).toContain('peer-disabled:text-texto-desabilitado')
    expect(classes(label)).not.toContain('peer-disabled:opacity-50')
  })
})
