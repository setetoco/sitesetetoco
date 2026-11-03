/**
 * Marca da loja num lugar só. O nome vai mudar: trocar aqui e em nenhum outro
 * arquivo. WhatsApp fica `null` (e oculto na loja) até existir número real.
 */
export const brand = {
  name: 'Loja 7 Toco',
  shortName: '7 Toco',
  tagline: 'artigos de umbanda',
  positioning: 'Confiança e clareza para a sua prática de Umbanda.',
  whatsapp: null as string | null,
} as const

/** Celular/fixo brasileiro com DDD: 10 ou 11 dígitos. */
export function buildWhatsappUrl(phone: string): string | null {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 11) return null
  return `https://wa.me/55${digits}`
}

export function whatsappUrl(): string | null {
  return brand.whatsapp ? buildWhatsappUrl(brand.whatsapp) : null
}
