import Link from 'next/link'

import { Icon } from '@/components/ui/icon'
import { safely } from '@/lib/safely'
import type { CategoryIconsBlock as CategoryIconsData } from '@/payload-types'
import { getCategories } from '@/lib/catalog/getCategories'

/** `id`: o da seção na página (nome do bloco no painel), não o da linha do bloco. */
type Props = Omit<CategoryIconsData, 'id'> & { id?: string | null }

/**
 * Fileira "Categorias populares" (`.cats` de home.html, L1860–1925): um disco
 * com o ícone e o nome de cada categoria do catálogo, na ordem do cadastro. No
 * celular a fileira rola para o lado dentro dela (nunca a página). Sem
 * categoria (ou se a busca falhar), o bloco não aparece.
 */
export async function CategoryIconsBlock({ id, title, viewAllLabel }: Props) {
  const categories = await safely('categorias da home', getCategories)
  if (!categories?.length) return null
  // a região é nomeada pelo próprio título (padrão do protótipo); o id do título
  // vem do nome do bloco no painel, se houver (sem nome, blocos repetidos colidiriam)
  const headingId = `${id ?? 'categorias'}-titulo`

  return (
    // pt-1/lg:pt-2 e pb-2: o `.cats { padding: 8px 0 }` do protótipo (4 px acima no celular)
    <section
      id={id ?? undefined}
      {...(title ? { 'aria-labelledby': headingId } : { 'aria-label': 'Categorias' })}
      className="mx-auto w-full max-w-loja px-5 pt-1 pb-2 lg:pt-2"
    >
      {title || viewAllLabel ? (
        <div className="mb-5.5 flex items-baseline justify-between gap-4">
          {title ? (
            <h2
              id={headingId}
              className="font-display text-lg font-semiforte text-texto-primario lg:text-xl"
            >
              {title}
            </h2>
          ) : null}
          {viewAllLabel ? (
            <Link
              href="/shop"
              className="ml-auto inline-flex min-h-11 items-center text-sm font-semiforte text-texto-secundario transicao-suave hover:text-destaque-texto"
            >
              {viewAllLabel}
            </Link>
          ) : null}
        </div>
      ) : null}
      {/* p-1: a rolagem lateral corta o que passa da caixa; sobra para o anel de foco e o disco que sobe */}
      <ul className="-mx-1 flex snap-x snap-mandatory justify-between gap-4 overflow-x-auto p-1 [scrollbar-width:none]">
        {categories.map((category) => (
          <li key={category.id} className="shrink-0 snap-start">
            <Link
              href={category.href}
              className="group flex flex-col items-center gap-3 rounded-controle text-center"
            >
              <span
                aria-hidden
                className="grid size-19 place-items-center rounded-pill border-2 border-transparent bg-superficie-elevada text-acao-primaria transicao-suave group-hover:-translate-y-1 group-hover:border-borda-destaque group-hover:text-destaque-texto group-focus-visible:-translate-y-1 group-focus-visible:border-borda-destaque group-focus-visible:text-destaque-texto lg:size-24"
              >
                <Icon name={category.icon} size="lg" />
              </span>
              <span className="text-sm font-medio whitespace-nowrap text-texto-primario">
                {category.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
