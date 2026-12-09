import type { DefaultNodeTypes } from '@payloadcms/richtext-lexical'
import type {
  SerializedEditorState,
  SerializedLexicalNode,
} from '@payloadcms/richtext-lexical/lexical'
import { convertLexicalToPlaintext } from '@payloadcms/richtext-lexical/plaintext'
import type { JSXConvertersFunction } from '@payloadcms/richtext-lexical/react'

import { RichText } from '@/components/RichText'
import { cn } from '@/utilities/cn'

type Props = {
  description: SerializedEditorState | null
  usageCare: SerializedEditorState | null
}

/** Linha fixa da loja ao fim de "Uso e cuidados" (docs/04-frontend/texto.md, Texto para o cliente 8). */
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

/**
 * Nós que só organizam texto (a linha horizontal separa trechos): sem texto
 * dentro ou em volta, não são conteúdo.
 */
const TEXT_NODES = new Set([
  'paragraph',
  'heading',
  'list',
  'listitem',
  'quote',
  'link',
  'autolink',
  'text',
  'linebreak',
  'tab',
  'horizontalrule',
])

/** Algum nó que não é texto (imagem, bloco…), em qualquer nível. */
function hasNonTextNode(nodes: SerializedLexicalNode[]): boolean {
  return nodes.some(
    (node) =>
      !TEXT_NODES.has(node.type) ||
      ('children' in node && Array.isArray(node.children) && hasNonTextNode(node.children)),
  )
}

/**
 * Texto apagado no painel: o Lexical guarda um parágrafo vazio (ou só espaços,
 * quebras de linha, item de lista vazio, linha horizontal), não `null`. Conta
 * como conteúdo um nó que não é texto ou um texto corrido não vazio.
 */
function hasContent(state: SerializedEditorState | null): state is SerializedEditorState {
  if (!state) return false
  return (
    hasNonTextNode(state.root.children) || convertLexicalToPlaintext({ data: state }).trim() !== ''
  )
}

/**
 * "Sobre este produto" e "Uso e cuidados" (a `.desc` e a `.tradicao` de
 * produto.html), em largura de leitura; no desktop, lado a lado (empilhadas,
 * a metade direita da página ficava vazia), renderizados no servidor: os textos
 * longos nunca vão ao navegador como dados. Texto vazio → a seção não aparece.
 * O texto do painel sai com a tipografia da loja (`texto-painel`, globals.css),
 * não com o `prose`, cujas cores de negrito, marcador e citação não são tokens.
 */
export function ProductStory({ description, usageCare }: Props) {
  const showDescription = hasContent(description)
  const showUsage = hasContent(usageCare)
  if (!showDescription && !showUsage) return null

  return (
    // as duas: lado a lado no desktop; só uma: a largura de leitura dela, sem coluna vazia
    <div
      className={cn(
        'grid gap-secao',
        showDescription && showUsage && 'lg:grid-cols-2 lg:items-start lg:gap-10',
      )}
    >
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
