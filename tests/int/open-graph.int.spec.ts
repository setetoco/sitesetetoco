import { describe, expect, test } from 'vitest'

import { brand } from '@/lib/brand'
import { generateMeta } from '@/utilities/generateMeta'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'

import { findLeftovers } from '../../scripts/launch/leftovers'

/**
 * Metadados de compartilhamento (Open Graph) com a marca da loja, nunca a do
 * exemplo do Payload. Sem imagem da loja ainda (vem na etapa 18): sem imagem,
 * em vez de apontar para a do Payload.
 */
describe('Open Graph da loja', () => {
  test('padrão: nome, posicionamento e idioma da loja, sem imagem', () => {
    expect(mergeOpenGraph()).toEqual({
      type: 'website',
      locale: 'pt_BR',
      siteName: brand.name,
      title: brand.name,
      description: brand.positioning,
    })
  })

  test('o que a página manda prevalece, e a imagem dela entra', () => {
    const og = mergeOpenGraph({
      title: 'Velas de sete dias',
      description: 'Velas para firmeza.',
      images: [{ url: 'https://res.cloudinary.com/loja/vela.jpg' }],
    })
    expect(og).toMatchObject({
      siteName: brand.name,
      locale: 'pt_BR',
      title: 'Velas de sete dias',
      description: 'Velas para firmeza.',
      images: [{ url: 'https://res.cloudinary.com/loja/vela.jpg' }],
    })
  })

  test('página sem imagem: nenhuma imagem (nem `images: undefined` vindo da página)', () => {
    expect(mergeOpenGraph({ images: undefined })).not.toHaveProperty('images')
  })

  test('generateMeta sem título nem SEO: marca da loja, nada do exemplo', async () => {
    const meta = await generateMeta({ doc: { slug: 'x' } as never })
    expect(meta.title).toBe(brand.name)
    expect(findLeftovers(JSON.stringify(meta), 'generateMeta')).toEqual([])
    expect(JSON.stringify(meta)).not.toMatch(/payload/i)
  })

  test('título do SEO já traz a marca: vale como está, sem o modelo do layout somar outra', async () => {
    const meta = await generateMeta({
      doc: { slug: 'sobre', title: 'Sobre', meta: { title: `Sobre | ${brand.name}` } } as never,
    })
    expect(meta.title).toEqual({ absolute: `Sobre | ${brand.name}` })
  })

  test('sem título do SEO: o título da página, e o layout soma a marca', async () => {
    const meta = await generateMeta({ doc: { slug: 'sobre', title: 'Sobre' } as never })
    expect(meta.title).toBe('Sobre')
  })

  test('endereço da página: o próprio no compartilhamento e no canonical; a home é a raiz', async () => {
    const sobre = await generateMeta({ doc: { slug: 'sobre', title: 'Sobre' } as never })
    expect(sobre.openGraph).toMatchObject({ url: '/sobre' })
    expect(sobre.alternates).toEqual({ canonical: '/sobre' })
    const home = await generateMeta({ doc: { slug: 'home', title: 'Início' } as never })
    expect(home.openGraph).toMatchObject({ url: '/' })
    expect(home.alternates).toEqual({ canonical: '/' })
  })

  test('imagem do SEO já vem com endereço completo (Cloudinary): vai como está', async () => {
    const url = 'https://res.cloudinary.com/loja/image/upload/capa.jpg'
    const meta = await generateMeta({
      doc: { slug: 'sobre', title: 'Sobre', meta: { image: { url } } } as never,
    })
    expect(meta.openGraph).toMatchObject({ images: [{ url }] })
  })
})
