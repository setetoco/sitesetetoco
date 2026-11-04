/**
 * Marca da loja num lugar só. O nome vai mudar: trocar aqui e em nenhum outro
 * arquivo, depois rodar `pnpm brand` (refaz logo e favicon). WhatsApp fica `null` (e oculto na loja) até existir número real.
 */
export const brand = {
  name: 'Loja 7 Toco',
  shortName: '7 Toco',
  /** Começo do nome curto que o logo pinta de dourado e itálico ('' = sem destaque). */
  wordmarkAccent: '7',
  tagline: 'artigos de umbanda',
  positioning: 'Confiança e clareza para a sua prática de Umbanda.',
  whatsapp: null as string | null,
  /** Nome na fatura do cartão (`statement_descriptor` do Mercado Pago): até 22 caracteres, sem acento. */
  statementDescriptor: 'LOJA 7 TOCO',
} as const

/**
 * Celular/fixo brasileiro com DDD (10 ou 11 dígitos), com ou sem o DDI 55.
 * Número com `+` de outro país não vira link (a loja só atende o Brasil).
 */
export function buildWhatsappUrl(phone: string): string | null {
  const trimmed = phone.trim()
  let digits = trimmed.replace(/\D/g, '')
  if (trimmed.startsWith('+') && !digits.startsWith('55')) return null
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    digits = digits.slice(2)
  }
  if (digits.length < 10 || digits.length > 11) return null
  return `https://wa.me/55${digits}`
}

export function whatsappUrl(): string | null {
  return brand.whatsapp ? buildWhatsappUrl(brand.whatsapp) : null
}
