import { DefaultNodeTypes } from '@payloadcms/richtext-lexical'
import { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import {
  JSXConvertersFunction,
  RichText as RichTextWithoutBlocks,
} from '@payloadcms/richtext-lexical/react'

import { cn } from '@/utilities/cn'

// Nenhum editor da loja aceita blocos dentro do texto: só os nós padrão.
type NodeTypes = DefaultNodeTypes

const jsxConverters: JSXConvertersFunction<NodeTypes> = ({ defaultConverters }) => defaultConverters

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
