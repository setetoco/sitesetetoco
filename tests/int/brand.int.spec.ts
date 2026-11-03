import { describe, expect, test } from 'vitest'

import { brand, buildWhatsappUrl, whatsappUrl } from '@/lib/brand'

describe('configuração única da marca', () => {
  test('nome, nome curto e tagline vêm de um lugar só', () => {
    expect(brand.name).toBe('Loja 7 Toco')
    expect(brand.shortName).toBe('7 Toco')
    expect(brand.tagline).toBe('artigos de umbanda')
  })

  test('sem número real, o WhatsApp fica oculto (null)', () => {
    expect(brand.whatsapp).toBeNull()
    expect(whatsappUrl()).toBeNull()
  })

  test('com número, monta o link wa.me com DDI 55 e só dígitos', () => {
    expect(buildWhatsappUrl('11999990000')).toBe('https://wa.me/5511999990000')
    expect(buildWhatsappUrl('(11) 99999-0000')).toBe('https://wa.me/5511999990000')
  })

  test('número vazio ou curto demais não vira link', () => {
    expect(buildWhatsappUrl('')).toBeNull()
    expect(buildWhatsappUrl('9999')).toBeNull()
  })
})
