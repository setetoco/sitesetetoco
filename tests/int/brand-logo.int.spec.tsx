import { readFileSync } from 'node:fs'
import { cleanup, render } from '@testing-library/react'
import React from 'react'
import { afterEach, describe, expect, test } from 'vitest'

import { Logo } from '@/components/brand/Logo'
import { LogoMark } from '@/components/brand/LogoMark'
import { brand } from '@/lib/brand'

afterEach(cleanup)

const iconPath = /<path d="([^"]+)"/.exec(readFileSync('public/icon.svg', 'utf8'))?.[1]

describe('logo da loja', () => {
  test('símbolo usa a mesma geometria do favicon e currentColor', () => {
    const { container } = render(<LogoMark />)
    const svg = container.querySelector('svg')
    expect(iconPath).toBeDefined()
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe(iconPath)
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

  test('lockup mostra nome curto e tagline como texto real, vindos da marca', () => {
    const { getByText, container } = render(<Logo />)
    expect(getByText(brand.shortName)).toBeTruthy()
    expect(getByText(brand.tagline)).toBeTruthy()
    expect(getByText(brand.shortName).className).toContain('font-display')
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })
})
