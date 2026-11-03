import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { readRepoColorTokens } from '../../../../scripts/contrast/tokens.ts'
import { BrandSection } from './_sections/BrandSection'
import { ButtonsSection } from './_sections/ButtonsSection'
import { ColorsSection } from './_sections/ColorsSection'
import { ComponentsSection } from './_sections/ComponentsSection'
import { IconsSection } from './_sections/IconsSection'
import { LayoutSection } from './_sections/LayoutSection'
import { PhotosSection } from './_sections/PhotosSection'
import { ShapeSection } from './_sections/ShapeSection'
import { StatesSection } from './_sections/StatesSection'
import { TypographySection } from './_sections/TypographySection'
import { isDesignSystemEnabled } from './enabled'

// Em produção a rota é 404 e não expõe nem o título.
export const metadata: Metadata = isDesignSystemEnabled()
  ? { title: 'Design system', robots: { index: false, follow: false } }
  : { robots: { index: false, follow: false } }

export default function DesignSystemPage() {
  if (!isDesignSystemEnabled()) notFound()

  const tokens = readRepoColorTokens()

  return (
    <div className="mx-auto flex w-full max-w-loja flex-col gap-secao px-4 py-10 md:px-8">
      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl font-semiforte leading-titulo text-texto-primario">
          Design system
        </h1>
        <p className="max-w-leitura text-base text-texto-secundario">
          Tokens e componentes base da loja. Esta página só existe em desenvolvimento. Os valores de
          cor são lidos de <code className="font-codigo">tokens.css</code>, a mesma fonte do gate de
          contraste.
        </p>
      </header>
      <ButtonsSection tokens={tokens} />
      <ColorsSection tokens={tokens} />
      <TypographySection />
      <ShapeSection />
      <BrandSection />
      <ComponentsSection />
      <StatesSection />
      <LayoutSection />
      <IconsSection />
      <PhotosSection />
    </div>
  )
}
