import type { DefaultNodeTypes } from '@payloadcms/richtext-lexical'
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import type { JSXConvertersFunction } from '@payloadcms/richtext-lexical/react'

import { RichText } from '@/components/RichText'

type Props = {
  description: SerializedEditorState | null
  usageCare: SerializedEditorState | null
}

/** Linha fixa da loja ao fim de "Uso e cuidados" (docs/design.md, Texto para o cliente 8). */
const PRACTICE_NOTE = 'Dúvida sobre a prática? Converse com quem te orienta.'

const HEADING =
  'mb-3 font-display text-xl font-semiforte leading-titulo text-balance text-texto-primario'

/**
 * O editor permite h1–h4; aqui o h1 da página é o nome do produto e o h2 é o
 * da seção, então h1 e h2 do painel saem como h3 (WCAG 1.3.1). h3 e h4 ficam.
 */
const storyConverters: JSXConvertersFunction<DefaultNodeTypes> = () => ({
  heading: ({ node, nodesToJSX }) => {
    const Tag = node.tag === 'h1' || node.tag === 'h2' ? 'h3' : node.tag
    return <Tag>{nodesToJSX({ nodes: node.children })}</Tag>
  },
})

/** Texto apagado no painel: o Lexical guarda um parágrafo vazio, não `null`. */
function hasContent(state: SerializedEditorState | null): state is SerializedEditorState {
  return (
    state?.root.children.some(
      (node) =>
        node.type !== 'paragraph' ||
        ('children' in node && Array.isArray(node.children) && node.children.length > 0),
    ) ?? false
  )
}

/**
 * "Sobre este produto" e "Uso e cuidados" (a `.desc` e a `.tradicao` de
 * produto.html), em largura de leitura, renderizados no servidor: os textos
 * longos nunca vão ao navegador como dados. Texto vazio → a seção não aparece.
 * O texto do painel sai com a tipografia da loja (`texto-painel`, globals.css),
 * não com o `prose`, cujas cores de negrito, marcador e citação não são tokens.
 */
export function ProductStory({ description, usageCare }: Props) {
  const showDescription = hasContent(description)
  const showUsage = hasContent(usageCare)
  if (!showDescription && !showUsage) return null

  return (
    <div className="flex flex-col gap-secao">
      {showDescription ? (
        <section aria-labelledby="sobre-produto" className="max-w-leitura">
          <h2 id="sobre-produto" className={HEADING}>
            Sobre este produto
          </h2>
          <RichText
            data={description}
            converters={storyConverters}
            enableGutter={false}
            enableProse={false}
            className="texto-painel"
          />
        </section>
      ) : null}

      {showUsage ? (
        <section
          aria-labelledby="uso-cuidados"
          className="max-w-leitura rounded-cartao bg-superficie-elevada px-7 pt-7 pb-6"
        >
          <h2 id="uso-cuidados" className={HEADING}>
            Uso e cuidados
          </h2>
          <RichText
            data={usageCare}
            converters={storyConverters}
            enableGutter={false}
            enableProse={false}
            className="texto-painel"
          />
          <p className="text-sm text-texto-secundario text-pretty">{PRACTICE_NOTE}</p>
        </section>
      ) : null}
    </div>
  )
}
