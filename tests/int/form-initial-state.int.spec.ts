import type { FormFieldBlock } from '@payloadcms/plugin-form-builder/types'
import { describe, expect, test } from 'vitest'

import { buildInitialFormState } from '@/blocks/Form/buildInitialFormState'

/**
 * Valores iniciais do formulário do painel (o de contato): um campo de tipo
 * sem valor inicial próprio (mensagem, área de texto) não apaga os anteriores.
 */
describe('buildInitialFormState', () => {
  test('campo sem regra no meio da lista não zera os valores dos campos anteriores', () => {
    const fields = [
      { blockType: 'text', name: 'nome' },
      { blockType: 'email', name: 'email' },
      { blockType: 'message', message: null },
      { blockType: 'textarea', name: 'mensagem' },
      { blockType: 'checkbox', name: 'aceite', defaultValue: false },
    ] as unknown as FormFieldBlock[]

    expect(buildInitialFormState(fields)).toEqual({
      nome: '',
      email: '',
      mensagem: '',
      aceite: false,
    })
  })
})
