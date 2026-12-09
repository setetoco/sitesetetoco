import { cleanup, render, screen } from '@testing-library/react'
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import { afterEach, describe, expect, test } from 'vitest'

import { RichText } from '@/components/RichText'

/**
 * Link do texto rico (descrição do produto, bloco Conteúdo, formulário): página do
 * painel vira o endereço dela (antes saía `href="#"`); página despublicada ou não
 * lida não vira link; nova aba avisa o leitor de tela, como o `CMSLink`.
 */
afterEach(cleanup)

const text = (value: string) => ({
  type: 'text',
  text: value,
  version: 1,
  format: 0,
  detail: 0,
  mode: 'normal',
  style: '',
})
const link = (fields: Record<string, unknown>, label: string) => ({
  type: 'link',
  version: 3,
  fields,
  children: [text(label)],
  direction: null,
  format: '',
  indent: 0,
})
const doc = (...children: unknown[]) =>
  ({
    root: {
      type: 'root',
      version: 1,
      direction: null,
      format: '',
      indent: 0,
      children: [
        {
          type: 'paragraph',
          version: 1,
          direction: null,
          format: '',
          indent: 0,
          textFormat: 0,
          children,
        },
      ],
    },
  }) as unknown as SerializedEditorState

describe('links do texto rico', () => {
  test('página do painel: o endereço dela', () => {
    render(
      <RichText
        data={doc(
          link(
            {
              linkType: 'internal',
              doc: { relationTo: 'pages', value: { id: 3, slug: 'trocas' } },
            },
            'nossa política',
          ),
        )}
      />,
    )
    expect(screen.getByRole('link', { name: 'nossa política' }).getAttribute('href')).toBe(
      '/trocas',
    )
  })

  test('página não lida (só o id: despublicada ou apagada): o texto fica, sem link', () => {
    render(
      <RichText
        data={doc(
          link({ linkType: 'internal', doc: { relationTo: 'pages', value: 4 } }, 'rascunho'),
        )}
      />,
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('rascunho')).toBeTruthy()
  })

  test('endereço externo em nova aba: avisa no nome e protege o opener', () => {
    render(
      <RichText
        data={doc(
          link({ linkType: 'custom', url: 'https://exemplo.com.br', newTab: true }, 'parceiro'),
        )}
      />,
    )
    const anchor = screen.getByRole('link', { name: 'parceiro (abre em nova aba)' })
    expect(anchor.getAttribute('target')).toBe('_blank')
    expect(anchor.getAttribute('rel')).toBe('noopener noreferrer')
  })
})
