import React, { Fragment } from 'react'

import type { Props } from './types'

import { MediaImage } from './Image'

/** Foto da coleção de mídia (molduras do template: heros, blocos). Sai com a P-1309. */
export const Media: React.FC<Props> = (props) => {
  const { className, htmlElement = 'div' } = props
  const Tag: React.ElementType = htmlElement || Fragment

  return (
    <Tag {...(htmlElement !== null ? { className } : {})}>
      <MediaImage {...props} />
    </Tag>
  )
}
