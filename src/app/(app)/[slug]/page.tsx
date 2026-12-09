import type { Metadata } from 'next'
import Link from 'next/link'

import { heroRenders } from '@/blocks/home/HeroOrixas/Component'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { brand } from '@/lib/brand'
import { isAdminPreview } from '@/lib/preview/isAdminPreview'
import { RenderHero } from '@/heros/RenderHero'
import { generateMeta } from '@/utilities/generateMeta'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { NOT_FOUND_TITLE } from '../siteMetadata'

/**
 * Sempre por requisição (Next 16.4): gerada sob demanda (ISR), uma página que não
 * existe ficava no cache com 404 e o RSC também respondia 404, o que faz o roteador
 * do Next recarregar a página em laço (tests/perf/not-found.prod.spec.ts). A home
 * (`(app)/page.tsx`) não herda isto e segue estática.
 */
export const dynamic = 'force-dynamic'

type Args = {
  params: Promise<{
    slug?: string
  }>
}

export default async function Page({ params }: Args) {
  const { slug = 'home' } = await params

  const page = await queryPageBySlug(slug)

  if (!page && slug === 'home') {
    // home ainda não publicada no painel: nunca uma página em branco
    return (
      <div className="container flex min-h-[60dvh] flex-col justify-center gap-6 py-10">
        <h1 className="sr-only">{brand.name}</h1>
        <EmptyState
          title="Loja em preparação"
          action={
            <Button asChild variant="primary" size="md">
              <Link href="/shop">Ver produtos</Link>
            </Button>
          }
        >
          A página inicial ainda está sendo montada. Enquanto isso, veja os produtos da loja.
        </EmptyState>
      </div>
    )
  }

  if (!page) {
    return notFound()
  }

  const { hero, layout } = page

  // home: só os blocos do painel (cada um com o espaço do protótipo), sem o hero do template
  if (slug === 'home') {
    // o h1 da home é o do hero; sem ele (bloco ausente ou vazio), o nome da loja, só para o leitor de tela
    const hasHeroHeading = (layout ?? []).some(
      (block) => block.blockType === 'heroOrixas' && heroRenders(block),
    )
    return (
      <article>
        {hasHeroHeading ? null : <h1 className="sr-only">{brand.name}</h1>}
        <RenderBlocks blocks={layout} />
      </article>
    )
  }

  // Sem hero, ninguém traz o título: ele vira o h1 da página.
  const hasHero = Boolean(hero?.type && hero.type !== 'none')
  return (
    <article className="pt-16 pb-24">
      {hasHero ? (
        <RenderHero {...hero} />
      ) : (
        <h1 className="container mb-8 font-display text-2xl font-semiforte leading-titulo text-texto-primario md:text-3xl">
          {page.title}
        </h1>
      )}
      <RenderBlocks blocks={layout} />
    </article>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { slug = 'home' } = await params

  const page = await queryPageBySlug(slug)

  // Sem home publicada, a home de exemplo usa o título padrão do layout (nome da loja); outro
  // endereço sem página é o 404, e a aba diz isso. O `metadata` do `not-found.tsx` não vale
  // aqui: com o `generateMetadata` da rota, o Next usa o dela.
  if (!page) return slug === 'home' ? {} : { title: NOT_FOUND_TITLE }

  return generateMeta({ doc: page })
}

/** Uma leitura por requisição: a página e os metadados pedem a mesma (`cache` do React). */
const queryPageBySlug = cache(async (slug: string) => {
  // Rascunho só para administrador logado: o cookie do modo rascunho sozinho não basta.
  const draft = await isAdminPreview()

  const payload = await getPayload({ config: configPromise })

  const result = await payload.find({
    collection: 'pages',
    draft,
    limit: 1,
    overrideAccess: draft,
    pagination: false,
    where: {
      and: [
        {
          slug: {
            equals: slug,
          },
        },
        ...(draft ? [] : [{ _status: { equals: 'published' } }]),
      ],
    },
  })

  return result.docs?.[0] || null
})
