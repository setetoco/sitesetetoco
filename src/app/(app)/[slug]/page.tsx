import type { Metadata } from 'next'
import Link from 'next/link'

import { heroRenders } from '@/blocks/home/HeroOrixas/Component'
import { RenderBlocks } from '@/blocks/RenderBlocks'
import { EmptyState } from '@/components/store/EmptyState'
import { Button } from '@/components/ui/button'
import { brand } from '@/lib/brand'
import { RenderHero } from '@/heros/RenderHero'
import { generateMeta } from '@/utilities/generateMeta'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { draftMode } from 'next/headers'
import React from 'react'

import { notFound } from 'next/navigation'

export async function generateStaticParams() {
  const payload = await getPayload({ config: configPromise })
  const pages = await payload.find({
    collection: 'pages',
    draft: false,
    limit: 1000,
    overrideAccess: false,
    pagination: false,
    select: {
      slug: true,
    },
  })

  const params = pages.docs
    ?.filter((doc) => {
      return doc.slug !== 'home'
    })
    .map(({ slug }) => {
      return { slug }
    })

  return params
}

type Args = {
  params: Promise<{
    slug?: string
  }>
}

export default async function Page({ params }: Args) {
  const { slug = 'home' } = await params

  const page = await queryPageBySlug({
    slug,
  })

  if (!page && slug === 'home') {
    // home ainda não publicada no painel: nunca uma página em branco
    return (
      <div className="container flex min-h-[60vh] flex-col justify-center gap-6 py-10">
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

  return (
    <article className="pt-16 pb-24">
      <RenderHero {...hero} />
      <RenderBlocks blocks={layout} />
    </article>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { slug = 'home' } = await params

  const page = await queryPageBySlug({
    slug,
  })

  // sem página, vale o título padrão do layout (nome da loja)
  if (!page) return {}

  return generateMeta({ doc: page })
}

const queryPageBySlug = async ({ slug }: { slug: string }) => {
  const { isEnabled: draft } = await draftMode()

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
}
