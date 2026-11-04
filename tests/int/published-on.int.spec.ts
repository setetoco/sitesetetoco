import { describe, expect, test } from 'vitest'

import { Pages } from '@/collections/Pages'
import { TIME_ZONE } from '@/lib/locale'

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

  test('o editor usa São Paulo com fuso virtual, sem nova coluna no banco', () => {
    const field = Pages.fields.find((field) => 'name' in field && field.name === 'publishedOn')
    if (field?.type !== 'date' || typeof field.timezone !== 'object') {
      throw new Error('Fuso de Publicado em não configurado.')
    }
    expect(field.timezone.defaultTimezone).toBe(TIME_ZONE)
    expect(field.timezone.supportedTimezones).toEqual([{ label: 'São Paulo', value: TIME_ZONE }])
    const timezoneField = field.timezone.override!({
      baseField: { name: 'publishedOn_tz', type: 'select', options: [TIME_ZONE] },
    })
    if (timezoneField.type !== 'select') throw new Error('Campo de fuso inválido.')
    expect(timezoneField.virtual).toBe(true)
    expect(timezoneField.hooks?.afterRead?.[0]?.({} as never)).toBe(TIME_ZONE)
  })
})
