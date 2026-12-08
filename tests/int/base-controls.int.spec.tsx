import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { Field } from '@/components/store/Field'

afterEach(cleanup)

const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)

describe('controles base (shadcn) seguem o design system', () => {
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

  test('campo, área de texto e select: 16 px em toda tela e alvo de 44 px', () => {
    render(
      <>
        <Input aria-label="a" />
        <Textarea aria-label="b" />
        <Select open>
          <SelectTrigger aria-label="c">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Menor preço</SelectItem>
          </SelectContent>
        </Select>
      </>,
    )
    const option = screen.getByRole('option', { name: 'Menor preço' })
    for (const el of [
      screen.getByLabelText('a'),
      screen.getByLabelText('b'),
      screen.getByLabelText('c'),
      option,
    ]) {
      expect(classes(el)).toContain('text-base')
      expect(classes(el)).not.toContain('text-sm')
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

  test.each([
    ['campo', () => <Input aria-label="Indisponível" disabled />, 'textbox'],
    ['área de texto', () => <Textarea aria-label="Indisponível" disabled />, 'textbox'],
    [
      'select',
      () => (
        <Select disabled>
          <SelectTrigger aria-label="Indisponível">
            <SelectValue placeholder="Escolha" />
          </SelectTrigger>
        </Select>
      ),
      'combobox',
    ],
  ] as const)(
    '%s indisponível: fundo elevado, borda tracejada e texto-desabilitado, sem opacidade',
    (_, ui, role) => {
      render(ui())
      const el = screen.getByRole(role, { name: 'Indisponível' })
      expect(classes(el)).toEqual(
        expect.arrayContaining([
          'disabled:border-dashed',
          'disabled:bg-superficie-elevada',
          'disabled:text-texto-desabilitado',
        ]),
      )
      expect(classes(el).some((c) => /(^|:)opacity-/.test(c))).toBe(false)
    },
  )

  test('opção indisponível do select: texto-desabilitado, sem opacidade', () => {
    render(
      <Select open value="a">
        <SelectTrigger aria-label="Ordem">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Menor preço</SelectItem>
          <SelectItem value="b" disabled>
            Esgotado
          </SelectItem>
        </SelectContent>
      </Select>,
    )
    const option = screen.getByRole('option', { name: 'Esgotado' })
    expect(classes(option)).toContain('data-disabled:text-texto-desabilitado')
    expect(classes(option).some((c) => /(^|:)opacity-/.test(c))).toBe(false)
  })

  test('sombras dos controles base só de token', () => {
    render(
      <>
        <Input aria-label="a" />
        <Textarea aria-label="b" />
        <Button>Padrão</Button>
        <Button variant="outline">Contorno</Button>
        <Select open value="a">
          <SelectTrigger aria-label="c">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Menor preço</SelectItem>
          </SelectContent>
        </Select>
      </>,
    )
    const all = [...document.body.querySelectorAll('[class]')].flatMap(classes)
    const defaults = all.filter((c) => /(^|:)shadow-(2xs|xs|sm|md|lg|xl|2xl|inner)$/.test(c))
    expect(defaults).toEqual([])
    expect(all).toContain('shadow-sobreposto') // a lista aberta do select
  })

  test('indicador da opção do select: caixa do tamanho do ícone (16 px), nada transborda', () => {
    render(
      <Select open>
        <SelectTrigger aria-label="c">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Menor preço</SelectItem>
        </SelectContent>
      </Select>,
    )
    const indicatorBox = screen.getByRole('option', { name: 'Menor preço' }).querySelector('span')
    expect(classes(indicatorBox!)).toContain('size-4')
  })

  test('botão sem tamanho explícito: alvo de 44 px', () => {
    render(<Button>Entrar</Button>)
    expect(classes(screen.getByRole('button', { name: 'Entrar' }))).toContain('min-h-11')
  })

  test('rótulo de campo indisponível: texto-desabilitado, sem opacidade', () => {
    render(<Field id="cep" label="CEP" disabled />)
    const label = screen.getByText('CEP')
    expect(classes(label)).toContain('text-texto-desabilitado')
    expect(classes(label).some((c) => c.includes('opacity'))).toBe(false)
  })

  test('rótulo de caixa de seleção indisponível: texto-desabilitado pelo peer, sem opacidade', () => {
    render(
      <>
        <Checkbox id="y" disabled />
        <Label htmlFor="y">Retirar</Label>
      </>,
    )
    const label = screen.getByText('Retirar')
    expect(classes(screen.getByRole('checkbox'))).toContain('peer')
    expect(classes(label)).toContain('peer-disabled:text-texto-desabilitado')
    expect(classes(label).some((c) => c.includes('opacity'))).toBe(false)
  })
})
