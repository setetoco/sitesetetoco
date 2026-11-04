import { describe, expect, test } from 'vitest'

import { Pages } from '@/collections/Pages'

describe('Publicado em: formato brasileiro no painel', () => {
  test('a entrada de data e a seleção de horário usam dia/mês/ano e 24 horas', () => {
    const field = Pages.fields.find((field) => 'name' in field && field.name === 'publishedOn')

    expect(field?.type).toBe('date')
    if (field?.type !== 'date') throw new Error('Campo Publicado em não encontrado.')

    expect(field.admin?.date).toMatchObject({
      pickerAppearance: 'dayAndTime',
      displayFormat: 'dd/MM/yyyy HH:mm',
      timeFormat: 'HH:mm',
    })
  })
})
