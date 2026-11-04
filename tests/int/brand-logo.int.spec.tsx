import { readFileSync } from 'node:fs'
import { cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test } from 'vitest'

import { Logo } from '@/components/brand/Logo'
import { LOGO_GEOMETRY } from '@/components/brand/logoGeometry.generated'
import { LogoMark } from '@/components/brand/LogoMark'
import { brand } from '@/lib/brand'

afterEach(cleanup)

const markPath = /<path d="([^"]+)"/.exec(readFileSync('public/brand/simbolo.svg', 'utf8'))?.[1]

describe('logo da loja', () => {
  test('símbolo usa a mesma geometria de public/brand/simbolo.svg e currentColor', () => {
    const { container } = render(<LogoMark />)
    const svg = container.querySelector('svg')
    expect(markPath).toBeDefined()
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe(markPath)
    expect(svg?.getAttribute('stroke')).toBe('currentColor')
  })

  test('símbolo sem título é decorativo (oculto do leitor de tela)', () => {
    const { container } = render(<LogoMark />)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  test('símbolo com título tem nome acessível', () => {
    const { getByRole } = render(<LogoMark title="Loja 7 Toco" />)
    expect(getByRole('img', { name: 'Loja 7 Toco' })).toBeTruthy()
  })

  test('logo é uma imagem com o nome da loja; o texto é contorno (sem depender de fonte)', () => {
    const { getByRole, container } = render(<Logo />)
    const logo = getByRole('img', { name: brand.name })
    expect(logo.tagName.toLowerCase()).toBe('svg')
    expect(container.querySelector('text')).toBeNull()
    expect(logo.textContent).toBe(brand.name) // só o <title>
  })

  test('sem slogan (celular): símbolo + nome centrados num viewBox mais baixo, mesmo nome acessível', () => {
    const { getByRole, container } = render(<Logo tagline={false} tone="inverse" />)
    const svg = container.querySelector('svg')!
    expect(getByRole('img', { name: brand.name })).toBe(svg)
    expect(svg.getAttribute('viewBox')).toBe(LOGO_GEOMETRY.compact.viewBox)
    expect(LOGO_GEOMETRY.compact.height).toBeLessThan(LOGO_GEOMETRY.height)
    expect(LOGO_GEOMETRY.compact.width).toBeLessThan(LOGO_GEOMETRY.width)
    expect([...svg.querySelectorAll('path')].map((p) => p.getAttribute('class'))).toEqual([
      'stroke-destaque-marca',
      'fill-destaque-marca',
      'fill-texto-inverso',
    ])
  })

  test('tom do fundo escolhe as cores pelos tokens (dourado de texto no claro, marca no escuro)', () => {
    const fills = (tone: 'default' | 'inverse') => {
      const { container, unmount } = render(<Logo tone={tone} />)
      const classes = [...container.querySelectorAll('path')].map((p) => p.getAttribute('class'))
      unmount()
      return classes
    }
    expect(fills('default')).toEqual([
      'stroke-destaque-texto',
      'fill-destaque-texto',
      'fill-texto-primario',
      'fill-destaque-texto',
    ])
    expect(fills('inverse')).toEqual([
      'stroke-destaque-marca',
      'fill-destaque-marca',
      'fill-texto-inverso',
      'fill-destaque-texto-inverso',
    ])
  })
})
