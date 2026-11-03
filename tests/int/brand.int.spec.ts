import { describe, expect, test } from 'vitest'

import { brand, buildWhatsappUrl, whatsappUrl } from '@/lib/brand'

describe('WhatsApp da marca', () => {
  test('sem número real, o WhatsApp fica oculto (null)', () => {
    expect(brand.whatsapp).toBeNull()
    expect(whatsappUrl()).toBeNull()
  })

  test.each([
    ['11999990000', 'https://wa.me/5511999990000'],
    ['(11) 99999-0000', 'https://wa.me/5511999990000'],
    ['1133334444', 'https://wa.me/551133334444'],
    ['+55 11 99999-0000', 'https://wa.me/5511999990000'],
    ['55 (11) 3333-4444', 'https://wa.me/551133334444'],
  ])('%s → %s', (phone, url) => {
    expect(buildWhatsappUrl(phone)).toBe(url)
  })

  test.each(['', '9999', '+1 415 555 0100', '119999900001234'])('%s não vira link', (phone) => {
    expect(buildWhatsappUrl(phone)).toBeNull()
  })
})
