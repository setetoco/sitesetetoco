import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'

import { ProductGallery } from '@/components/product/ProductGallery.client'
import { IMAGE_USAGES, imageSizes } from '@/lib/imageUsages'
import type { GalleryPhoto } from '@/lib/product/types'

/**
 * Etapa 8, tarefa 10: a galeria da página do produto (`.galeria` de
 * produto.html): foto principal (LCP), miniaturas, foto por variação e zoom.
 */

afterEach(cleanup)

const photo = (name: string, optionId: number | null = null): GalleryPhoto => ({
  image: { src: `/api/media/file/${name}.webp`, alt: `Vela ${name}` },
  optionId,
})

/** Frente e lado gerais; verde (opção 10) e azul (opção 11). */
const FOUR = [photo('frente'), photo('lado'), photo('verde', 10), photo('azul', 11)]

const NAME = 'Vela de 7 dias'

/** A foto principal: a única fora dos botões (as miniaturas ficam dentro deles). */
const mainPhoto = () => {
  const photos = within(screen.getByRole('region', { name: 'Fotos do produto' }))
    .getAllByRole('img')
    .filter((img) => !img.closest('button'))
  expect(photos).toHaveLength(1)
  return photos[0]!
}
const thumbs = () => screen.queryAllByRole('button', { name: /^Foto \d+ de \d+$/ })
const zoomButton = () => screen.getByRole('button', { name: 'Ampliar foto' })

describe('foto principal', () => {
  test('é a 1ª a carregar (LCP): uso productMain, sem lazy', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    const main = mainPhoto()
    expect(main.getAttribute('alt')).toBe('Vela frente')
    expect(main.getAttribute('sizes')).toBe(imageSizes('productMain'))
    expect(main.getAttribute('loading')).not.toBe('lazy')
    expect(main.closest('[data-slot="store-image"]')!.className).toContain('aspect-produto')
  })

  test('só ela tem prioridade alta de rede (fetchpriority); miniaturas e zoom não', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    expect(mainPhoto().getAttribute('fetchpriority')).toBe('high')
    for (const button of thumbs()) {
      expect(within(button).getByRole('img').getAttribute('fetchpriority')).toBeNull()
    }
    fireEvent.click(zoomButton())
    const zoom = within(screen.getByRole('dialog', { name: NAME })).getByRole('img')
    expect(zoom.getAttribute('fetchpriority')).toBeNull()
  })

  test('sem foto: o substituto com o nome do produto, sem zoom nem miniaturas', () => {
    render(<ProductGallery photos={[]} activeOptionIds={[]} productName={NAME} />)
    const fallback = mainPhoto()
    expect(fallback.tagName).not.toBe('IMG')
    expect(fallback.getAttribute('aria-label')).toBe(NAME)
    expect(screen.queryByRole('button')).toBeNull()
  })

  test('sem foto: o substituto mostra o desenho da categoria do produto', () => {
    render(
      <ProductGallery photos={[]} activeOptionIds={[]} productName={NAME} fallbackIcon="candle" />,
    )
    expect(mainPhoto().querySelector('svg')?.classList.contains('lucide-candle')).toBe(true)
  })

  test('foto que falha vira o substituto; trocar de foto tenta de novo', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    fireEvent.error(mainPhoto())
    expect(mainPhoto().tagName).not.toBe('IMG')
    fireEvent.click(thumbs()[1]!)
    expect(mainPhoto().tagName).toBe('IMG')
    expect(mainPhoto().getAttribute('alt')).toBe('Vela lado')
  })
})

describe('miniaturas', () => {
  test('com 1 foto não há miniaturas', () => {
    render(<ProductGallery photos={[photo('frente')]} activeOptionIds={[]} productName={NAME} />)
    expect(thumbs()).toHaveLength(0)
  })

  test('com 4: botões "Foto N de 4" (papel de botão, sem listitem), aria-current só na atual', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    const buttons = thumbs()
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Foto 1 de 4',
      'Foto 2 de 4',
      'Foto 3 de 4',
      'Foto 4 de 4',
    ])
    for (const button of buttons) {
      expect(button.tagName).toBe('BUTTON')
      expect(button.getAttribute('type')).toBe('button')
      expect(button.getAttribute('role')).toBeNull()
    }
    expect(buttons.map((b) => b.getAttribute('aria-current'))).toEqual(['true', null, null, null])
  })

  test('muitas fotos: com mouse a faixa mostra a barra de rolagem (a única forma de chegar às últimas); no toque, some', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    const strip = thumbs()[0]!.closest('ul')!
    expect(strip.className).toContain('[scrollbar-width:thin]')
    expect(strip.className).toContain('[@media(hover:none)]:[scrollbar-width:none]')
  })

  test('miniatura: uso productThumb (72 px, lazy) e alvo de 72 px', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    const button = thumbs()[1]!
    const img = within(button).getByRole('img')
    expect(img.getAttribute('sizes')).toBe('72px')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(button.className).toContain('size-18')
  })

  test('clicar numa miniatura troca a principal e o aria-current', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    fireEvent.click(screen.getByRole('button', { name: 'Foto 2 de 4' }))
    expect(mainPhoto().getAttribute('alt')).toBe('Vela lado')
    expect(thumbs().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true', null, null])
  })

  test('rolam na horizontal no celular (nada de rolagem lateral da página)', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    expect(thumbs()[0]!.closest('ul')!.className).toContain('overflow-x-auto')
  })
})

describe('foto por variação', () => {
  test('ao abrir, a variação escolhida com foto própria abre nela', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[11]} productName={NAME} />)
    expect(mainPhoto().getAttribute('alt')).toBe('Vela azul')
    expect(thumbs()[3]!.getAttribute('aria-current')).toBe('true')
  })

  test('ao abrir, variação sem foto: a 1ª foto geral (não a de outra variação)', () => {
    const photos = [photo('verde', 10), photo('frente')]
    render(<ProductGallery photos={photos} activeOptionIds={[12]} productName={NAME} />)
    expect(mainPhoto().getAttribute('alt')).toBe('Vela frente')
  })

  test('trocar para uma variação com foto leva a principal à 1ª foto dela', () => {
    const { rerender } = render(
      <ProductGallery photos={FOUR} activeOptionIds={[10]} productName={NAME} />,
    )
    expect(mainPhoto().getAttribute('alt')).toBe('Vela verde')
    rerender(<ProductGallery photos={FOUR} activeOptionIds={[11]} productName={NAME} />)
    expect(mainPhoto().getAttribute('alt')).toBe('Vela azul')
  })

  test('trocar para uma variação sem foto mantém a foto atual (a que o cliente escolheu)', () => {
    const { rerender } = render(
      <ProductGallery photos={FOUR} activeOptionIds={[10]} productName={NAME} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Foto 2 de 4' }))
    rerender(<ProductGallery photos={FOUR} activeOptionIds={[12]} productName={NAME} />)
    expect(mainPhoto().getAttribute('alt')).toBe('Vela lado')
  })

  test('a mesma variação de novo (nova renderização) não desfaz a escolha do cliente', () => {
    const { rerender } = render(
      <ProductGallery photos={FOUR} activeOptionIds={[10]} productName={NAME} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Foto 2 de 4' }))
    rerender(<ProductGallery photos={FOUR} activeOptionIds={[10]} productName={NAME} />)
    expect(mainPhoto().getAttribute('alt')).toBe('Vela lado')
  })
})

describe('zoom', () => {
  test('"Ampliar foto" abre o modal com a foto atual grande e o nome do produto', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    fireEvent.click(screen.getByRole('button', { name: 'Foto 2 de 4' }))
    fireEvent.click(zoomButton())
    const dialog = screen.getByRole('dialog', { name: NAME })
    const big = within(dialog).getByRole('img', { name: 'Vela lado' })
    expect(big.getAttribute('sizes')).toBe(IMAGE_USAGES.productZoom.sizes)
    expect(within(dialog).getByRole('button', { name: 'Fechar' })).toBeTruthy()
  })

  test('Esc fecha e o foco volta ao botão "Ampliar foto"', async () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    const button = zoomButton()
    button.focus()
    fireEvent.click(button)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(document.activeElement).not.toBe(button)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(button)
  })

  test('o ícone do botão é decorativo; o nome é "Ampliar foto"', () => {
    render(<ProductGallery photos={FOUR} activeOptionIds={[]} productName={NAME} />)
    expect(zoomButton().querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    expect(zoomButton().className).toContain('size-11')
  })
})
