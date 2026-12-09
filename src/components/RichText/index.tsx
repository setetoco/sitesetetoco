import type { DefaultNodeTypes, LinkFields } from '@payloadcms/richtext-lexical'
import { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import {
  JSXConvertersFunction,
  RichText as RichTextWithoutBlocks,
} from '@payloadcms/richtext-lexical/react'

import { linkHref } from '@/components/Link'
import { NEW_TAB_NOTICE } from '@/lib/newTab'
import { cn } from '@/utilities/cn'

// Nenhum editor da loja aceita blocos dentro do texto: só os nós padrão.
type NodeTypes = DefaultNodeTypes

/**
 * Destino do link do texto rico pela regra do `CMSLink` (`linkHref`): página do painel
 * pelo slug (lida pelo visitante; só o id = despublicada ou apagada, sem destino).
 */
const hrefOf = ({ linkType, doc, url }: LinkFields): string | null =>
  linkType === 'internal'
    ? linkHref({ type: 'reference', reference: doc as Parameters<typeof linkHref>[0]['reference'] })
    : url || null

/** Link sem destino fica só texto; nova aba avisa o leitor de tela, como o `CMSLink`. */
function TextLink({ fields, children }: { fields: LinkFields; children: React.ReactNode }) {
  const href = hrefOf(fields)
  if (!href) return <>{children}</>
  return (
    <a href={href} {...(fields.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {children}
      {fields.newTab ? (
        <>
          {' '}
          <span className="sr-only">{NEW_TAB_NOTICE}</span>
        </>
      ) : null}
    </a>
  )
}

const jsxConverters: JSXConvertersFunction<NodeTypes> = ({ defaultConverters }) => ({
  ...defaultConverters,
  // o padrão do Payload põe `href="#"` em link de página sem `internalDocToHref`
  link: ({ node, nodesToJSX }) => (
    <TextLink fields={node.fields}>{nodesToJSX({ nodes: node.children })}</TextLink>
  ),
  autolink: ({ node, nodesToJSX }) => (
    <TextLink fields={node.fields}>{nodesToJSX({ nodes: node.children })}</TextLink>
  ),
})

type Props = {
  data: SerializedEditorState
  enableGutter?: boolean
  enableProse?: boolean
  /** Conversores do chamador, por cima dos padrões e dos blocos (ex.: outro nível de título). */
  converters?: JSXConvertersFunction<NodeTypes>
} & React.HTMLAttributes<HTMLDivElement>

export const RichText: React.FC<Props> = (props) => {
  const { className, converters, enableProse = true, enableGutter = true, ...rest } = props
  const allConverters: JSXConvertersFunction<NodeTypes> = (args) => ({
    ...jsxConverters(args),
    ...converters?.(args),
  })
  return (
    <RichTextWithoutBlocks
      converters={allConverters}
      className={cn(
        {
          container: enableGutter,
          'max-w-none': !enableGutter,
          'mx-auto prose': enableProse,
        },
        className,
      )}
      {...rest}
    />
  )
}
