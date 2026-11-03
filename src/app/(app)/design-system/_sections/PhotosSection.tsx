import { StoreImage } from '@/components/store/StoreImage'
import { IMAGE_USAGES, type ImageUsage } from '@/lib/imageUsages'

import { Section } from './Section'

const EXAMPLE = { src: '/design-system/foto-exemplo.webp', alt: 'Três velas brancas acesas' }

const SHOWN: { usage: ImageUsage; title: string; note: string }[] = [
  {
    usage: 'productCard',
    title: 'Produto · 1:1',
    note: 'Foto inteira, nunca cortada. Na loja, o Cloudinary completa a foto com a cor da borda dela.',
  },
  { usage: 'category', title: 'Categoria · 4:3', note: 'Preenche; corte no ponto de interesse.' },
  { usage: 'blog', title: 'Blog · 16:9', note: 'Preenche; corte no ponto de interesse.' },
]

export function PhotosSection() {
  return (
    <Section id="fotos" title="Fotos">
      <p className="max-w-leitura text-sm text-texto-secundario">
        Um componente só (<code className="font-codigo">StoreImage</code>, next/image + Cloudinary).
        A caixa tem a proporção antes de a foto chegar: nada pula. A mesma foto (mais larga que
        todas as caixas) mostra a diferença entre caber e preencher.
      </p>
      <ul className="grid gap-5 sm:grid-cols-3">
        {SHOWN.map(({ usage, title, note }) => (
          <li key={usage} className="flex flex-col gap-2">
            <StoreImage
              usage={usage}
              image={EXAMPLE}
              fallbackLabel="Velas"
              className="rounded-cartao border border-borda-padrao"
            />
            <span className="text-sm font-semiforte text-texto-primario">{title}</span>
            <span className="text-xs text-texto-secundario">{note}</span>
            <code className="font-codigo text-xs break-words text-texto-secundario">
              sizes: {IMAGE_USAGES[usage].sizes}
            </code>
          </li>
        ))}
      </ul>
    </Section>
  )
}
